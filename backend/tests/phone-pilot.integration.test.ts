import assert from "node:assert/strict";
import {once} from "node:events";
import type {AddressInfo} from "node:net";
import {randomUUID} from "node:crypto";
import test from "node:test";
import {setTimeout as wait} from "node:timers/promises";
import {PrismaClient} from "@prisma/client";
import {createApp} from "../src/app.js";
import {loadConfig} from "../src/config/env.js";
import {createLogger} from "../src/lib/logger.js";
import {loadAuthSettings} from "../src/modules/auth/settings.js";
import {hashToken,mac,makeSessionToken} from "../src/modules/auth/security.js";
import {phoneLocation} from "../src/modules/phone-pilot/routes.js";

const connection=process.env.DATABASE_URL;
if(process.env.NODE_ENV!=="test"||process.env.DB_TEST_ALLOWED!=="true"||!connection)
 throw Error("Phone pilot requires isolated PostgreSQL");
const address=new URL(connection);
if(!["localhost","127.0.0.1","[::1]"].includes(address.hostname)||!/(^|[_-])(test|ci)([_-]|$)/.test(address.pathname.slice(1)))
 throw Error("Phone pilot refuses a shared database");

const pin={latitude:25.43,longitude:81.84,radiusM:100};
const fix=(overrides:Partial<{latitude:number;longitude:number;accuracy:number;observedAt:string}>={})=>({
 latitude:pin.latitude,longitude:pin.longitude,accuracy:15,observedAt:new Date().toISOString(),...overrides,
});
test("geofence is conservative at the boundary and never accepts stale or inaccurate samples",()=>{
 const now=new Date();
 assert.equal(phoneLocation(fix(),pin,now),"inside");
 assert.equal(phoneLocation(fix({latitude:26}),pin,now),"outside");
 assert.equal(phoneLocation(fix({accuracy:200}),pin,now),"unavailable");
 assert.equal(phoneLocation(fix({latitude:pin.latitude+0.0008,accuracy:25}),pin,now),"unavailable");
 assert.equal(phoneLocation(fix({observedAt:new Date(now.getTime()-16_000).toISOString()}),pin,now),"unavailable");
});

test("assigned driver pairs once, plays only inside, stops on lost authorization, and produces test-only evidence",async()=>{
 const db=new PrismaClient();
 const conf=loadConfig({NODE_ENV:"test",LOG_LEVEL:"silent"});
 const settings=loadAuthSettings({AUTH_SECRET:"phone-pilot-isolated-dev-secret-at-least-32"},conf);
 settings.adminMfaRequired=false;
 const previous=process.env.PHONE_PILOT_MODE;
 const app=createApp(conf,createLogger(conf),async()=>{}, {db,settings,sender:async()=>{}},async()=>false);
 const server=app.listen(0,"127.0.0.1");
 try{
  await once(server,"listening");
  const api="http://127.0.0.1:"+(server.address() as AddressInfo).port+"/api/v1";
  async function account(role:"ADMIN"|"DRIVER"|"ADVERTISER"){
   const user=await db.user.create({data:{displayName:"Pilot fixture",email:randomUUID()+"@example.invalid",
    role,status:"ACTIVE",emailVerifiedAt:new Date(),passwordHash:"fixture-not-used",
    ...(role==="ADVERTISER"?{advertiserKycStatus:"APPROVED",advertiserKycApprovedAt:new Date()}:{})}});
   const raw=makeSessionToken(),tokenHash=hashToken(raw);
   await db.session.create({data:{userId:user.id,tokenHash,expiresAt:new Date(Date.now()+600_000),
    ...(role==="ADMIN"?{adminPasswordVerifiedAt:new Date()}:{})}});
   return {user,cookie:"advibe_dev_session="+raw,csrf:mac(settings,"csrf",tokenHash)};
  }
  const [admin,driver,other,advertiser]=await Promise.all([account("ADMIN"),account("DRIVER"),account("DRIVER"),account("ADVERTISER")]);
  const business=await db.business.create({data:{slug:"phone-pilot-"+randomUUID(),displayName:"Phone pilot fixture",
   ownerUserId:advertiser.user.id,memberships:{create:{userId:advertiser.user.id,role:"OWNER"}}}});
  const send=(path:string,who:typeof admin,body?:object,csrf=who.csrf)=>fetch(api+path,{
   headers:{Cookie:who.cookie,...(body?{Origin:"http://localhost:3000","Content-Type":"application/json","X-CSRF-Token":csrf,"Idempotency-Key":randomUUID()}:{})},
   ...(body?{method:"POST",body:JSON.stringify(body)}:{}),
  });
  delete process.env.PHONE_PILOT_MODE;
  assert.equal((await send("/admin/phone-pilot",admin)).status,404);
  process.env.PHONE_PILOT_MODE="sandbox";
  assert.equal((await send("/admin/phone-pilot",driver)).status,403);
  const input={...pin,name:"Private Prayagraj pilot",driverEmail:driver.user.email,businessSlug:business.slug,priceBma:10};
  assert.equal((await send("/admin/phone-pilot/configure",admin,input,"wrong")).status,403);
  assert.equal((await send("/admin/phone-pilot/configure",admin,input)).status,200);
  const mismatch=await send("/phone-pilot/advertiser/orders",advertiser,{creativeId:randomUUID(),expectedBma:"10",expectedMode:"live"});
  assert.equal(mismatch.status,409);
  assert.equal((await mismatch.json() as {error:{code:string}}).error.code,"PHONE_PILOT_MODE_CHANGED");
  assert.equal((await send("/phone-pilot/player",other)).status,404);
  const codeRes=await send("/admin/phone-pilot/pairing",admin,{});
  assert.equal(codeRes.headers.get("cache-control"),"private, no-store");
  const {data:{code}}=await codeRes.json() as {data:{code:string}};
  assert.equal((await send("/phone-pilot/player/pair",other,{code})).status,409);
  const provisioned=await send("/phone-pilot/player/pair",driver,{code});
  assert.equal(provisioned.status,201);
  const {data:{token}}=await provisioned.json() as {data:{token:string}};
  assert.equal((await send("/phone-pilot/player/pair",driver,{code})).status,409);
  const check=(position=fix())=>send("/phone-pilot/player/check-in",driver,{token,position});
  assert.equal((await check()).status,200);
  assert.equal((await send("/admin/phone-pilot/test",admin,{action:"play"})).status,200);
  const first=await (await check()).json() as {data:{location:string;lease:{id:string;orderId:null;url:string}}};
  assert.equal(first.data.location,"inside");
  assert.equal(first.data.lease.orderId,null);
  const leaseId=first.data.lease.id;
  assert.equal(first.data.lease.url,"/phone-pilot-test.mp4");
  assert.equal((await send("/phone-pilot/player/complete",driver,{token,leaseId})).status,409);
  await wait(4_000);
  assert.equal((await send("/phone-pilot/player/complete",driver,{token,leaseId})).status,200);
  const status=await (await send("/admin/phone-pilot",admin)).json() as {data:{device:{testPlayedAt:string};orders:unknown[]}};
  assert.ok(status.data.device.testPlayedAt);
  assert.deepEqual(status.data.orders,[]);
  assert.equal(await db.phonePilotAllocation.count(),0);
  assert.equal((await send("/admin/phone-pilot/test",admin,{action:"play"})).status,200);
  const outside=await (await check(fix({latitude:26}))).json() as {data:{location:string;lease:null}};
  assert.deepEqual(outside.data,{location:"outside",lease:null});
  assert.equal((await send("/phone-pilot/player/complete",driver,{token,leaseId})).status,409);
  assert.equal((await send("/phone-pilot/player/stop",driver,{token})).status,200);
  const catalog=await (await send("/phone-pilot/advertiser",advertiser)).json() as {data:{creatives:{id:string;title:string}[]}};
  const builtIn=catalog.data.creatives.find(clip=>clip.title==="BlinkMyAd test clip");
  assert.ok(builtIn);
  const book=()=>send("/phone-pilot/advertiser/orders",advertiser,{creativeId:builtIn.id,expectedBma:"10",expectedMode:"sandbox"});
  const ordered=await book();
  assert.equal(ordered.status,201);
  const {data:order}=await ordered.json() as {data:{id:string;state:string}};
  assert.equal(order.state,"processing");
  assert.equal((await check()).status,200);
  assert.equal((await send("/admin/phone-pilot/orders/"+order.id,admin,{decision:"approve"})).status,200);
  const playing=await (await check()).json() as {data:{lease:{id:string;orderId:string;url:string}}};
  assert.equal(playing.data.lease.orderId,order.id);
  assert.equal(playing.data.lease.url,"/phone-pilot-test.mp4");
  await wait(4_000);
  assert.equal((await send("/phone-pilot/player/complete",driver,{token,leaseId:playing.data.lease.id})).status,200);
  const delivered=await db.phonePilotOrder.findUniqueOrThrow({where:{id:order.id}});
  assert.equal(delivered.state,"delivered");
  const pending=await (await book()).json() as {data:{id:string}};
  assert.equal((await send("/admin/phone-pilot/disconnect",admin,{action:"unpair"})).status,200);
  assert.equal((await check()).status,409);
  assert.equal((await db.phonePilotOrder.findUniqueOrThrow({where:{id:pending.data.id}})).state,"cancelled");
  assert.equal((await send("/admin/phone-pilot/disconnect",admin,{action:"remove"})).status,200);
  assert.equal((await send("/phone-pilot/player",driver)).status,404);
  assert.equal((await send("/phone-pilot/advertiser",advertiser)).status,404);
  const archive=await (await send("/admin/phone-pilot",admin)).json() as {data:{device:null;orders:{id:string;state:string}[]}};
  assert.equal(archive.data.device,null);
  assert.ok(archive.data.orders.some(o=>o.id===order.id&&o.state==="delivered"));
  assert.equal(await db.phonePilotAllocation.count(),0);
  assert.equal(await db.gpsSample.count({where:{trip:{consent:{driverUserId:driver.user.id}}}}),0);
 }finally{
  if(previous===undefined)delete process.env.PHONE_PILOT_MODE;else process.env.PHONE_PILOT_MODE=previous;
  await new Promise<void>(resolve=>server.close(()=>resolve()));
  await db.$disconnect();
 }
});
