import assert from "node:assert/strict";
import {createHash,generateKeyPairSync,randomUUID} from "node:crypto";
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
import {availabilityForDates} from "../src/modules/campaign-slots/availability.js";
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
 const make=async(userId:string,mfa=false,passwordAdmin=false)=>{
  const token=makeSessionToken(),tokenHash=hashToken(token);
  await db.session.create({data:{userId,tokenHash,expiresAt:new Date(Date.now()+600_000),...(mfa?{mfaVerifiedAt:new Date()}:{}),...(passwordAdmin?{adminPasswordVerifiedAt:new Date()}:{})}});
  return {cookie:"advibe_dev_session="+token,csrf:mac(settings,"csrf",tokenHash)};
 };
 const [alice,teammate,staff,staffNoMfa,staffPilot]=await Promise.all([make(owner.id),make(member.id),make(admin.id,true),make(admin.id),make(admin.id,false,true)]);
 const city=await db.city.create({data:{slug:"hold-city-"+tag,name:"Fixture city",countryCode:"IN",
  regionCode:"UP",timeZone:"Asia/Kolkata",state:"PUBLISHED"}});
 const area=await db.zone.create({data:{cityId:city.id,slug:"hold-area-"+tag,name:"Fixture zone",
  centerLat:26.8,centerLng:80.9,radiusMeters:100,state:"PUBLISHED"}});
 await db.campaignSlotRate.create({data:{areaId:area.id,durationSeconds:10,pricePaise:500}});
 await db.sandboxBikeScreen.create({data:{areaId:area.id,label:"Planning fixture only"}});
 const digest="a".repeat(64),at=new Date();
 const media=await db.mediaAsset.create({data:{businessId:business.id,uploaderUserId:owner.id,state:"READY",
  mimeType:"video/mp4",expectedBytes:100,expectedSha256:digest,sourceKey:"creative-source/"+tag,sourceVersionId:"src",
  uploadExpiresAt:new Date(at.getTime()+60_000),uploadedAt:at,scannedAt:at,processedAt:at,sourceSha256:digest,
  processedKey:"creative-processed/"+tag,processedVersionId:"processed",processedSha256:digest,
  processedMimeType:"video/mp4",width:1080,height:1920,displayAspectVerified:true,durationMs:4000}});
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
  type Availability={screenBasis:string;screenCount:number;totalSeconds:number;heldSeconds:number;exclusiveSeconds:number;
   remainingSeconds:number;totalSlots:number;remainingSlots:number};
  const availabilityPath=(date:Date,duration:number)=>"/campaign-slots/availability?"+new URLSearchParams({
   areaId:area.id,date:date.toISOString().slice(0,10),durationSeconds:String(duration),
  });
  const availability=async(date:Date,duration:number)=>data<Availability>(await send(availabilityPath(date,duration),alice));
  const mockOnly=await availability(future,15);
  assert.equal(mockOnly.screenCount,0);
  assert.equal(mockOnly.remainingSlots,0);
  const mockOnlyPath="/campaign-slots/bma-hold/"+campaigns[0]!.id;
  const mockOnlyQuote=await data<Quote&{reason:string}>(await send(mockOnlyPath,alice));
  assert.equal(mockOnlyQuote.canCheckout,false);
  assert.match(mockOnlyQuote.reason,/No eligible Bike Bag screens/);
  const mockOnlyResponse=await send(mockOnlyPath,alice,{expectedBma:"300",expectedRevision:1,expectedQuote:"a".repeat(64)});
  assert.equal(mockOnlyResponse.status,409);
  assert.match(await mockOnlyResponse.text(),/SLOT_SCREENS_UNAVAILABLE/);
  assert.equal(await db.campaignBmaHold.count({where:{campaignId:campaigns[0]!.id}}),0);
  const driver=await db.user.create({data:{email:"driver-"+tag+"@example.invalid",displayName:"Fixture driver",role:"DRIVER"}});
  const site=await db.location.create({data:{zoneId:area.id,slug:"paired",name:"Fixture site",latitude:26.8,longitude:80.9,state:"PUBLISHED"}});
  const vehicle=await db.vehicle.create({data:{driverUserId:driver.id,type:"BIKE",model:"Fixture Bike",year:2026,verification:"APPROVED"}});
  await db.driverApplication.create({data:{driverUserId:driver.id,vehicleId:vehicle.id,vehicleCategory:"BIKE",state:"APPROVED",
   completedStep:5,city:"Fixture city",experience:"ONE_TO_THREE",screenChoice:"Bike bag",agreementTemplateVersion:"fixture-v1",
   confirmedReadiness:true,submittedAt:at}});
  const kp=generateKeyPairSync("ed25519"),spki=kp.publicKey.export({type:"spki",format:"der"});
  const screen=await db.screen.create({data:{vehicleId:vehicle.id,locationId:site.id,state:"PAIRED",placement:"BIKE_REAR",
   installationReference:"paired-fixture",credential:{create:{publicKeySpki:spki.toString("base64url"),
    fingerprint:createHash("sha256").update(spki).digest("hex")}}}});
  const baseline=await availability(future,15);
  assert.equal(baseline.screenBasis,"paired");
  assert.equal(baseline.screenCount,1);
  assert.equal(baseline.totalSeconds,36_000);
  assert.equal(baseline.remainingSlots,2400);
  assert.equal((await send(availabilityPath(future,15),staff)).status,403);
  assert.equal((await send(availabilityPath(future,20),alice)).status,422);
  const withoutCreative=await send("/campaigns",alice,{businessId:business.id,title:"Slot draft before upload",creativeId:null,
   startDate:future.toISOString().slice(0,10),endDate:future.toISOString().slice(0,10),weekdays:[future.getUTCDay()],
   planning:{objective:"awareness",industry:"Retail",audience:"general",screenIds:[],budgetPaise:null,
     slotDurationSeconds:15,slotSelection:{areaId:area.id,mode:"slots",value:20}}});
  assert.equal(withoutCreative.status,201,await withoutCreative.clone().text());
  const pending=await data<{id:string;creativeId:null;status:string}>(withoutCreative);
  assert.equal(pending.creativeId,null);
  assert.equal(pending.status,"draft");
  const noArtworkPath="/campaign-slots/bma-hold/"+pending.id;
  const notReady=await data<Quote>(await send(noArtworkPath,alice));
  assert.equal(notReady.canCheckout,false);
  assert.equal((await send(noArtworkPath,alice,{expectedBma:"80",expectedRevision:1,expectedQuote:"a".repeat(64)})).status,409);
  assert.equal(await db.campaignBmaHold.count({where:{campaignId:pending.id}}),0);
  // Private storage receipt may hold real promotional BMA, but must not
  // imply a scan, creative approval, booked screen, or playable delivery.
  const privateVideo=await db.mediaAsset.create({data:{businessId:business.id,uploaderUserId:owner.id,state:"UPLOADED",
   mimeType:"video/mp4",expectedBytes:200,expectedSha256:digest,sourceKey:"creative-source/pending-"+tag,
   sourceVersionId:"private-upload-version",uploadedAt:at,uploadExpiresAt:new Date(at.getTime()+60_000)}});
  const pendingPlan={businessId:business.id,title:"Pending video with BMA hold",creativeId:null,
   startDate:future.toISOString().slice(0,10),endDate:future.toISOString().slice(0,10),weekdays:[future.getUTCDay()],
   planning:{objective:"awareness",industry:"Retail",audience:"general",screenIds:[],budgetPaise:null,
     slotDurationSeconds:10,pendingMediaAssetId:privateVideo.id,qrDestinationUrl:"https://example.com/advertiser",slotSelection:{areaId:area.id,mode:"slots",value:20}}};
  assert.equal((await send("/campaigns",alice,{...pendingPlan,planning:{...pendingPlan.planning,pendingMediaAssetId:randomUUID()}})).status,422);
  const pendingCreated=await send("/campaigns",alice,pendingPlan);
  assert.equal(pendingCreated.status,201,await pendingCreated.clone().text());
  const fundedDraft=await data<{id:string}>(pendingCreated);
  const fundedPath="/campaign-slots/bma-hold/"+fundedDraft.id;
  const previewPending=await data<Quote&{awaitingCreativeChecks:boolean}>(await send(fundedPath,alice));
  assert.equal(previewPending.awaitingCreativeChecks,true);
  assert.equal(previewPending.canCheckout,true);
  assert.equal(previewPending.requiredBma,"100");
  assert.equal(previewPending.availableBma,"500");
  const heldPending=await send(fundedPath,alice,{expectedBma:"100",expectedRevision:previewPending.campaignRevision,expectedQuote:previewPending.quote});
  assert.equal(heldPending.status,201,await heldPending.clone().text());
  const shipment=await data<Hold&{submittedWithPendingMedia:boolean;snapshot:Record<string,unknown>}>(heldPending);
  assert.equal(shipment.status,"PENDING_REVIEW");
  assert.equal(shipment.submittedWithPendingMedia,true);
  assert.equal(shipment.snapshot.qrDestinationUrl,"https://example.com/advertiser");
  assert.equal(shipment.snapshot.pendingCreative,undefined,"Private receipt version and hash stay in the database");
  const stages=async()=>data<{bmaReview:{stage:string;expiresAt:string}|null}>(await send("/campaigns/"+fundedDraft.id,alice));
  assert.equal((await stages()).bmaReview?.stage,"processing");
  const queue=await data<{orders:Hold[]}>(await send("/admin/campaign-slots/bma-holds?status=PENDING_REVIEW",staff));
  assert.ok(queue.orders.some(x=>x.id===shipment.id));
  const matching=await data<Array<{id:string}>>(await send("/campaigns?status=submitted",alice));
  assert.ok(matching.some(x=>x.id===fundedDraft.id));
  assert.equal(await availableBma(db,owner.id),400n);
  const directQueue="/admin/campaign-slots/bma-holds?campaignId="+fundedDraft.id;
  const reviewPath="/admin/campaign-slots/bma-holds/"+shipment.id+"/decision";
  const pilotApproval={decision:"APPROVED",reason:"Schedule and campaign brief are approved"};
  assert.equal((await send(directQueue,staffPilot)).status,401);
  assert.equal((await send(directQueue,alice)).status,403);
  const verifiedQueue=await data<{orders:Hold[];canReject:boolean}>(await send(directQueue,staff));
  assert.deepEqual(verifiedQueue.orders.map(h=>h.id),[shipment.id]);
  assert.equal(verifiedQueue.canReject,true);
  assert.equal((await send("/admin/campaign-slots/bma-holds?campaignId=invalid",staff)).status,422);
  settings.adminMfaRequired=false;
  assert.equal((await send(directQueue,staffPilot)).status,403);
  settings.adminPilotToolsUntil=new Date(Date.now()+600_000).toISOString();
  assert.equal((await send(directQueue,staffNoMfa)).status,401);
  const pilotQueue=await data<{orders:Hold[];canReject:boolean}>(await send(directQueue,staffPilot));
  assert.deepEqual(pilotQueue.orders.map(h=>h.id),[shipment.id]);
  assert.equal(pilotQueue.canReject,false);
  assert.equal((await send(reviewPath,staffPilot,{...pilotApproval,decision:"REJECTED"})).status,403);
  assert.equal((await send(reviewPath,staffPilot,pilotApproval,undefined,false)).status,403);
  const approvedPlan=await send(reviewPath,staffPilot,pilotApproval);
  const audit=await db.auditEvent.findFirstOrThrow({where:{resourceId:shipment.id,action:"admin.campaign_bma_hold_reviewed"}});
  assert.equal((audit.metadata as {adminVerification:string}).adminVerification,"pilot_password");
  assert.equal(await availableBma(db,owner.id),400n);
  settings.adminPilotToolsUntil=new Date(Date.now()-60_000).toISOString();
  assert.equal((await send(directQueue,staffPilot)).status,403);
  assert.equal((await send(reviewPath,staffPilot,pilotApproval)).status,403);
  settings.adminMfaRequired=true;
  assert.equal(approvedPlan.status,200,await approvedPlan.clone().text());
  assert.equal((await data<Hold>(approvedPlan)).status,"APPROVED_WAITING_FOR_SCREENS");
  assert.equal((await stages()).bmaReview?.stage,"approved_waiting_for_screens");
  const approvedRows=await data<Array<{id:string}>>(await send("/campaigns?status=approved",alice));
  assert.ok(approvedRows.some(x=>x.id===fundedDraft.id));
  assert.equal((await db.mediaAsset.findUniqueOrThrow({where:{id:privateVideo.id}})).scannedAt,null);
  assert.equal(await db.deliveryPlan.count({where:{campaignId:fundedDraft.id}}),0);
  assert.equal(await db.paymentOrder.count({where:{campaignId:fundedDraft.id}}),0);
  assert.equal(await db.reservationHold.count({where:{campaignId:fundedDraft.id}}),0);
  assert.equal((await send(fundedPath+"/cancel",alice,{holdId:shipment.id})).status,200);
  assert.equal(await availableBma(db,owner.id),500n);
  assert.equal((await stages()).bmaReview,null);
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
  const whileHeld=await availability(future,15);
  assert.equal(whileHeld.heldSeconds,600); // Allocated in 10s, observed against 15s units.
  assert.equal(whileHeld.remainingSlots,2360);
  assert.equal((await availability(new Date(future.getTime()+86_400_000),15)).heldSeconds,0);
  const afterExpiry=await db.$transaction(tx=>availabilityForDates(tx,area.id,[future],15,new Date(expiresAt.getTime()+1)));
  assert.equal(afterExpiry.days[0]?.heldSeconds,0);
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
  assert.equal((await availability(future,15)).heldSeconds,0);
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

  // Cross-tenant writers have independent wallets, but cannot jointly claim more
  // than the pooled capacity on any intersecting selected date.
  const competitor=await db.business.create({data:{ownerUserId:member.id,displayName:"Other fixture business",slug:"other-"+tag}});
  await db.businessMembership.create({data:{businessId:competitor.id,userId:member.id,role:"OWNER"}});
  const secondMedia=await db.mediaAsset.create({data:{businessId:competitor.id,uploaderUserId:member.id,state:"READY",
   mimeType:"video/mp4",expectedBytes:100,expectedSha256:digest,sourceKey:"creative-source/other-"+tag,sourceVersionId:"src",
   uploadExpiresAt:new Date(at.getTime()+60_000),uploadedAt:at,scannedAt:at,processedAt:at,sourceSha256:digest,
   processedKey:"creative-processed/other-"+tag,processedVersionId:"processed",processedSha256:digest,
   processedMimeType:"video/mp4",width:1080,height:1920,displayAspectVerified:true,durationMs:4000}});
  const secondCreative=await db.creative.create({data:{ownerBusinessId:competitor.id,title:"Other approved Bike Bag fixture",
   mediaAssetId:secondMedia.id,placement:"BIKE_REAR",approval:"APPROVED",reviewedAt:at,reviewedByUserId:admin.id,
   reviewReason:"Synthetic approved media fixture"}});
  await db.campaignSlotRate.createMany({data:[{areaId:area.id,durationSeconds:15,pricePaise:100},
   {areaId:area.id,durationSeconds:30,pricePaise:100}]});
  await db.bmaAdminAdjustment.createMany({data:[owner,member].map(user=>({targetUserId:user.id,adminUserId:admin.id,
   requestKey:randomUUID(),delta:6000,reason:"Synthetic capacity fixture credits"}))});
  const pairedCampaigns=await Promise.all([15,30].map(async(duration,index)=>{
   const own=index===0,weekday=future.getUTCDay();
   const c=await db.campaign.create({data:{ownerBusinessId:own?business.id:competitor.id,createdByUserId:own?owner.id:member.id,
    title:"Concurrent campaign",creativeId:own?creative.id:secondCreative.id,startDate:future,
    endDate:new Date(future.getTime()+86_400_000),weekdays:[weekday],startMinute:540,endMinute:1260,
    planning:{slotDurationSeconds:duration,slotSelection:{areaId:area.id,mode:"slots",value:1000}}}});
   const path="/campaign-slots/bma-hold/"+c.id,who=own?alice:teammate;
   const quote=await data<Quote>(await send(path,who));
   assert.equal(quote.canCheckout,true);
   return {path,who,body:{expectedBma:quote.requiredBma,expectedRevision:quote.campaignRevision,expectedQuote:quote.quote}};
  }));
  const mixed=await Promise.all(pairedCampaigns.map(x=>send(x.path,x.who,x.body)));
  assert.deepEqual(mixed.map(x=>x.status).sort(),[201,422]);
  const winner=mixed.findIndex(x=>x.status===201);
  const winnerHold=await data<Hold>(mixed[winner]!);
  const withMixed=await availability(future,10);
  assert.equal(withMixed.heldSeconds,winner===0?15000:30000);
  assert.equal(withMixed.remainingSeconds,36000-withMixed.heldSeconds);
  assert.equal((await availability(new Date(future.getTime()+86_400_000),10)).heldSeconds,0);
  const holder=pairedCampaigns[winner]!;
  assert.equal((await send(holder.path+"/cancel",holder.who,{holdId:winnerHold.id})).status,200);

  // Planned screens never add to real capacity, and an exclusive
  // screen/day is counted even if its confirmed reservation's hold TTL passed.
  await db.sandboxBikeScreen.create({data:{areaId:area.id,label:"Extra planned fixture only"}});
  const paired=await availability(future,15);
  assert.equal(paired.screenBasis,"paired");
  assert.equal(paired.screenCount,1); // Not 1 paired + 2 planning placeholders.
  const exclusiveCampaign=await db.campaign.create({data:{ownerBusinessId:business.id,createdByUserId:owner.id,
   title:"Exclusive fixture",creativeId:creative.id,startDate:future,endDate:future,weekdays:[future.getUTCDay()]}});
  const exclusiveQuote=await db.priceQuote.create({data:{businessId:business.id,requestedByUserId:owner.id,campaignId:exclusiveCampaign.id,
   startDate:future,endDate:future,selectedWeekdays:[future.getUTCDay()],screenIds:[screen.id],
   subtotalPaise:30000n,discountPaise:0n,taxablePaise:30000n,taxPaise:0n,totalPaise:30000n,
   taxPolicyVersion:"fixture",pricingSnapshot:{rates:["fixture"]},expiresAt:new Date(at.getTime()+60_000)}});
  const exclusive=await db.reservationHold.create({data:{businessId:business.id,campaignId:exclusiveCampaign.id,quoteId:exclusiveQuote.id,
   createdByUserId:owner.id,state:"CONFIRMED",createdAt:new Date(at.getTime()-120_000),
   confirmedAt:new Date(at.getTime()-90_000),expiresAt:new Date(at.getTime()-60_000)}});
  await db.inventorySlot.create({data:{holdId:exclusive.id,screenId:screen.id,serviceDate:future}});
  const blocked=await availability(future,15);
  assert.equal(blocked.exclusiveSeconds,36_000);
  assert.equal(blocked.heldSeconds,0);
  assert.equal(blocked.remainingSlots,0);
  assert.equal((await availability(new Date(future.getTime()+86_400_000),15)).remainingSlots,2400);
  const nextDay=new Date(future.getTime()+86_400_000);
  const fourDaysLater=new Date(future.getTime()+4*86_400_000);
  const dayPlan={businessId:business.id,areaId:area.id,durationSeconds:15,
   startDate:nextDay.toISOString().slice(0,10),endDate:fourDaysLater.toISOString().slice(0,10),weekdays:[0,1,2,3,4,5,6]};
  const budgetCheck=await send("/campaign-slots/preview",alice,{...dayPlan,mode:"daily",value:25002});
  assert.equal(budgetCheck.status,200,await budgetCheck.clone().text());
  const budgetPreview=(await budgetCheck.json() as {data:{activeDays:number;maxSlotsPerDay:number;slotsPerDay:number;unitPricePaise:number;totalSlots:number;estimatedTotalPaise:number;budgetRemainderPaise:number}}).data;
  assert.equal(budgetPreview.activeDays,4);
  assert.equal(budgetPreview.maxSlotsPerDay,2400);
  assert.equal(budgetPreview.slotsPerDay,Math.floor(25002/budgetPreview.unitPricePaise));
  assert.equal(budgetPreview.totalSlots,budgetPreview.slotsPerDay*4);
  assert.equal(budgetPreview.estimatedTotalPaise,budgetPreview.totalSlots*budgetPreview.unitPricePaise);
  assert.equal(budgetPreview.budgetRemainderPaise,25002-budgetPreview.slotsPerDay*budgetPreview.unitPricePaise);
  const slotCheck=await send("/campaign-slots/preview",alice,{...dayPlan,mode:"slots",value:50});
  assert.equal(slotCheck.status,200,await slotCheck.clone().text());
  assert.equal((await slotCheck.json() as {data:{slotsPerDay:number}}).data.slotsPerDay,50);
  const preview=await send("/campaign-slots/preview",alice,{businessId:business.id,areaId:area.id,mode:"slots",value:1,
   durationSeconds:15,startDate:future.toISOString().slice(0,10),endDate:future.toISOString().slice(0,10),weekdays:[future.getUTCDay()]});
  assert.equal(preview.status,422);

  const secondCity=await db.city.create({data:{slug:"pooled-city-"+tag,name:"Second city",countryCode:"IN",regionCode:"DL",timeZone:"Asia/Kolkata",state:"PUBLISHED"}});
  const secondArea=await db.zone.create({data:{cityId:secondCity.id,slug:"pooled-area-"+tag,name:"Second area",
   centerLat:28.6,centerLng:77.2,radiusMeters:100,state:"PUBLISHED"}});
  await db.campaignSlotRate.create({data:{areaId:secondArea.id,durationSeconds:15,pricePaise:300}});
  const secondSite=await db.location.create({data:{zoneId:secondArea.id,slug:"paired",name:"Second site",latitude:28.6,longitude:77.2,state:"PUBLISHED"}});
  const secondKey=generateKeyPairSync("ed25519").publicKey.export({type:"spki",format:"der"});
  await db.screen.create({data:{vehicleId:vehicle.id,locationId:secondSite.id,state:"PAIRED",placement:"BIKE_REAR",
   installationReference:"paired-pooled-fixture",credential:{create:{publicKeySpki:secondKey.toString("base64url"),
    fingerprint:createHash("sha256").update(secondKey).digest("hex")}}}});
  const day=nextDay.toISOString().slice(0,10);
  const target={kind:"areas",ids:[area.id,secondArea.id,area.id]};
  const poolInput={businessId:business.id,durationSeconds:15,mode:"slots",value:10,startDate:day,endDate:day,weekdays:[nextDay.getUTCDay()]};
  for(const scope of [target,{kind:"cities",ids:[city.id,secondCity.id]},{kind:"states",ids:["UP","DL"]},{kind:"india"}]){
   const result=await send("/campaign-slots/preview",alice,{...poolInput,target:scope});
   assert.equal(result.status,200,await result.clone().text());
   const quote=await data<{estimatedTotalPaise:number;totalSlots:number;bookedCount:number;areaAllocations:Record<string,{slotsPerDay:number}>}>(result);
   assert.equal(quote.totalSlots,10);
   if(scope.kind==="areas"||scope.kind==="cities"){
    assert.equal(quote.bookedCount,2);
    assert.equal(quote.estimatedTotalPaise,2000);
    assert.equal(quote.areaAllocations[area.id]?.slotsPerDay,5);
    assert.equal(quote.areaAllocations[secondArea.id]?.slotsPerDay,5);
   }
  }
  const pooledDraft=await send("/campaigns",alice,{businessId:business.id,title:"Multi-city slot campaign",creativeId:creative.id,
   startDate:day,endDate:day,weekdays:[nextDay.getUTCDay()],planning:{objective:"awareness",industry:"Retail",audience:"general",screenIds:[],budgetPaise:null,
    slotDurationSeconds:15,slotSelection:{target:{kind:"cities",ids:[city.id,secondCity.id]},mode:"slots",value:10}}});
  assert.equal(pooledDraft.status,201,await pooledDraft.clone().text());
  const pooledPath="/campaign-slots/bma-hold/"+(await data<{id:string}>(pooledDraft)).id;
  const poolQuote=await data<Quote&{holdOnly:boolean}>(await send(pooledPath,alice));
  assert.equal(poolQuote.requiredBma,"20");
  assert.equal(poolQuote.holdOnly,true,"The public fleet is not authorized for paid playback by this checkout.");
  const hosted=await send(pooledPath,alice,{expectedBma:poolQuote.requiredBma,expectedRevision:poolQuote.campaignRevision,expectedQuote:poolQuote.quote});
  assert.equal(hosted.status,201,await hosted.clone().text());
  const receipt=await data<Hold>(hosted);
  for(const id of [area.id,secondArea.id]){
   const live=await availabilityForDates(db,id,[nextDay],15,new Date());
   assert.equal(live.days[0]?.heldSeconds,75);
  }
  assert.equal((await send(pooledPath+"/cancel",alice,{holdId:receipt.id})).status,200);

 }finally{
  await new Promise<void>(resolve=>server.close(()=>resolve()));
  await db.$disconnect();
 }
});
