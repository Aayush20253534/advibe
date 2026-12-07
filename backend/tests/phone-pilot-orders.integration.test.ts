import assert from "node:assert/strict";
import {createHash,randomUUID} from "node:crypto";
import {readFile} from "node:fs/promises";
import {setTimeout} from "node:timers/promises";
import test from "node:test";
import {PrismaClient} from "@prisma/client";
import {serializableTransaction} from "../src/db/transaction.js";
import {HttpError} from "../src/lib/http-error.js";
import {listBmaHistory} from "../src/modules/accounts/bma-history.js";
import {bookPilotOrder,cancelPilotPlayback,decidePilotOrder,finishPilotLease,
 nextPilotLease,pilotSample,readPilotAdvertiser} from "../src/modules/phone-pilot/orders.js";
import {availableBma} from "../src/modules/tokens/bma-balance.js";

const dbUrl=process.env.DATABASE_URL;
if(process.env.NODE_ENV!=="test"||process.env.DB_TEST_ALLOWED!=="true"||!dbUrl)
 throw Error("Phone pilot integration requires an isolated local test database");
const target=new URL(dbUrl);
if(!["localhost","127.0.0.1","[::1]"].includes(target.hostname)||!/(^|[_-])(test|ci)([_-]|$)/.test(target.pathname.slice(1)))
 throw Error("Phone pilot integration refuses a shared database");

test("paired phone pilot separates sandbox orders, real BMA holds and one completed play",async()=>{
 const db=new PrismaClient();
 const now=new Date();
 try{
  const admin=await db.user.create({data:{email:`admin-${randomUUID()}@example.invalid`,
   displayName:"Admin Test",role:"ADMIN",status:"ACTIVE"}});
  const driver=await db.user.create({data:{email:`driver-${randomUUID()}@example.invalid`,
   displayName:"Driver Test",role:"DRIVER",status:"ACTIVE",emailVerifiedAt:now}});
  const advertiser=await db.user.create({data:{email:`advertiser-${randomUUID()}@example.invalid`,
   displayName:"Advertiser Test",role:"ADVERTISER",status:"ACTIVE",emailVerifiedAt:now,
   advertiserKycStatus:"APPROVED",advertiserKycApprovedAt:now}});
  const outsider=await db.user.create({data:{email:`outside-${randomUUID()}@example.invalid`,
   displayName:"Other advertiser",role:"ADVERTISER",status:"ACTIVE",emailVerifiedAt:now,
   advertiserKycStatus:"APPROVED",advertiserKycApprovedAt:now}});
  const business=await db.business.create({data:{ownerUserId:advertiser.id,slug:"pilot-"+randomUUID(),
   displayName:"Pilot Test Business"}});
  const setup={driverUserId:driver.id,businessId:business.id,name:"Phone Test 01",
   latitude:25.45,longitude:81.83,radiusM:100,priceBma:5,tokenHash:null,testPlayedAt:null,removedAt:null};
  const device=await db.phonePilotDevice.upsert({where:{singleton:1},create:setup,update:setup});
  const credentialHash="d".repeat(64);
  const presence=()=>({lastCheckInAt:new Date(),locationState:"inside"});
  const addCreative=async(durationMs:number)=>{
   const asset=await db.mediaAsset.create({data:{businessId:business.id,uploaderUserId:advertiser.id,state:"READY",
    mimeType:"video/mp4",expectedBytes:1024,expectedSha256:"a".repeat(64),sourceKey:"source-"+randomUUID(),
    uploadExpiresAt:now,uploadedAt:now,scannedAt:now,processedAt:now,sourceVersionId:"source-version",
    sourceSha256:"a".repeat(64),width:640,height:360,processedKey:"processed-"+randomUUID(),processedVersionId:"immutable-version",
    processedSha256:"b".repeat(64),processedMimeType:"video/mp4",durationMs}});
   return db.creative.create({data:{ownerBusinessId:business.id,title:"Phone pilot clip",
    placement:"BIKE_REAR",mediaAssetId:asset.id,approval:"APPROVED",reviewedByUserId:admin.id,reviewedAt:now,reviewReason:"Synthetic test media approved"}});
  };
  const clip=await addCreative(700),tooLong=await addCreative(10_000);
  await db.bmaSignupCredit.create({data:{userId:advertiser.id,credits:25,expiresAt:new Date(now.getTime()+86_400_000)}});
  const balance=()=>db.$transaction(tx=>availableBma(tx,advertiser.id));
  const book=(mode:"sandbox"|"live",key:string=randomUUID(),creativeId=clip.id)=>
   bookPilotOrder(db,{device,actorId:advertiser.id,mode,input:{creativeId,expectedBma:5},key});
  const decide=(orderId:string,mode:"sandbox"|"live",decision:"approve"|"cancel"="approve")=>
   decidePilotOrder(db,{device,orderId,mode,decision,actorId:admin.id});
  const lease=(mode:"sandbox"|"live")=>nextPilotLease(db,{deviceId:device.id,mode,actorId:driver.id,
   authorize:async()=>{},storage:{signedGet:async()=> "https://private-media.example.invalid/protected.mp4?token=fixture"}});
  const finish=(mode:"sandbox"|"live",leaseId:string)=>finishPilotLease(db,{deviceId:device.id,mode,
   actorId:driver.id,leaseId,authorize:async()=>{}});
  const code=(value:string)=>(e:unknown)=>e instanceof HttpError&&e.code===value;

  await assert.rejects(readPilotAdvertiser(db,device,outsider.id,"sandbox"),code("PHONE_PILOT_UNAVAILABLE"));
  await assert.rejects(book("live"),code("PHONE_PILOT_TEST_REQUIRED"));
  await assert.rejects(book("sandbox",randomUUID(),tooLong.id),code("PHONE_PILOT_MEDIA_UNAVAILABLE"));
  assert.deepEqual((await readPilotAdvertiser(db,device,advertiser.id,"sandbox")).creatives.map(x=>x.id),[pilotSample.id,clip.id]);

  const sandbox=(await book("sandbox")).order;
  assert.equal(await balance(),25n);
  assert.equal(await lease("sandbox"),null);
  await decide(sandbox.id,"sandbox");
  await db.phonePilotDevice.update({where:{id:device.id},data:{tokenHash:credentialHash,...presence()}});
  const s=await lease("sandbox");
  assert.ok(s);
  await assert.rejects(finish("sandbox",s.id),code("PHONE_PILOT_PLAYBACK_TOO_SHORT"));
  await setTimeout(750);
  assert.equal((await finish("sandbox",s.id)).state,"delivered");
  assert.equal(await balance(),25n);
  assert.equal((await listBmaHistory(db,advertiser.id,{})).data.some(x=>x.kind.startsWith("phone_pilot_")),false);

  await db.phonePilotDevice.update({where:{id:device.id},data:{tokenHash:credentialHash,testPlayedAt:new Date(),...presence()}});
  await assert.rejects(book("live",randomUUID(),pilotSample.id),code("PHONE_PILOT_MEDIA_UNAVAILABLE"));
  assert.ok(!(await readPilotAdvertiser(db,device,advertiser.id,"live")).creatives.some(c=>c.id===pilotSample.id));
  assert.equal(createHash("sha256").update(await readFile(new URL("../../public/phone-pilot-test.webm",import.meta.url))).digest("hex"),pilotSample.sha256);
  const sample=(await book("sandbox",randomUUID(),pilotSample.id)).order;
  await decide(sample.id,"sandbox");
  const sampleLease=await nextPilotLease(db,{deviceId:device.id,mode:"sandbox",actorId:driver.id,authorize:async()=>{},
   storage:{signedGet:async()=>{throw Error("Built-in sample must not use private storage");}}});
  assert.equal(sampleLease?.url,pilotSample.url);
  assert.equal(sampleLease?.durationMs,4_000);
  await decide(sample.id,"sandbox","cancel");
  assert.equal(await balance(),25n);
  const key=randomUUID();
  const [a,b]=await Promise.all([book("live",key),book("live",key)]);
  assert.equal(a.order.id,b.order.id);
  assert.deepEqual([a.replayed,b.replayed].sort(),[false,true]);
  assert.equal(await balance(),20n);
  const queued=(await book("sandbox")).order;
  assert.equal(queued.state,"processing");
  await decide(queued.id,"sandbox","cancel");
  await decide(a.order.id,"live");
  await assert.rejects(nextPilotLease(db,{deviceId:device.id,mode:"live",actorId:driver.id,
   authorize:async()=>{throw new HttpError(409,"PHONE_LOCATION","Outside area");}}),code("PHONE_LOCATION"));
  const l=await lease("live");
  assert.ok(l);
  assert.equal((await lease("live"))?.id,l.id);
  assert.equal(await balance(),20n);
  await setTimeout(750);
  const [x,y]=await Promise.all([finish("live",l.id),finish("live",l.id)]);
  assert.equal(x.id,y.id);
  assert.equal(x.state,"delivered");
  assert.equal(await balance(),20n);
  assert.equal(await db.auditEvent.count({where:{resourceId:a.order.id,action:"phone_pilot.device_reported_playback_complete"}}),1);

  const c=(await book("live")).order;
  await decide(c.id,"live");
  const cancelled=await lease("live");
  assert.ok(cancelled);
  await serializableTransaction(db,tx=>cancelPilotPlayback(tx,{deviceId:device.id,mode:"live",actorId:driver.id}));
  await assert.rejects(finish("live",cancelled.id),code("PHONE_PILOT_LEASE_INVALID"));
  assert.equal(await balance(),20n);

  const pastLease=randomUUID();
  const expiredOrder=await db.phonePilotOrder.create({data:{deviceId:device.id,businessId:business.id,
   userId:advertiser.id,creativeId:clip.id,title:clip.title,amount:5,durationMs:700,assetSha256:"b".repeat(64),
   requestKey:randomUUID(),mode:"live",state:"running",createdAt:new Date(Date.now()-60_000),
   expiresAt:new Date(Date.now()+30_000),startedAt:new Date(Date.now()-50_000),leaseId:pastLease,
   leaseExpiresAt:new Date(Date.now()-5_000)}});
  await db.phonePilotAllocation.create({data:{orderId:expiredOrder.id,sourceId:advertiser.id,sourceKind:"SIGNUP",credits:5}});
  assert.equal(await lease("live"),null);
  await assert.rejects(finish("live",pastLease),code("PHONE_PILOT_LEASE_INVALID"));
  assert.equal(await balance(),20n);

  const history=(await listBmaHistory(db,advertiser.id,{})).data;
  const events=(kind:string)=>history.filter(x=>x.kind===kind).map(x=>x.amount);
  assert.deepEqual(events("phone_pilot_hold"),["5","5","5"]);
  assert.deepEqual(events("phone_pilot_payment"),["-5"]);
  assert.deepEqual(events("phone_pilot_released"),["5"]);
  assert.deepEqual(events("phone_pilot_expired"),["5"]);
 }finally{await db.$disconnect();}
});
