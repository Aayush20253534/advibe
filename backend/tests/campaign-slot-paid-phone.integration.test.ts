import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import type { AddressInfo } from "node:net";
import test from "node:test";
import { PrismaClient } from "@prisma/client";
import { createApp } from "../src/app.js";
import { loadConfig } from "../src/config/env.js";
import { createLogger } from "../src/lib/logger.js";
import { encryptTotpSecret } from "../src/modules/auth/mfa.js";
import { hashToken, mac, makeSessionToken } from "../src/modules/auth/security.js";
import { loadAuthSettings } from "../src/modules/auth/settings.js";
import { nextCampaignPhoneLease, completeCampaignPhoneLease, prepareCampaignPhoneHandoff, promoteCampaignPhoneHandoff, retainCampaignPhoneLease } from "../src/modules/campaign-slots/phone-delivery.js";
import { listBmaHistory } from "../src/modules/accounts/bma-history.js";
import { validatePlanning } from "../src/modules/campaigns/planning.js";
import { driverOperations } from "../src/modules/drivers/operations.js";
import { availableBma } from "../src/modules/tokens/bma-balance.js";

const uri=process.env.DATABASE_URL;
if(process.env.NODE_ENV!=="test"||process.env.DB_TEST_ALLOWED!=="true"||!uri)throw Error("Isolated test database required");
const dbUrl=new URL(uri);
if(!["localhost","127.0.0.1","[::1]"].includes(dbUrl.hostname)||!/(^|[_-])(test|ci)([_-]|$)/.test(dbUrl.pathname.slice(1)))
 throw Error("This suite must not target a shared database");

test("normal campaign checkout captures BMA once, only Admin-approved locked phone plays, rejection refunds",async()=>{
 const db=new PrismaClient(), tag=randomUUID(), now=new Date();
 const prior=process.env.CAMPAIGN_SLOT_REAL_BMA_ENABLED,mode=process.env.PHONE_PILOT_MODE;
 process.env.CAMPAIGN_SLOT_REAL_BMA_ENABLED="true";process.env.PHONE_PILOT_MODE="live";
 const config=loadConfig({NODE_ENV:"test",LOG_LEVEL:"silent"});
 const settings=loadAuthSettings({AUTH_SECRET:"ci_only_dev_test_auth_secret_32_characters_long_value",
  MFA_ENCRYPTION_KEY:"3f4e8bb1976542ac8ef51b03d9607a2acb8970645a1ed3c0b7d14982f63a0e57"},config);
 let previousAnchor:string|null=null, fixtureAnchor:string|null=null;
 let parkPosition=0, fixturePosition=0;
 const server=createApp(config,createLogger(config),async()=>{}, {db,settings,sender:async()=>{}},async()=>false).listen(0,"127.0.0.1");
 try{
  await once(server,"listening");
  const base="http://127.0.0.1:"+(server.address() as AddressInfo).port+"/api/v1";
  const actor=(role:"ADVERTISER"|"ADMIN"|"DRIVER")=>db.user.create({data:{
   role,status:"ACTIVE",displayName:role,email:role.toLowerCase()+"-"+tag+"@example.invalid",emailVerifiedAt:now,passwordHash:"fixture",
   ...(role==="ADVERTISER"?{advertiserKycStatus:"APPROVED",advertiserKycApprovedAt:now}:{}),
  }});
  const [owner,admin,driver]=await Promise.all([actor("ADVERTISER"),actor("ADMIN"),actor("DRIVER")]);
  const business=await db.business.create({data:{ownerUserId:owner.id,displayName:"Paid fixture",slug:"paid-"+tag,
   memberships:{create:{userId:owner.id,role:"OWNER"}}}});
  await db.adminMfaCredential.create({data:{userId:admin.id,enabledAt:now,
   secretCipher:encryptTotpSecret(settings,admin.id,"GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ")}});
  async function identity(userId:string,mfa=false){
   const token=makeSessionToken(),tokenHash=hashToken(token);
   await db.session.create({data:{userId,tokenHash,expiresAt:new Date(Date.now()+600_000),...(mfa?{mfaVerifiedAt:new Date()}:{}),}});
   return {cookie:"advibe_dev_session="+token,csrf:mac(settings,"csrf",tokenHash)};
  }
  const [payer,staff,staffNoMfa]=await Promise.all([identity(owner.id),identity(admin.id,true),identity(admin.id)]);
  const req=(who:typeof payer,path:string,body?:object,key=randomUUID())=>fetch(base+path,{
   method:body?"POST":"GET",headers:{Cookie:who.cookie,...(body?{Origin:"http://localhost:3000","Content-Type":"application/json","X-CSRF-Token":who.csrf,"Idempotency-Key":key}:{})},
   ...(body?{body:JSON.stringify(body)}:{}),
  });
  const read=async<T>(r:Response):Promise<T>=>(await r.json() as {data:T}).data;
  const city=await db.city.upsert({where:{slug:"prayagraj"},create:{slug:"prayagraj",name:"Prayagraj",state:"PUBLISHED",regionCode:"UP",countryCode:"IN",timeZone:"Asia/Kolkata"},update:{}});
  const area=await db.zone.create({data:{cityId:city.id,name:"Paid delivery fixture",slug:"paid-"+tag,state:"PUBLISHED",centerLat:25.43,centerLng:81.85,radiusMeters:100,populationMin:120_000,populationMax:240_000}});
  await db.campaignSlotRate.create({data:{areaId:area.id,durationSeconds:15,pricePaise:13500}});
  const binding={businessId:business.id,driverUserId:driver.id,areaId:area.id,name:"Paired paid fixture",latitude:25.43,longitude:81.85,radiusM:100,
   priceBma:1,tokenHash:"b".repeat(64),removedAt:null,playerLockedAt:null,lastCheckInAt:null,locationState:null};
  // The full CI suite leaves earlier synthetic devices in this disposable
  // database. Temporarily park that anchor rather than deleting its history.
  const fixtures=await db.phonePilotDevice.findMany({select:{id:true,singleton:true}});
  const vacant=Array.from({length:49},(_,i)=>50-i).filter(n=>!fixtures.some(row=>row.singleton===n));
  assert.ok(vacant.length>=2);
  parkPosition=vacant[0]!;fixturePosition=vacant[1]!;
  previousAnchor=fixtures.find(row=>row.singleton===1)?.id??null;
  if(previousAnchor)await db.phonePilotDevice.update({where:{id:previousAnchor},data:{singleton:parkPosition}});
  const phone=await db.phonePilotDevice.create({data:{singleton:1,...binding}});
  fixtureAnchor=phone.id;
  assert.equal(city.isPilot,false,"Fixture is private, not the public pilot city");
  const privatePlan={objective:"awareness",industry:"Retail",audience:"general",screenIds:[],budgetPaise:null,
   slotDurationSeconds:15 as const,slotSelection:{areaId:area.id,mode:"slots" as const,value:1}} satisfies NonNullable<Parameters<typeof validatePlanning>[1]>;
  await db.$transaction(tx=>validatePlanning(tx,privatePlan,"BIKE_REAR",true,business.id));
  await assert.rejects(db.$transaction(tx=>validatePlanning(tx,privatePlan,"BIKE_REAR",true)),
   /Choose a published campaign area/,"Advertisers without the private owner scope cannot save this area");
  await assert.rejects(db.$transaction(tx=>validatePlanning(tx,privatePlan,"BIKE_REAR",true,randomUUID())),
   /Choose a published campaign area/,"Another business cannot use this paired screen");
  const digest="a".repeat(64);
  const media=await db.mediaAsset.create({data:{businessId:business.id,uploaderUserId:owner.id,state:"READY",mimeType:"video/mp4",
   expectedBytes:500,expectedSha256:digest,sourceKey:"fixture-source/"+tag,sourceVersionId:"src",uploadExpiresAt:new Date(+now+60_000),
   uploadedAt:now,scannedAt:now,processedAt:now,sourceSha256:digest,processedKey:"fixture-private/"+tag,processedVersionId:"processed",
   processedSha256:digest,processedMimeType:"video/mp4",durationMs:8000,width:1080,height:1920,displayAspectVerified:true}});
  const creative=await db.creative.create({data:{ownerBusinessId:business.id,title:"Approved launch rehearsal clip",mediaAssetId:media.id,
   placement:"BIKE_REAR",approval:"APPROVED",reviewedAt:now,reviewedByUserId:admin.id,reviewReason:"Synthetic ready media fixture"}});
  const campaignDay=new Date(new Date(+now+2*86_400_000).toISOString().slice(0,10)+"T00:00:00Z");
  const makeCampaign=(title:string,assetCreativeId=creative.id)=>db.campaign.create({data:{ownerBusinessId:business.id,createdByUserId:owner.id,title,creativeId:assetCreativeId,
   startDate:campaignDay,endDate:campaignDay,weekdays:[campaignDay.getUTCDay()],startMinute:540,endMinute:1260,
   planning:{slotDurationSeconds:15,slotSelection:{areaId:area.id,mode:"slots",value:1}}}});
  await db.bmaSignupCredit.create({data:{userId:owner.id,credits:500,expiresAt:new Date(+now+7*86_400_000)}});
  type Quote={holdOnly:boolean;canCheckout:boolean;requiredBma:string;campaignRevision:number;quote:string};
  type Order={id:string;holdOnly:boolean;status:string;payment:{status:string;refundedAt:string|null}};
  async function checkout(title:string,assetCreativeId?:string){
   const campaign=await makeCampaign(title,assetCreativeId);
   const path="/campaign-slots/bma-hold/"+campaign.id;
   const q=await read<Quote>(await req(payer,path));
   assert.equal(q.canCheckout,true,JSON.stringify(q));
   assert.equal(q.holdOnly,false);
   assert.equal(q.requiredBma,"135");
   const body={expectedBma:q.requiredBma,expectedQuote:q.quote,expectedRevision:q.campaignRevision};
   const key=randomUUID(), r=await req(payer,path,body,key);
   assert.equal(r.status,201,await r.clone().text());
   const order=await read<Order>(r);
   assert.equal(order.payment.status,"PAID");
   assert.equal(order.status,"PENDING_REVIEW");
   assert.equal((await read<Order>(await req(payer,path,body,key))).id,order.id);
   return order;
  }
  const order=await checkout("Paid campaign for delivery");
  const dashboard="/reports/dashboard?businessId="+business.id;
  const dashboardMetrics=async()=>{
   const res=await req(payer,dashboard);
   assert.equal(res.status,200,await res.clone().text());
   return (await read<{metrics:{bmaDeliveredSpendPaise:string|null;potentialReach:{min:number;max:number}|null}}>(res)).metrics;
  };
  assert.equal((await dashboardMetrics()).potentialReach,null);
  assert.equal((await dashboardMetrics()).bmaDeliveredSpendPaise,"0","An upfront payment is not delivered spend until playback is confirmed");
  assert.equal(await availableBma(db,owner.id),365n);
  const starts=new Date(campaignDay.toISOString().slice(0,10)+"T10:00:00+05:30");
  const online={...phone,locationState:"inside",lastCheckInAt:starts};
  const storage={signedGet:async()=>"https://media.example.invalid/approved"};
  const offer=(device:typeof online)=>db.$transaction(tx=>nextCampaignPhoneLease(tx,device,starts,storage,()=>starts));
  const locked={...online,playerLockedAt:starts};
  assert.equal(await offer(locked),null,"A paid but unapproved campaign must not play");
  const review="/admin/campaign-slots/bma-holds/"+order.id+"/decision";
  const approve={decision:"APPROVED",reason:"Reviewed the ready creative and all booked slots"};
  assert.notEqual((await req(staffNoMfa,review,approve)).status,200);
  const approved=await req(staff,review,approve);
  assert.equal(approved.status,200,await approved.clone().text());
  assert.equal(await offer(online),null,"Paid playback requires the player lock");
  assert.equal(await offer({...locked,locationState:"outside"}),null,"Leaving the area blocks new plays");
  const lease=await offer(locked);
  assert.equal(lease?.orderId,order.id);
  assert.equal(lease?.durationMs,8000);
  assert.equal((await offer(locked))?.id,lease?.id,"Repeated check-in keeps the same lease");
  assert.ok(lease);
  const stopAt=new Date(+starts+8_000);
  const complete=()=>db.$transaction(tx=>completeCampaignPhoneLease(tx,locked,lease.id,stopAt));
  assert.equal(await complete(),true);
  assert.equal(await complete(),true,"Verified playback completion is idempotent");
  assert.equal(await db.$transaction(tx=>nextCampaignPhoneLease(tx,locked,stopAt,storage,()=>stopAt)),null,
   "Finishing the video early does not free the reserved 15-second slot");
  assert.equal(await availableBma(db,owner.id),365n,"Playback never charges a second time");
  // The dispatcher uses a synthetic future clock. Move this completed fixture
  // into the reporting window before exercising the real HTTP map endpoint.
  const reportAt=new Date(Date.now()-1000);
  await db.campaignSlotPlayback.update({where:{id:lease.id},data:{startedAt:new Date(+reportAt-8000),
   slotUntil:new Date(+reportAt+7000),leaseExpiresAt:new Date(+reportAt+11000),deliveredAt:reportAt}});
  const paidCampaign=await db.campaignBmaHold.findUniqueOrThrow({where:{id:order.id},select:{campaignId:true}});
  await db.campaignPlaybackTrailPoint.create({data:{playbackId:lease.id,bucketAt:reportAt,latCell:25430,lngCell:81850}});
  const map=await req(payer,"/campaigns/"+paidCampaign.campaignId+"/delivery-map");
  assert.equal(map.status,200,await map.clone().text());
  const coverage=await read<{progress:unknown;areas:{area:string;center:{lat:number;lng:number}}[];trail:{segments:unknown[][]}}>(map);
  assert.deepEqual(coverage.trail.segments,[[{lat:25.43,lng:81.85,time:reportAt.toISOString()}]]);
  assert.equal(JSON.stringify(coverage.trail).includes(lease.id),false,"Never expose the player or lease identifier");
  assert.deepEqual(coverage.progress,{bookedSlots:1,completedSlots:1,slotSeconds:15});
  assert.deepEqual(coverage.areas.map(({area,center})=>({area,center})),
   [{area:"Paid delivery fixture",center:{lat:25.43,lng:81.85}}]);
  const rows=await read<Array<{id:string;delivery?:{areaName:string;completedSlots:number;bookedSlots:number;confirmedPlays:number;paidBma:string;viewRange:{min:number;max:number}|null}}>>(await req(payer,"/campaigns?businessId="+business.id));
  const inline=rows.find(row=>row.id===paidCampaign.campaignId)?.delivery;
  assert.ok(inline);
  assert.equal(inline.areaName,"Paid delivery fixture");
  assert.equal(inline.completedSlots,1);
  assert.equal(inline.bookedSlots,1);
  assert.equal(inline.confirmedPlays,1);
  assert.equal(inline.paidBma,"135");
  assert.deepEqual(inline.viewRange,{min:1,max:10});
  const played=await dashboardMetrics();
  assert.equal(played.bmaDeliveredSpendPaise,"13500","The confirmed legacy slot contributes ₹135");
  assert.deepEqual(played.potentialReach,{min:1,max:10});
  assert.equal(JSON.stringify(inline).includes(lease.id),false);
  const reject=await checkout("Paid campaign rejected by admin");
  assert.equal(await availableBma(db,owner.id),230n);
  const rejected=await req(staff,"/admin/campaign-slots/bma-holds/"+reject.id+"/decision",{decision:"REJECTED",reason:"The supplied campaign does not meet content rules"});
  assert.equal(rejected.status,200,await rejected.clone().text());
  assert.equal((await read<Order>(rejected)).payment.status,"REFUNDED");
  assert.equal((await dashboardMetrics()).bmaDeliveredSpendPaise,"13500","A rejected booking does not add any delivered spend");
  assert.equal(await availableBma(db,owner.id),365n);
  const history=await listBmaHistory(db,owner.id,{limit:25});
  assert.equal(history.data.filter(item=>item.kind==="slot_payment").length,2);
  assert.equal(history.data.filter(item=>item.kind==="slot_refund").length,1);
  // A 15 s booking spends 12 s on three full 4 s loops; no fourth loop is authorized.
  const previousContinuous=process.env.CAMPAIGN_SLOT_CONTINUOUS_ENABLED;
  process.env.CAMPAIGN_SLOT_CONTINUOUS_ENABLED="true";
  try {
   await db.mediaAsset.update({where:{id:media.id},data:{durationMs:4000}});
   const repeatOrder=await checkout("Paid continuous fixture");
   const decision=await req(staff,"/admin/campaign-slots/bma-holds/"+repeatOrder.id+"/decision",approve);
   assert.equal(decision.status,200,await decision.clone().text());
   const startRepeat=new Date(+starts+30_000);
   const repeatingPhone={...locked,lastCheckInAt:startRepeat};
   const schedule=(t:Date,supported=true,partialCapable=false)=>db.$transaction(tx=>nextCampaignPhoneLease(tx,{...repeatingPhone,lastCheckInAt:t},t,storage,()=>t,supported,partialCapable));
   assert.equal(await schedule(startRepeat,false),null,"Old player builds cannot consume repeat leases");
   const block=await schedule(startRepeat);
   assert.ok(block&&"targetPlays" in block);
   assert.equal(block.targetPlays,3);
   const mark=(at:number,n:number)=>db.$transaction(tx=>completeCampaignPhoneLease(tx,repeatingPhone,block.id,new Date(+startRepeat+at),n));
   await assert.rejects(mark(4000,3),/no longer authorized/);
   assert.equal(await mark(4100,1),true);
   assert.equal(await mark(4200,1),true,"Receipt retry never double counts");
   assert.equal((await db.campaignSlotPlayback.findUniqueOrThrow({where:{id:block.id}})).confirmedPlays,1);
   const readAt=new Date(+startRepeat+4200);
   await db.phonePilotDevice.update({where:{id:phone.id},data:{playerLockedAt:startRepeat,lastCheckInAt:startRepeat,locationState:"inside"}});
   const assigned=(await driverOperations(db,driver.id,readAt)).phoneAssignments;
   const current=assigned.find(a=>a.status==="in_progress");
   assert.ok(current);
   assert.equal(current.screenName,binding.name);
   assert.equal(current.area,area.name);
   assert.equal(current.confirmedPlays,1,"Retried confirmations must count only once");
   assert.equal(current.deliveredSeconds,4);
   assert.deepEqual(Object.keys(current).sort(),
    ["area","assignedAt","confirmedPlays","deliveredSeconds","id","lastPlayedAt","screenName","status"]);
   const replacementDriver=await db.user.create({data:{role:"DRIVER",status:"ACTIVE",displayName:"Replacement driver",
    email:"replacement-"+tag+"@example.invalid",emailVerifiedAt:now,passwordHash:"fixture"}});
   await db.phonePilotDevice.update({where:{id:phone.id},data:{driverUserId:replacementDriver.id}});
   try {
    assert.deepEqual((await driverOperations(db,replacementDriver.id,readAt)).phoneAssignments,[],
     "A current device owner must not see the prior driver's ads or receipts");
    assert.deepEqual((await driverOperations(db,driver.id,readAt)).phoneAssignments,[],
     "The prior driver must not see a device that no longer belongs to them");
   } finally {
    await db.phonePilotDevice.update({where:{id:phone.id},data:{driverUserId:driver.id}});
   }
   assert.equal(await mark(8200,2),true);
   assert.equal(await mark(12300,3),true);
   assert.equal((await db.campaignSlotPlayback.findUniqueOrThrow({where:{id:block.id}})).state,"delivered");
   const tailStart=new Date(+startRepeat+15000);
   assert.equal(await schedule(tailStart),null,"Older players cannot receive a partial lease");
   const tail=await schedule(tailStart,true,true);
   assert.ok(tail&&"partialPlayMs" in tail);
   assert.equal(tail.partialPlayMs,3000,"The 3 seconds left in a 15s booking may play once");
   assert.equal(await schedule(tailStart),null,"A legacy player must not inherit the partial lease");
   const tailProof=(elapsed:number, partial=true)=>db.$transaction(tx=>completeCampaignPhoneLease(
    tx,{...repeatingPhone,lastCheckInAt:tailStart},tail.id,new Date(+tailStart+elapsed),undefined,false,partial));
   await assert.rejects(tailProof(2999),{code:"CAMPAIGN_PLAYBACK_INVALID"});
   await assert.rejects(tailProof(3100,false),{code:"CAMPAIGN_PLAYBACK_INVALID"});
   assert.equal(await tailProof(3100),true);
   assert.equal(await tailProof(3200),true,"A partial confirmation retries idempotently");
   const deliveredTail=await db.campaignSlotPlayback.findUniqueOrThrow({where:{id:tail.id}});
   assert.equal(deliveredTail.state,"delivered");
   assert.equal(deliveredTail.confirmedPlays,0,"The partial turn is not a full play");
   assert.equal(await schedule(new Date(+tailStart+3300),true,true),null,"No airtime is left after the cut");
   assert.equal(await availableBma(db,owner.id),230n,"Looping does not create extra debits");

   await db.bmaAdminAdjustment.create({data:{targetUserId:owner.id,adminUserId:admin.id,requestKey:randomUUID(),delta:500,
    reason:"Disposable three-campaign rotation fixture",expiresAt:new Date(+now+7*86400000)}});
   async function approvedCreative(title:string,durationMs:number){
    const file=await db.mediaAsset.create({data:{businessId:business.id,uploaderUserId:owner.id,state:"READY",mimeType:"video/mp4",
     expectedBytes:500,expectedSha256:digest,sourceKey:"fixture-source/"+tag+title,sourceVersionId:"src",uploadExpiresAt:new Date(+now+60000),
     uploadedAt:now,scannedAt:now,processedAt:now,sourceSha256:digest,processedKey:"fixture-private/"+tag+title,
     processedVersionId:"processed",processedSha256:digest,processedMimeType:"video/mp4",durationMs,width:1080,height:1920,displayAspectVerified:true}});
    return db.creative.create({data:{ownerBusinessId:business.id,title,mediaAssetId:file.id,placement:"BIKE_REAR",
     approval:"APPROVED",reviewedAt:now,reviewedByUserId:admin.id,reviewReason:"Synthetic rotation fixture"}});
   }
   const [creativeB,creativeC]=await Promise.all([approvedCreative("Six",6000),approvedCreative("Five",5000)]);
   const orderA=await checkout("Rotation A");
   const orderB=await checkout("Rotation B",creativeB.id);
   const orderC=await checkout("Rotation C",creativeC.id);
   async function releaseOrder(id:string){
    const result=await req(staff,"/admin/campaign-slots/bma-holds/"+id+"/decision",approve);
    assert.equal(result.status,200,await result.clone().text());
   }
   let virtualTime=+starts+60_000;
   const rotationOffer=()=>db.$transaction(tx=>nextCampaignPhoneLease(tx,{...locked,lastCheckInAt:new Date(virtualTime)},new Date(virtualTime),storage,()=>new Date(virtualTime)));
   const rotationReceipt=(id:string,n:number,early=false)=>db.$transaction(tx=>completeCampaignPhoneLease(
    tx,{...locked,lastCheckInAt:new Date(virtualTime)},id,new Date(virtualTime),n,early));
   await releaseOrder(orderA.id);
   const solo=await rotationOffer();
   assert.ok(solo&&"targetPlays" in solo&&solo.targetPlays===3,"A single eligible ad can repeat without new leases");
   assert.equal(solo.orderId,orderA.id);
   await releaseOrder(orderB.id);
   await releaseOrder(orderC.id);
   virtualTime+=1_000;
   const preempt=await rotationOffer();
   assert.equal(preempt?.id,solo.id,"A competing ad does not cut off the clip being shown");
   assert.ok(preempt&&"yieldAfterClip" in preempt&&preempt.yieldAfterClip,"Yield once the current clip finishes");
   virtualTime+=3_100;
   assert.equal(await rotationReceipt(solo.id,1,true),true);
   assert.equal(await rotationReceipt(solo.id,1,true),true,"Yield receipts are idempotent");
   const fixtureDevice=()=>({...locked,lastCheckInAt:new Date(virtualTime)});
   const at=()=>new Date(virtualTime);
   const first=await rotationOffer();
   assert.ok(first&&first.orderId===orderB.id);
   assert.deepEqual(await db.$transaction(tx=>retainCampaignPhoneLease(tx,fixtureDevice(),first.id,at(),true)),{id:first.id,yieldAfterClip:false});
   assert.equal(await db.$transaction(tx=>retainCampaignPhoneLease(tx,{...fixtureDevice(),locationState:"outside"},first.id,at(),true)),null);
   assert.equal(await db.$transaction(tx=>retainCampaignPhoneLease(tx,{...fixtureDevice(),id:randomUUID()},first.id,at(),true)),null);
   const aborted=await db.$transaction(tx=>prepareCampaignPhoneHandoff(tx,fixtureDevice(),first.id,at(),true,storage,at));
   assert.ok(aborted&&aborted.orderId===orderC.id);
   assert.equal(await db.campaignSlotPlayback.count({where:{id:aborted.id,state:"queued",confirmedPlays:0}}),1);
   assert.equal(await db.$transaction(tx=>prepareCampaignPhoneHandoff(tx,fixtureDevice(),first.id,at(),true,storage,at)),null,"Only one signed standby");
   await assert.rejects(rotationReceipt(aborted.id,1),{code:"CAMPAIGN_PLAYBACK_PENDING"});
   await db.campaignSlotPlayback.update({where:{id:aborted.id},data:{state:"failed"}});
   const standby=await db.$transaction(tx=>prepareCampaignPhoneHandoff(tx,fixtureDevice(),first.id,at(),true,storage,at));
   assert.ok(standby&&standby.orderId===orderC.id,"A discarded standby was never served and must not count as a turn");
   virtualTime+=12_700;
   assert.ok(virtualTime>Date.parse(standby.startBy),"The predecessor acknowledgement arrived after the instant-switch deadline");
   assert.ok(virtualTime<Date.parse(first.expiresAt),"But its playback receipt is still valid");
   await db.$transaction(async tx=>{
    assert.equal(await completeCampaignPhoneLease(tx,fixtureDevice(),first.id,at(),1),true);
    await promoteCampaignPhoneHandoff(tx,fixtureDevice(),first.id,at());
    await promoteCampaignPhoneHandoff(tx,fixtureDevice(),first.id,at());
   });
   assert.equal((await rotationOffer())?.id,standby.id,"The reserved turn becomes active once without drawing a second lease");
   virtualTime+=5100;
   assert.equal(await rotationReceipt(standby.id,1),true);
   // A missing HTTP response can be recovered idempotently even after expiry.
   assert.equal(await db.$transaction(tx=>completeCampaignPhoneLease(tx,{...fixtureDevice(),lastCheckInAt:null},first.id,new Date(virtualTime+30000),1)),true);
   for(const [expected,ms] of [[orderA.id,4000],[orderB.id,6000],
    [orderC.id,5000],[orderA.id,4000],[orderC.id,5000]] as const){
    const next=await rotationOffer();
    assert.ok(next&&"targetPlays" in next);
    assert.equal(next.orderId,expected,"A-B-C until B has no airtime for another complete clip");
    assert.equal(next.targetPlays,1);
    virtualTime+=ms+100;
    assert.equal(await rotationReceipt(next.id,1),true);
   }
   assert.equal(await rotationOffer(),null,"No campaign can start a partial play when its remaining airtime is too short");
  } finally {
   if(previousContinuous===undefined)delete process.env.CAMPAIGN_SLOT_CONTINUOUS_ENABLED;
   else process.env.CAMPAIGN_SLOT_CONTINUOUS_ENABLED=previousContinuous;
  }
 } finally {
  if(fixtureAnchor)await db.phonePilotDevice.update({where:{id:fixtureAnchor},data:{singleton:fixturePosition,removedAt:new Date(),tokenHash:null}});
  if(previousAnchor)await db.phonePilotDevice.update({where:{id:previousAnchor},data:{singleton:1}});
  if(prior===undefined)delete process.env.CAMPAIGN_SLOT_REAL_BMA_ENABLED;else process.env.CAMPAIGN_SLOT_REAL_BMA_ENABLED=prior;
  if(mode===undefined)delete process.env.PHONE_PILOT_MODE;else process.env.PHONE_PILOT_MODE=mode;
  await new Promise<void>(resolve=>server.close(()=>resolve()));
  await db.$disconnect();
 }
});
