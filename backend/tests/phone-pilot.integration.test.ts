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
import {availablePhones} from "../src/modules/phone-pilot/dispatch.js";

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
 const liveArea={...pin,radiusM:5000};
 assert.equal(phoneLocation(fix({accuracy:200}),liveArea,now,250),"inside");
 assert.equal(phoneLocation(fix({latitude:liveArea.latitude+0.044,accuracy:200}),liveArea,now,250),"unavailable");
 assert.equal(phoneLocation(fix({latitude:liveArea.latitude+0.05,accuracy:200}),liveArea,now,250),"outside");
 assert.equal(phoneLocation(fix({accuracy:500}),liveArea,now,250),"unavailable");
 const extendedArea={...pin,radiusM:15000};
 assert.equal(phoneLocation(fix({latitude:pin.latitude+0.10}),extendedArea,now),"inside");
 assert.equal(phoneLocation(fix({latitude:pin.latitude+0.14}),extendedArea,now),"outside");
 assert.equal(phoneLocation(fix({latitude:pin.latitude+0.0008,accuracy:25}),pin,now),"unavailable");
 assert.equal(phoneLocation(fix({observedAt:new Date(now.getTime()-16_000).toISOString()}),pin,now),"unavailable");
});

test("first available dispatch excludes stale, locked, occupied and wrong-area phones; idle oldest wins",()=>{
 const now=new Date("2026-12-01T10:00:00Z"), businessId="area-one";
 const row=(id:string,patch:Partial<Parameters<typeof availablePhones>[0][number]>={})=>({
  id,businessId,tokenHash:"proof",removedAt:null,locationState:"inside",lastCheckInAt:now,
  testRequestedAt:null,lastAssignedAt:null,...patch,
 });
 const pool=[row("locked",{lastCheckInAt:null}),row("stale",{lastCheckInAt:new Date(now.getTime()-16_000)}),
  row("busy"),row("outside",{locationState:"outside"}),row("other",{businessId:"other-area"}),row("b"),
  row("a",{lastAssignedAt:new Date(now.getTime()-1000)}),row("test",{testRequestedAt:now}),row("unpaired",{tokenHash:null})];
 assert.deepEqual(availablePhones(pool,new Set(["busy"]),businessId,now).map(x=>x.id),["b","a"]);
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
  const city=await db.city.upsert({where:{slug:"prayagraj"},create:{slug:"prayagraj",name:"Prayagraj",state:"PUBLISHED",regionCode:"UP",countryCode:"IN",timeZone:"Asia/Kolkata"},update:{}});
  const zone=await db.zone.create({data:{cityId:city.id,slug:"teliyarganj-test-"+randomUUID(),name:"Teliyarganj",
   centerLat:pin.latitude,centerLng:pin.longitude,radiusMeters:pin.radiusM,state:"PUBLISHED"}});
  const input={...pin,areaId:zone.id,name:"Private Prayagraj pilot",driverEmail:driver.user.email,businessSlug:business.slug,priceBma:10};
  assert.equal((await send("/admin/phone-pilot/configure",admin,input,"wrong")).status,403);
  assert.equal((await send("/admin/phone-pilot/configure",admin,{...input,radiusM:5001})).status,422);
  assert.equal((await send("/admin/phone-pilot/configure",admin,{...input,radiusM:5000})).status,200);
  assert.equal((await db.phonePilotDevice.findUniqueOrThrow({where:{singleton:1}})).radiusM,5000);
  assert.equal((await db.zone.findUniqueOrThrow({where:{id:zone.id}})).radiusMeters,pin.radiusM);
  const extended=await db.zone.upsert({where:{cityId_slug:{cityId:city.id,slug:"teliyarganj"}},update:{state:"PUBLISHED"},
   create:{cityId:city.id,slug:"teliyarganj",name:"Teliyarganj",centerLat:pin.latitude,centerLng:pin.longitude,radiusMeters:1000,state:"PUBLISHED"}});
  const standardDevice=await db.phonePilotDevice.findUniqueOrThrow({where:{singleton:1}});
  await assert.rejects(db.phonePilotDevice.update({where:{id:standardDevice.id},data:{radiusM:15000}}));
  assert.equal((await send("/admin/phone-pilot/configure",admin,{...input,areaId:extended.id,radiusM:15001})).status,422);
  assert.equal((await send("/admin/phone-pilot/configure",admin,{...input,areaId:extended.id,radiusM:15000})).status,200);
  assert.equal((await db.phonePilotDevice.findUniqueOrThrow({where:{singleton:1}})).radiusM,15000);
  const setup=await (await send("/admin/phone-pilot",admin)).json() as {data:{areas:{id:string;maxRadiusM:number}[]}};
  assert.equal(setup.data.areas.find(area=>area.id===extended.id)?.maxRadiusM,15000);
  assert.equal(setup.data.areas.find(area=>area.id===zone.id)?.maxRadiusM,5000);
  assert.equal((await send("/admin/phone-pilot/configure",admin,input)).status,200);
  const mismatch=await send("/phone-pilot/advertiser/orders",advertiser,{creativeId:randomUUID(),expectedBma:"10",expectedMode:"live"});
  assert.equal(mismatch.status,409);
  assert.equal((await mismatch.json() as {error:{code:string}}).error.code,"PHONE_PILOT_MODE_CHANGED");
  assert.equal((await send("/phone-pilot/player",other)).status,404);
  const codeRes=await send("/admin/phone-pilot/pairing",admin,{});
  assert.equal(codeRes.headers.get("cache-control"),"private, no-store");
  const {data:{code}}=await codeRes.json() as {data:{code:string}};
  assert.equal((await send("/phone-pilot/player/pair",other,{code})).status,404);
  const provisioned=await send("/phone-pilot/player/pair",driver,{code});
  assert.equal(provisioned.status,201);
  const {data:{token}}=await provisioned.json() as {data:{token:string}};
  assert.equal((await send("/phone-pilot/player/pair",driver,{code})).status,409);
  const pairCookie=provisioned.headers.getSetCookie().find(value=>value.startsWith("advibe_phone_pair="));
  assert.ok(pairCookie&&pairCookie.includes("HttpOnly")&&pairCookie.includes("SameSite=Strict"));
  const credential=pairCookie.split(";")[0];
  const remembered={...driver,cookie:driver.cookie+"; "+credential};
  const state=(who=driver)=>send("/phone-pilot/player",who).then(response=>response.json()) as Promise<{data:{pairedToken?:string;device:{playerLocked:boolean}}}>;
  assert.equal((await state()).data.pairedToken,undefined,"account sign-in alone cannot resume pairing on a different browser");
  assert.equal((await state(remembered)).data.pairedToken,token);
  assert.equal((await state({...remembered,cookie:remembered.cookie+"; "+credential})).data.pairedToken,undefined);
  assert.equal((await send("/phone-pilot/player/lock",other,{token})).status,404);
  assert.equal((await send("/phone-pilot/player/lock",driver,{token})).status,200);
  assert.equal((await state(remembered)).data.device.playerLocked,true);
  assert.equal((await send("/admin/phone-pilot/unlock",driver,{})).status,403);
  assert.equal((await send("/phone-pilot/player/stop",driver,{token})).status,200);
  assert.equal((await state(remembered)).data.device.playerLocked,true,"stopping playback does not unlock or unpair");
  assert.equal((await send("/admin/phone-pilot/unlock",admin,{})).status,200);
  assert.equal((await state(remembered)).data.device.playerLocked,false);
  assert.equal((await state(remembered)).data.pairedToken,token,"Admin unlock does not unpair");

  const check=(position=fix())=>send("/phone-pilot/player/check-in",driver,{token,position});
  assert.equal((await check()).status,200);
  assert.equal((await send("/admin/phone-pilot/test",admin,{action:"play"})).status,200);
  const first=await (await check()).json() as {data:{location:string;lease:{id:string;orderId:null;url:string}}};
  assert.equal(first.data.location,"inside");
  assert.equal(first.data.lease.orderId,null);
  const leaseId=first.data.lease.id;
  assert.equal(first.data.lease.url,"/phone-pilot-test.webm");
  const oldFix=await db.phonePilotDevice.findUniqueOrThrow({where:{singleton:1},select:{lastCheckInAt:true}});
  const imprecise=await (await check(fix({accuracy:200}))).json() as {data:{location:string;lease:null;keepCurrent:boolean;locationValidForMs:number}};
  assert.equal(imprecise.data.location,"inside");
  assert.equal(imprecise.data.lease,null,"An imprecise fix cannot start a new clip");
  assert.equal(imprecise.data.keepCurrent,true,"Keep the existing authorized playback without flicker");
  assert.ok(imprecise.data.locationValidForMs>0&&imprecise.data.locationValidForMs<=15_000);
  assert.equal((await db.phonePilotDevice.findUniqueOrThrow({where:{singleton:1}})).lastCheckInAt?.getTime(),oldFix.lastCheckInAt?.getTime(),"No location freshness is extended");

  assert.equal((await send("/phone-pilot/player/complete",driver,{token,leaseId})).status,409);
  await wait(4_000);
  assert.equal((await send("/phone-pilot/player/complete",driver,{token,leaseId})).status,200);
  const status=await (await send("/admin/phone-pilot",admin)).json() as {data:{device:{testPlayedAt:string};orders:unknown[]}};
  assert.ok(status.data.device.testPlayedAt);
  assert.deepEqual(status.data.orders,[]);
  assert.equal(await db.phonePilotAllocation.count(),0);
  assert.equal((await send("/admin/phone-pilot/test",admin,{action:"play"})).status,200);
  const outside=await (await check(fix({latitude:26}))).json() as {data:{location:string;lease:null}};
  assert.deepEqual(outside.data,{location:"outside",lease:null,playerLocked:false});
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
  assert.equal(playing.data.lease.url,"/phone-pilot-test.webm");
  await wait(4_000);
  assert.equal((await send("/phone-pilot/player/complete",driver,{token,leaseId:playing.data.lease.id})).status,200);
  const delivered=await db.phonePilotOrder.findUniqueOrThrow({where:{id:order.id}});
  assert.equal(delivered.state,"delivered");
  const second=await send("/admin/phone-pilot/configure",admin,{...input,driverEmail:other.user.email,name:"Second Teliyarganj screen",addScreen:true});
  assert.equal(second.status,200);
  const {data:{id:secondId}}=await second.json() as {data:{id:string}};
  const secondCode=await (await send("/admin/phone-pilot/pairing",admin,{deviceId:secondId})).json() as {data:{code:string}};
  const secondPaired=await send("/phone-pilot/player/pair",other,{code:secondCode.data.code});
  assert.equal(secondPaired.status,201);
  const {data:{token:secondToken}}=await secondPaired.json() as {data:{token:string}};
  const waiting=await (await book()).json() as {data:{id:string}};
  assert.equal((await send("/admin/phone-pilot/orders/"+waiting.data.id,admin,{decision:"approve"})).status,200);
  const outAgain=await (await check(fix({latitude:26}))).json() as {data:{lease:null}};
  assert.equal(outAgain.data.lease,null);
  const secondLive=await (await send("/phone-pilot/player/check-in",other,{token:secondToken,position:fix()})).json() as {data:{lease:{id:string;orderId:string}}};
  assert.equal(secondLive.data.lease.orderId,waiting.data.id);
  assert.equal((await db.phonePilotOrder.findUniqueOrThrow({where:{id:waiting.data.id}})).dispatchDeviceId,secondId);
  assert.equal((await send("/admin/phone-pilot/disconnect",admin,{action:"remove",deviceId:secondId})).status,200);
  assert.equal((await db.phonePilotOrder.findUniqueOrThrow({where:{id:waiting.data.id}})).state,"cancelled");
  const pending=await (await book()).json() as {data:{id:string}};
  assert.equal((await send("/admin/phone-pilot/disconnect",admin,{action:"unpair"})).status,200);
  assert.equal((await check()).status,409);
  assert.equal((await state(remembered)).data.pairedToken,undefined,"Unlink revokes the remembered pairing");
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
