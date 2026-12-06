import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import {once} from "node:events";
import type {AddressInfo} from "node:net";
import test from "node:test";
import {PrismaClient} from "@prisma/client";
import {createApp} from "../src/app.js";
import {loadConfig} from "../src/config/env.js";
import {createLogger} from "../src/lib/logger.js";
import {encryptTotpSecret} from "../src/modules/auth/mfa.js";
import {hashToken,mac,makeSessionToken} from "../src/modules/auth/security.js";
import {loadAuthSettings} from "../src/modules/auth/settings.js";
import {availableBma} from "../src/modules/tokens/bma-balance.js";

const uri=process.env.DATABASE_URL;
if(process.env.NODE_ENV!=="test"||process.env.DB_TEST_ALLOWED!=="true"||!uri)
 throw Error("Campaign BMA hold tests require isolated PostgreSQL");
const url=new URL(uri);
if(!["localhost","127.0.0.1","[::1]"].includes(url.hostname)||
 !/(^|[_-])(test|ci)([_-]|$)/.test(url.pathname.slice(1)))
 throw Error("Campaign BMA hold tests refuse remote databases");

test("promotional slot holds are owner scoped, serializable, immutable, and reversible without creating a booking",async()=>{
 const db=new PrismaClient(),tag=randomUUID();
 const config=loadConfig({NODE_ENV:"test",LOG_LEVEL:"silent"});
 const settings=loadAuthSettings({AUTH_SECRET:"ci_only_dev_test_auth_secret_32_characters_long_value",
  MFA_ENCRYPTION_KEY:"3f4e8bb1976542ac8ef51b03d9607a2acb8970645a1ed3c0b7d14982f63a0e57"},config);
 const account=async(name:string,role:"ADVERTISER"|"ADMIN")=>db.user.create({data:{
  email:`${name}-${tag}@example.invalid`,displayName:name,role,emailVerifiedAt:new Date(),
  passwordHash:"fixture-only sessions do not use password authentication",status:"ACTIVE",
  ...(role==="ADVERTISER"?{advertiserKycStatus:"APPROVED" as const,advertiserKycApprovedAt:new Date()}:{}),
 }});
 const [owner,member,admin]=await Promise.all([account("owner","ADVERTISER"),account("member","ADVERTISER"),account("reviewer","ADMIN")]);
 const business=await db.business.create({data:{ownerUserId:owner.id,displayName:"Hold fixture business",slug:"hold-"+tag}});
 await db.businessMembership.createMany({data:[
  {businessId:business.id,userId:owner.id,role:"OWNER"},
  {businessId:business.id,userId:member.id,role:"MANAGER"},
 ]});
 await db.adminMfaCredential.create({data:{userId:admin.id,
  secretCipher:encryptTotpSecret(settings,admin.id,"GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ"),
  enabledAt:new Date(Date.now()-60_000)}});
 const make=async(userId:string,mfa=false)=>{
  const token=makeSessionToken(),tokenHash=hashToken(token);
  await db.session.create({data:{userId,tokenHash,expiresAt:new Date(Date.now()+600_000),...(mfa?{mfaVerifiedAt:new Date()}:{})}});
  return {cookie:"advibe_dev_session="+token,csrf:mac(settings,"csrf",tokenHash)};
 };
 const [alice,teammate,staff,staffNoMfa]=await Promise.all([make(owner.id),make(member.id),make(admin.id,true),make(admin.id)]);
 const city=await db.city.create({data:{slug:"hold-city-"+tag,name:"Fixture city",countryCode:"IN",
  regionCode:"UP",timeZone:"Asia/Kolkata",state:"PUBLISHED"}});
 const area=await db.zone.create({data:{cityId:city.id,slug:"hold-area-"+tag,name:"Fixture zone",
  centerLat:26.8,centerLng:80.9,radiusMeters:100,state:"PUBLISHED"}});
 await db.campaignSlotRate.create({data:{areaId:area.id,durationSeconds:10,pricePaise:500}});
 await db.sandboxBikeScreen.create({data:{areaId:area.id,label:"Planning fixture only"}});
 const digest="a".repeat(64),at=new Date();
 const media=await db.mediaAsset.create({data:{businessId:business.id,uploaderUserId:owner.id,state:"READY",
  mimeType:"image/png",expectedBytes:100,expectedSha256:digest,sourceKey:"creative-source/"+tag,sourceVersionId:"src",
  uploadExpiresAt:new Date(at.getTime()+60_000),uploadedAt:at,scannedAt:at,processedAt:at,sourceSha256:digest,
  processedKey:"creative-processed/"+tag,processedVersionId:"processed",processedSha256:digest,
  processedMimeType:"image/png",width:640,height:480}});
 const creative=await db.creative.create({data:{ownerBusinessId:business.id,title:"Reviewed Bike Bag fixture",
  mediaAssetId:media.id,placement:"BIKE_REAR",approval:"APPROVED",reviewedAt:at,reviewedByUserId:admin.id,
  reviewReason:"Synthetic approved media fixture"}});
 const future=new Date(new Date(at.getTime()+3*86_400_000).toISOString().slice(0,10));
 const makeCampaign=(title:string)=>db.campaign.create({data:{ownerBusinessId:business.id,createdByUserId:owner.id,title,
  creativeId:creative.id,startDate:future,endDate:future,weekdays:[0,1,2,3,4,5,6],startMinute:540,endMinute:1260,
  planning:{slotDurationSeconds:10,slotSelection:{areaId:area.id,mode:"slots",value:60}}}});
 const campaigns=await Promise.all([makeCampaign("One"),makeCampaign("Two")]);
 const expiresAt=new Date(at.getTime()+3_600_000);
 await db.bmaSignupCredit.create({data:{userId:owner.id,credits:500,expiresAt}});
 const server=createApp(config,createLogger(config),async()=>{}, {db,settings,sender:async()=>{}},async()=>false).listen(0,"127.0.0.1");
 try{
  await once(server,"listening");
  const base="http://127.0.0.1:"+(server.address() as AddressInfo).port+"/api/v1";
  const send=(path:string,who:typeof alice,body?:object,key=randomUUID(),withCsrf=true)=>fetch(base+path,{
   method:body?"POST":"GET",headers:{Cookie:who.cookie,Origin:"http://localhost:3000",...(body?{
    "Content-Type":"application/json","Idempotency-Key":key,...(withCsrf?{"X-CSRF-Token":who.csrf}:{}),
   }:{})},...(body?{body:JSON.stringify(body)}:{}),
  });
  type Hold={id:string;campaignId:string;status:string;expiresAt:string;heldBma:string};
  type Quote={availableBma:string;requiredBma:string;quote:string;campaignRevision:number;canCheckout:boolean};
  const data=async<T>(response:Response):Promise<T>=>(await response.json() as {data:T}).data;
  const paths=campaigns.map(c=>"/campaign-slots/bma-hold/"+c.id);
  const quote=async(path:string)=>{
   const x=await data<Quote>(await send(path,alice));
   assert.equal(x.requiredBma,"300");
   return {expectedBma:x.requiredBma,expectedRevision:x.campaignRevision,expectedQuote:x.quote};
  };
  const [a,b]=await Promise.all(paths.map(quote));
  const balance=(now=new Date())=>db.$transaction(tx=>availableBma(tx,owner.id,now),{isolationLevel:"RepeatableRead"});
  assert.equal(await balance(),500n);
  assert.equal((await send(paths[0]!,teammate)).status,404);
  assert.equal((await send(paths[0]!,teammate,a)).status,404);
  assert.equal((await send(paths[0]!,alice,a,undefined,false)).status,403);
  assert.equal((await send(paths[0]!,alice,{...a,expectedQuote:"b".repeat(64)})).status,409);
  assert.equal((await send("/admin/campaign-slots/bma-holds",staffNoMfa)).status,401);
  assert.equal((await send("/admin/campaign-slots/bma-holds",alice)).status,403);
  const keys=[randomUUID(),randomUUID()];
  const concurrent=await Promise.all([send(paths[0]!,alice,a,keys[0]),send(paths[1]!,alice,b,keys[1])]);
  assert.deepEqual(concurrent.map(x=>x.status).sort(),[201,409]);
  const i=concurrent.findIndex(x=>x.status===201);
  const hold=await data<Hold>(concurrent[i]!);
  assert.equal(hold.status,"PENDING_REVIEW");
  assert.equal(hold.heldBma,"300");
  assert.equal(hold.expiresAt,expiresAt.toISOString());
  assert.equal(await balance(),200n);
  assert.equal(await balance(new Date(expiresAt.getTime()+1)),0n); // Never resurrect expired source credits.
  const winning=paths[i]!,original=i===0?a:b;
  assert.equal((await data<Hold>(await send(winning,alice,original,keys[i]))).id,hold.id);
  assert.equal((await send(winning,alice,original)).status,409);
  assert.equal((await send(winning,alice,{...original,expectedBma:"450"},keys[i])).status,409);
  const decision=(id:string)=>"/admin/campaign-slots/bma-holds/"+id+"/decision";
  const approve={decision:"APPROVED",reason:"Review fixture accepts creative plan"};
  assert.equal((await send(decision(hold.id),staff,approve,undefined,false)).status,403);
  const approval=await data<Hold>(await send(decision(hold.id),staff,approve));
  assert.equal(approval.status,"APPROVED_WAITING_FOR_SCREENS");
  assert.equal(approval.expiresAt,hold.expiresAt);
  assert.equal(await balance(),200n);
  const cancelKey=randomUUID();
  const cancellation=await data<Hold>(await send(winning+"/cancel",alice,{holdId:hold.id},cancelKey));
  assert.equal(cancellation.status,"CANCELLED");
  assert.equal((await data<Hold>(await send(winning+"/cancel",alice,{holdId:hold.id},cancelKey))).id,hold.id);
  assert.equal(await balance(),500n);
  const fresh=await data<Hold>(await send(winning,alice,await quote(winning)));
  assert.notEqual(fresh.id,hold.id);
  assert.equal((await send(winning+"/cancel",alice,{holdId:hold.id})).status,409);
  const reject={decision:"REJECTED",reason:"Review fixture rejects schedule"};
  const rejectKey=randomUUID();
  assert.equal((await data<Hold>(await send(decision(fresh.id),staff,reject,rejectKey))).status,"REJECTED");
  assert.equal((await data<Hold>(await send(decision(fresh.id),staff,reject,rejectKey))).status,"REJECTED");
  assert.equal(await balance(),500n);
  await assert.rejects(db.campaignBmaHold.update({where:{id:hold.id},data:{heldBma:1n}}));
  assert.equal(await db.paymentOrder.count({where:{businessId:business.id}}),0);
  assert.equal(await db.reservationHold.count({where:{businessId:business.id}}),0);
  assert.equal(await db.deliveryPlan.count({where:{businessId:business.id}}),0);
  assert.equal(await db.advertiserTokenRedemption.count({where:{businessId:business.id}}),0);
 }finally{
  await new Promise<void>(resolve=>server.close(()=>resolve()));
  await db.$disconnect();
 }
});
