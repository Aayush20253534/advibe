import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import {once} from "node:events";
import type {AddressInfo} from "node:net";
import test from "node:test";
import {PrismaClient} from "@prisma/client";
import {createApp} from "../src/app.js";
import {loadConfig} from "../src/config/env.js";
import {createLogger} from "../src/lib/logger.js";
import {hashToken,mac,makeSessionToken} from "../src/modules/auth/security.js";
import {loadAuthSettings} from "../src/modules/auth/settings.js";
import {encryptTotpSecret} from "../src/modules/auth/mfa.js";

const database=process.env.DATABASE_URL;
if(process.env.NODE_ENV!=="test"||process.env.DB_TEST_ALLOWED!=="true"||!database)
 throw Error("Simulated inventory test requires disposable PostgreSQL");
const target=new URL(database);
if(!["localhost","127.0.0.1","::1"].includes(target.hostname)||!/(^|[_-])(test|ci)([_-]|$)/.test(target.pathname.slice(1)))
 throw Error("Simulated inventory test refuses a non-test database");
const endpoint="/admin/campaign-slots/sandbox-screens";
type Session={cookie:string;csrf:string};
type Row={id:string;label:string;areaId:string;enabled:boolean;simulated:true;areaPublished:boolean};
const responseData=async<T>(res:Response)=>((await res.json()) as {data:T}).data;

test("Simulated screen inventory is isolated, admin-MFA gated, replay-safe, and audited",async()=>{
 const db=new PrismaClient(),tag=randomUUID().slice(0,8);
 const config=loadConfig({NODE_ENV:"test",LOG_LEVEL:"silent"});
 const settings=loadAuthSettings({AUTH_SECRET:"ci_only_dev_test_auth_secret_32_characters_long_value",
  MFA_ENCRYPTION_KEY:"3f4e8bb1976542ac8ef51b03d9607a2acb8970645a1ed3c0b7d14982f63a0e57"},config);
 const server=createApp(config,createLogger(config),async()=>{}, {db,settings,sender:async()=>{}},async()=>false).listen(0,"127.0.0.1");
 try{
  await once(server,"listening");
  const base="http://127.0.0.1:"+(server.address() as AddressInfo).port+"/api/v1";
  const now=new Date(),realCount=await db.screen.count();
  const actor=async(role:"ADMIN"|"ADVERTISER",name:string,mfa:boolean)=>{
   const user=await db.user.create({data:{role,displayName:name,status:"ACTIVE",emailVerifiedAt:now,
    passwordHash:"not-used-in-simulated-screen-tests",email:"sandbox-"+name+"-"+tag+"@example.invalid",
    ...(role==="ADVERTISER"?{advertiserKycStatus:"APPROVED" as const,advertiserKycApprovedAt:now}:{})}});
   if(mfa)await db.adminMfaCredential.create({data:{userId:user.id,enabledAt:new Date(Date.now()-60000),
    secretCipher:encryptTotpSecret(settings,user.id,"GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ")}});
   const token=makeSessionToken(),tokenHash=hashToken(token);
   await db.session.create({data:{userId:user.id,tokenHash,expiresAt:new Date(Date.now()+600000),
    ...(mfa?{mfaVerifiedAt:new Date()}:{} )}});
   return {cookie:"advibe_dev_session="+token,csrf:mac(settings,"csrf",tokenHash)};
  };
  const admin=await actor("ADMIN","admin",true);
  const limited=await actor("ADMIN","limited",false);
  const advertiser=await actor("ADVERTISER","advertiser",false);
  const city=await db.city.create({data:{slug:"sandbox-"+tag,name:"Simulated booking test city",state:"PUBLISHED",
   countryCode:"IN",regionCode:"UP",timeZone:"Asia/Kolkata"}});
  const areaOf=async(slug:string,state:"PUBLISHED"|"DRAFT")=>db.zone.create({data:{cityId:city.id,slug,name:slug,state,
   centerLat:26.85,centerLng:80.95,radiusMeters:1000}});
  const area=await areaOf("published-area","PUBLISHED"),draft=await areaOf("draft-area","DRAFT");
  const send=(method:string,path:string,session?:Session,body?:object,key?:string,csrf=true)=>fetch(base+path,{
   method,headers:{...(session?{Cookie:session.cookie}:{}),...(session&&csrf?{"X-CSRF-Token":session.csrf}:{}),
    ...(body?{"Content-Type":"application/json"}:{}),...(key?{"Idempotency-Key":key}:{})},
   ...(body?{body:JSON.stringify(body)}:{}),
  });
  const input={label:"Local fixture screen "+tag,areaId:area.id};
  const createKey=randomUUID();
  assert.equal((await send("GET",endpoint)).status,401);
  assert.equal((await send("GET",endpoint,limited)).status,401);
  assert.equal((await send("GET",endpoint,advertiser)).status,403);
  assert.equal((await send("GET",endpoint+"?areaId=not-a-uuid",admin)).status,422);
  assert.equal((await send("POST",endpoint,advertiser,input,createKey)).status,403);
  assert.equal((await send("POST",endpoint,admin,input,createKey,false)).status,403);
  assert.equal((await send("POST",endpoint,admin,input)).status,422);
  assert.equal((await send("POST",endpoint,admin,{...input,deviceId:randomUUID()},createKey)).status,422);
  assert.equal((await send("POST",endpoint,admin,{...input,areaId:draft.id},createKey)).status,404);
  const created=await send("POST",endpoint,admin,input,createKey);
  assert.equal(created.status,201);
  const row=await responseData<Row>(created);
  assert.equal(row.enabled,true);
  assert.equal(row.simulated,true);
  assert.equal(row.areaPublished,true);
  assert.equal("deviceId" in row,false);
  assert.equal("driverId" in row,false);
  const replay=await send("POST",endpoint,admin,input,createKey);
  assert.equal(replay.status,200);
  assert.equal((await responseData<Row>(replay)).id,row.id);
  const listed=await send("GET",endpoint+"?areaId="+area.id,admin);
  assert.equal(listed.headers.get("cache-control"),"private, no-store");
  assert.deepEqual((await responseData<Row[]>(listed)).map(screen=>screen.id),[row.id]);
  assert.deepEqual(await responseData<Row[]>(await send("GET",endpoint+"?areaId="+draft.id,admin)),[]);
  assert.equal(await db.screen.count(),realCount);
  await db.campaignSlotRate.create({data:{areaId:area.id,durationSeconds:10,pricePaise:500}});
 const publicResponse=await send("GET","/campaign-slots/catalogue",advertiser);
  assert.equal(publicResponse.status,200);
  const publicList=await responseData<{states:Array<{cities:Array<{areas:Array<{id:string;screenCount:number;screenBasis:string;rates:Record<string,number>}>}>}>}>(publicResponse);
  const publicArea=publicList.states.flatMap(state=>state.cities).flatMap(city=>city.areas).find(item=>item.id===area.id);
  assert.equal(publicArea?.screenCount,0);
  assert.equal(publicArea?.screenBasis,"paired");
  assert.deepEqual(publicArea?.rates,{});
  assert.doesNotMatch(JSON.stringify(publicList),new RegExp(row.id));
  assert.equal(await db.screen.count(),realCount);

  const detail=endpoint+"/"+row.id,disable={expectedEnabled:true,enabled:false},restore={expectedEnabled:false,enabled:true};
  assert.equal((await send("PATCH",detail,admin,disable,undefined,false)).status,403);
  const raced=await Promise.all([send("PATCH",detail,admin,disable),send("PATCH",detail,admin,disable)]);
  assert.deepEqual(raced.map(post=>post.status).sort(),[200,409]);
  assert.equal(await db.sandboxBikeScreen.count({where:{areaId:area.id,enabled:true}}),0);
  await db.zone.update({where:{id:area.id},data:{state:"ARCHIVED"}});
  assert.equal((await send("PATCH",detail,admin,restore)).status,404);
  await db.zone.update({where:{id:area.id},data:{state:"PUBLISHED"}});
  assert.equal((await send("PATCH",detail,admin,restore)).status,200);
  assert.equal(await db.sandboxBikeScreen.count({where:{areaId:area.id,enabled:true}}),1);
  assert.equal(await db.screen.count(),realCount);
  const events=await db.auditEvent.findMany({where:{resourceId:row.id,resourceType:"sandbox_bike_screen"},select:{action:true}});
  assert.deepEqual(events.map(event=>event.action).sort(),[
   "admin.sandbox_bike_screen_added","admin.sandbox_bike_screen_removed","admin.sandbox_bike_screen_restored",
  ]);
 }finally{
  await new Promise<void>((resolve,reject)=>server.close(e=>e?reject(e):resolve()));
  await db.$disconnect();
 }
});
