import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import type { AddressInfo } from "node:net";
import test from "node:test";
import argon2 from "argon2";
import { PrismaClient,type User } from "@prisma/client";
import { normalizeCampaignQrDestination,planningInput } from "../src/modules/campaigns/schemas.js";
import { dashboardSummary } from "../src/modules/campaigns/dashboard.js";
import { createApp } from "../src/app.js";
import { loadConfig } from "../src/config/env.js";
import { createLogger } from "../src/lib/logger.js";
import { hashToken,mac,makeSessionToken } from "../src/modules/auth/security.js";
import { encryptTotpSecret } from "../src/modules/auth/mfa.js";
import { loadAuthSettings } from "../src/modules/auth/settings.js";
const uri=process.env.DATABASE_URL;
if(process.env.NODE_ENV!=="test"||process.env.DB_TEST_ALLOWED!=="true"||!uri)
 throw Error("B12 tests require isolated PostgreSQL");
const url=new URL(uri);
if(!["localhost","127.0.0.1","::1"].includes(url.hostname)||
 !/(^|[_-])(test|ci)([_-]|$)/.test(url.pathname.slice(1)))
 throw Error("B12 refuses remote databases");

test("optional campaign QR links accept HTTPS destinations without fetching or accepting unsafe URLs",()=>{
 const plan={objective:"promotion",industry:"Retail",audience:"local_shoppers",screenIds:[],budgetPaise:null};
 assert.deepEqual(planningInput.parse({...plan,qrDestinationUrl:"  "}),plan);
 assert.deepEqual(planningInput.parse(plan),plan);
 for(const [value,expected] of [
  [" Example.COM ", "https://example.com/"],
  ["instagram.com/yourbrand", "https://instagram.com/yourbrand"],
  ["https://example.co.in/new?src=qr#page","https://example.co.in/new?src=qr#page"],
 ])assert.equal(planningInput.parse({...plan,qrDestinationUrl:value}).qrDestinationUrl,expected);
 for(const bad of ["http://example.com","javascript:alert(1)","https:///example.com","https://user@example.com",
  "https://127.0.0.1/x","https://0x7f000001","https://[::1]","https://localhost","https://printer.internal",
  "https://example.com:8443","//example.com","hello world","example.com/a"+"b".repeat(500),"@brand"]){
  assert.equal(normalizeCampaignQrDestination(bad),null,bad);
  assert.equal(planningInput.safeParse({...plan,qrDestinationUrl:bad}).success,false,bad);
 }
});

test("B12 advertiser ownership, submitted snapshots and MFA review lifecycle",async()=>{
 const db=new PrismaClient();
 const config=loadConfig({NODE_ENV:"test",LOG_LEVEL:"silent"});
 const settings=loadAuthSettings({AUTH_SECRET:"ci_only_dev_test_auth_secret_32_characters_long_value",
 MFA_ENCRYPTION_KEY:"3f4e8bb1976542ac8ef51b03d9607a2acb8970645a1ed3c0b7d14982f63a0e57"},config);
 await db.$connect();
 const seed=randomUUID().slice(0,8);
 const pw=await argon2.hash("B12-Strong-Password-2026!",{type:argon2.argon2id});
 const users=await Promise.all(["owner","stranger","admin","driver"].map(async kind=>
  db.user.create({data:{email:"b12-"+kind+"-"+seed+"@example.invalid",
   displayName:"B12 "+kind,passwordHash:pw,status:"ACTIVE",emailVerifiedAt:new Date(),
   role:kind==="admin"?"ADMIN":kind==="driver"?"DRIVER":"ADVERTISER",
   // Synthetic operational advertisers have already passed the KYC gate.
   ...(kind!=="admin"&&kind!=="driver"?{advertiserKycStatus:"APPROVED" as const,advertiserKycApprovedAt:new Date()}:{})}})));
 const [owner,stranger,admin]=users as [User,User,User,User];
 await db.adminMfaCredential.create({data:{userId:admin.id,
  secretCipher:encryptTotpSecret(settings,admin.id,"GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ"),
  enabledAt:new Date(Date.now()-60000)}});
 type Identity={cookie:string;csrf:string};
 const session=async(u:User,mfa=true):Promise<Identity>=>{
  const token=makeSessionToken();
  await db.session.create({data:{userId:u.id,tokenHash:hashToken(token),
   expiresAt:new Date(Date.now()+600000),
   ...(u.role==="ADMIN"&&mfa?{mfaVerifiedAt:new Date()}:{}),
  }});
  return {cookie:"advibe_dev_session="+token,csrf:mac(settings,"csrf",hashToken(token))};
 };
 const [alice,bob,staff,motorist]=await Promise.all(users.map(u=>session(u)));
 const adminNoMfa=await session(admin,false);
 const business=await db.business.create({data:{ownerUserId:owner.id,
  slug:"b12-"+seed,displayName:"B12 Advertiser"}});
 const other=await db.business.create({data:{ownerUserId:stranger.id,
  slug:"other-b12-"+seed,displayName:"B12 Another Company"}});
 await db.businessMembership.createMany({data:[
  {businessId:business.id,userId:owner.id,role:"OWNER"},
  {businessId:other.id,userId:stranger.id,role:"OWNER"}]});
 const digest="a".repeat(64);
 async function creativeFor(businessId:string,userId:string,approved:boolean,video:{durationMs:number|null}|null=null){
  const asset=await db.mediaAsset.create({data:{businessId,uploaderUserId:userId,
   state:"READY",mimeType:video?"video/mp4":"image/png",expectedBytes:100,expectedSha256:digest,
   sourceKey:"creative-source/"+businessId+"/"+randomUUID(),
   sourceVersionId:"source-v1",uploadExpiresAt:new Date(Date.now()+60000),
   uploadedAt:new Date(),scannedAt:new Date(),processedAt:new Date(),
   sourceSha256:digest,processedKey:"creative-processed/"+businessId+"/"+randomUUID(),
   processedVersionId:"processed-v1",processedSha256:digest,
   processedMimeType:video?"video/mp4":"image/png",durationMs:video?.durationMs,width:1080,height:1920,displayAspectVerified:video!==null}});
  return db.creative.create({data:{ownerBusinessId:businessId,
   title:"B12 reviewed artwork",placement:video?"BIKE_REAR":"CAR_INTERIOR",mediaAssetId:asset.id,
   ...(approved?{approval:"APPROVED",reviewedByUserId:admin.id,
    reviewedAt:new Date(),reviewReason:"Human-approved test creative"}:{})}});
 }
 const creative=await creativeFor(business.id,owner.id,true);
 const pending=await creativeFor(business.id,owner.id,false);
 const foreignCreative=await creativeFor(other.id,stranger.id,true);
 const app=createApp(config,createLogger(config),async()=>{await db.user.count();},
  {db,settings,sender:async()=>{}},async()=>false);
 const server=app.listen(0,"127.0.0.1");
 try{
  await once(server,"listening");
  const root="http://127.0.0.1:"+(server.address() as AddressInfo).port+"/api/v1";
  const send=(method:string,path:string,who?:Identity,body?:object,key?:string,csrf=true)=>{
   const headers:Record<string,string>={Origin:"http://localhost:3000"};
   if(who)headers.Cookie=who.cookie;
   if(who&&csrf)headers["X-CSRF-Token"]=who.csrf;
   if(key)headers["Idempotency-Key"]=key;
   if(body)headers["Content-Type"]="application/json";
   return fetch(root+path,{method,headers,...(body?{body:JSON.stringify(body)}:{})});
  };
  const post=(path:string,body:object,who?:Identity,key?:string)=>send("POST",path,who,body,key);
  const get=(path:string,who?:Identity)=>send("GET",path,who);
  const patch=(path:string,body:object,who?:Identity)=>send("PATCH",path,who,body);
  const date=(n:number)=>new Date(Date.now()+n*86400000).toISOString().slice(0,10);
  const payload={businessId:business.id,title:"Festival campaign",creativeId:creative.id,
   startDate:date(3),endDate:date(7),weekdays:[0,1,2,3,4,5,6],
   timeWindow:{start:"08:00",end:"20:00"},planning:{objective:"promotion",industry:"Retail",audience:"local_shoppers",screenIds:[],budgetPaise:500000}};
  assert.equal((await post("/campaigns",payload,alice)).status,422);
  assert.equal((await send("POST","/campaigns",alice,payload,"no-csrf-"+seed,false)).status,403);
  assert.equal((await post("/campaigns",payload,motorist,"driver-"+seed)).status,403);
  assert.equal((await post("/campaigns",payload,bob,"foreign-"+seed)).status,404);
  assert.equal((await post("/campaigns",{...payload,creativeId:foreignCreative.id},
   alice,"foreign-creative-"+seed)).status,422);
  assert.equal((await post("/campaigns",{...payload,timeWindow:{start:"20:00",end:"08:00"}},
   alice,"bad-clock-"+seed)).status,422);
  assert.equal((await post("/campaigns",{...payload,endDate:date(90)},
   alice,"long-"+seed)).status,422);
  assert.equal((await post("/campaigns",{...payload,planning:{...payload.planning,screenIds:[randomUUID()]}},alice,"bad-screen-"+seed)).status,422);
  assert.equal((await post("/campaigns",{...payload,planning:{...payload.planning,budgetPaise:-1}},alice,"bad-budget-"+seed)).status,422);
  const created=await post("/campaigns",payload,alice,"campaign-"+seed);
  assert.equal(created.status,201);
  const draft=(await created.json() as {data:{id:string;status:string;revision:number;
   inventoryStatus:string;planning:unknown;timeWindow:{start:string;end:string}}}).data;
  assert.equal(draft.status,"draft");assert.equal(draft.revision,1);
  assert.equal(draft.inventoryStatus,"NOT_BOOKED");
  assert.equal(draft.timeWindow.end,"20:00");assert.deepEqual(draft.planning,payload.planning);
  assert.equal((await post("/campaigns",payload,alice,"campaign-"+seed)).status,201);
  assert.equal(await db.campaign.count({where:{ownerBusinessId:business.id}}),1);
  assert.equal((await post("/campaigns",{...payload,title:"Changed"},
   alice,"campaign-"+seed)).status,409);
  assert.equal((await get("/campaigns/"+draft.id,bob)).status,404);
  assert.equal((await get("/campaigns/"+draft.id,alice)).status,200);
  assert.equal((await get("/campaigns?businessId="+business.id,bob)).status,404);
  assert.deepEqual((await (await get("/campaigns",bob)).json() as {data:unknown[]}).data,[]);
  assert.equal((await get("/campaigns",staff)).status,200);
  assert.equal((await get("/campaigns?status=wrong",alice)).status,422);
  const filtered=await get("/campaigns?businessId="+business.id+"&placement=car_interior&sort=newest&limit=1",alice);
  assert.equal(filtered.status,200);
  const first=(await filtered.json() as {data:Array<{id:string;creative:{placement:string}}>}).data;
  assert.equal(first[0]?.id,draft.id);assert.equal(first[0]?.creative.placement,"car_interior");
  assert.deepEqual((await (await get("/campaigns?businessId="+business.id+"&q=never-matches",alice)).json() as {data:unknown[]}).data,[]);
  assert.equal((await get("/campaigns?businessId="+business.id+"&sort=invalid",alice)).status,422);
  assert.equal((await patch("/campaigns/"+draft.id,{expectedRevision:2,title:"stale"},alice)).status,409);
  const campaignSummary="/reports/campaign-summary?businessId="+business.id;
  assert.equal((await get(campaignSummary)).status,401);
  assert.equal((await get(campaignSummary,bob)).status,404);
  assert.equal((await get(campaignSummary,motorist)).status,403);
  assert.equal((await get(campaignSummary,staff)).status,403);
  assert.equal((await get(campaignSummary+"&status=draft",alice)).status,422);
  assert.equal((await get("/reports/campaign-summary?businessId=no",alice)).status,422);
  const totalResponse=await get(campaignSummary,alice);
  assert.equal(totalResponse.status,200);
  assert.equal(totalResponse.headers.get("cache-control"),"private, no-store");
  assert.deepEqual(await totalResponse.json(),{data:{businessId:business.id,total:1,statusCounts:{draft:1}}});
  const noRecords=await get("/reports/campaign-summary?businessId="+other.id,bob);
  assert.equal(noRecords.status,200);
  assert.deepEqual(await noRecords.json(),{data:{businessId:other.id,total:0,statusCounts:{}}});
  const dashboard="/reports/dashboard?businessId="+business.id;
  assert.equal((await get(dashboard,bob)).status,404);
  assert.equal((await get(dashboard,motorist)).status,403);
  assert.equal((await get("/reports/dashboard",alice)).status,422);
  const initial=await get(dashboard,alice);
  assert.equal(initial.status,200);
  const summary=(await initial.json() as {data:{businessId:string;metrics:{campaigns:number;approved:number;inReview:number;readyCreatives:number;impressions:null;totalSpendPaise:string;bmaDeliveredSpendPaise:string;potentialReach:null;activeLocations:number};recentCampaigns:Array<{id:string}>;activity:Array<{count:number}>;topFormats:Array<{placement:string;count:number}>}}).data;
  assert.equal(summary.businessId,business.id);
  assert.deepEqual(summary.metrics,{campaigns:1,approved:0,inReview:0,readyCreatives:1,impressions:null,totalSpendPaise:"0",bmaDeliveredSpendPaise:"0",potentialReach:null,activeLocations:summary.metrics.activeLocations});
  assert.ok(Number.isInteger(summary.metrics.activeLocations)&&summary.metrics.activeLocations>=0);
  assert.equal(summary.recentCampaigns[0]?.id,draft.id);
  assert.equal(summary.activity.reduce((sum,x)=>sum+x.count,0),1);
  assert.deepEqual(summary.topFormats,[{placement:"car_interior",count:1}]);
  const partialDb=db.$extends({query:{paymentOrder:{aggregate:async()=>{throw new Error("Synthetic spend outage");}},
    location:{count:async()=>{throw new Error("Synthetic coverage outage");}}}});
  const faults:string[]=[];
  const partial=await dashboardSummary(partialDb as unknown as PrismaClient,owner.id,business.id,(section)=>faults.push(section));
  assert.equal(partial.metrics.campaigns,1);
  assert.equal(partial.recentCampaigns[0]?.id,draft.id);
  assert.equal(partial.metrics.totalSpendPaise,null);
  assert.equal(partial.metrics.bmaDeliveredSpendPaise,"0");
  assert.equal(partial.coverage,null);
  assert.deepEqual(partial.unavailable,["coverage","spend"]);
  assert.deepEqual(faults.sort(),["coverage","spend"]);
  const otherSummary=await get("/reports/dashboard?businessId="+other.id,bob);
  assert.equal(otherSummary.status,200);
  assert.equal((await otherSummary.json() as {data:{metrics:{campaigns:number}}}).data.metrics.campaigns,0);
  const qrDestinationUrl="https://instagram.com/example-brand";
  const expandedPlanning={...payload.planning,objective:"lead_generation",industry:"Community radio network",audience:"tourists",qrDestinationUrl};
  const invalidQr=await patch("/campaigns/"+draft.id,{expectedRevision:1,planning:{...expandedPlanning,qrDestinationUrl:"javascript:alert(1)"}},alice);
  assert.equal(invalidQr.status,422);
  const updated=await patch("/campaigns/"+draft.id,{expectedRevision:1,title:"Festival 2026",planning:{...expandedPlanning,qrDestinationUrl:" instagram.com/example-brand "}},alice);
  assert.equal(updated.status,200);
  const updatedDraft=(await updated.json() as {data:{revision:number;planning:unknown}}).data;
  assert.equal(updatedDraft.revision,2);assert.deepEqual(updatedDraft.planning,expandedPlanning);
  const input={businessId:business.id,title:"Pending creative",creativeId:pending.id,
   startDate:date(2),endDate:date(4),weekdays:[0,1,2,3,4,5,6]};
  const pendingResult=await post("/campaigns",input,alice,"pending-"+seed);
  assert.equal(pendingResult.status,201);
  const pendingId=(await pendingResult.json() as {data:{id:string}}).data.id;
  assert.equal((await post("/campaigns/"+pendingId+"/submit",{},alice,"bad-pending-"+seed)).status,422);
  assert.equal((await get("/campaigns/"+pendingId+"/submissions",bob)).status,404);
  const submit=await post("/campaigns/"+draft.id+"/submit",{},alice,"submit-"+seed);
  assert.equal(submit.status,201);
  const submitted=(await submit.json() as {data:{status:string;revision:number;submissionNumber:number}}).data;
  assert.equal(submitted.status,"submitted");assert.equal(submitted.revision,3);
  assert.equal(submitted.submissionNumber,1);
  assert.deepEqual(await (await get(campaignSummary,alice)).json(),
   {data:{businessId:business.id,total:2,statusCounts:{draft:1,submitted:1}}});
  assert.equal((await post("/campaigns/"+draft.id+"/submit",{},alice,"submit-"+seed)).status,201);
  assert.equal((await post("/campaigns/"+draft.id+"/submit",{},alice,"submit-new-"+seed)).status,409);
  assert.equal((await patch("/campaigns/"+draft.id,{expectedRevision:3,title:"locked"},alice)).status,409);
  const submissions=await get("/campaigns/"+draft.id+"/submissions",alice);
  assert.equal(submissions.status,200);
  const firstSnap=(await submissions.json() as {data:Array<{number:number;snapshot:{
   planning:unknown;assetId:string;bookingStatus:string;processedSha256:string}}>} ).data[0]!;
  assert.equal(firstSnap.number,1);
  assert.equal(firstSnap.snapshot.bookingStatus,"NOT_BOOKED");assert.deepEqual(firstSnap.snapshot.planning,expandedPlanning);
  assert.equal(firstSnap.snapshot.processedSha256,digest);
  const decision="/admin/campaigns/"+draft.id+"/decision";
  const requestChanges={decision:"changes_requested",reason:"Please update the campaign name",
   expectedRevision:3};
  assert.equal((await post(decision,requestChanges,alice,"bad-admin-"+seed)).status,403);
  assert.equal((await post(decision,requestChanges,adminNoMfa,"mfa-"+seed)).status,401);
  assert.equal((await send("POST",decision,staff,requestChanges,"csrf-admin-"+seed,false)).status,403);
  const reviewed=await post(decision,requestChanges,staff,"review-"+seed);
  assert.equal(reviewed.status,201);
  assert.equal((await reviewed.json() as {data:{status:string;revision:number}}).data.status,
   "changes_requested");
  assert.equal((await post(decision,requestChanges,staff,"review-"+seed)).status,201);
  assert.equal((await post("/campaigns/"+draft.id+"/submit",{},alice,"unmodified-"+seed)).status,409);
  const revised=await patch("/campaigns/"+draft.id,{
   expectedRevision:4,title:"Festival 2026 revised"},alice);
  assert.equal(revised.status,200);
  assert.equal((await post("/campaigns/"+draft.id+"/submit",{},alice,"resubmit-"+seed)).status,201);
  const afterSubmit=await db.campaign.findUniqueOrThrow({where:{id:draft.id}});
  assert.equal(afterSubmit.submissionNumber,2);
  const approved=await post(decision,{
   decision:"approved",reason:"Artwork and schedule reviewed and approved",
   expectedRevision:afterSubmit.revision},staff,"approve-"+seed);
  assert.equal(approved.status,201);
  const accepted=(await approved.json() as {data:{status:string;paymentStatus:string;
   inventoryStatus:string}}).data;
  assert.equal(accepted.status,"approved");assert.equal(accepted.paymentStatus,"unpaid");
  assert.equal(accepted.inventoryStatus,"NOT_BOOKED");
  assert.equal((await post(decision,{
   decision:"rejected",reason:"Cannot overwrite prior review",
   expectedRevision:afterSubmit.revision},staff,"other-decision-"+seed)).status,409);
  assert.equal((await patch("/campaigns/"+draft.id,{
   expectedRevision:afterSubmit.revision+1,title:"hijacked"},alice)).status,409);
  assert.equal(await db.campaignSubmission.count({where:{campaignId:draft.id}}),2);
  assert.equal(await db.campaignReview.count({where:{campaignId:draft.id}}),2);
  const history=await get("/admin/campaigns/"+draft.id+"/reviews",staff);
  assert.equal(history.status,200);
  assert.equal((await get("/admin/campaigns/"+draft.id+"/reviews",alice)).status,403);
  const review=(await db.campaignReview.findFirstOrThrow({where:{campaignId:draft.id}}));
  await assert.rejects(db.campaignReview.delete({where:{id:review.id}}));
  const snapshot=await db.campaignSubmission.findFirstOrThrow({where:{campaignId:draft.id}});
  await assert.rejects(db.campaignSubmission.update({where:{id:snapshot.id},data:{
   campaignRevision:987}}));
  await assert.rejects(db.campaign.create({data:{
   ownerBusinessId:business.id,createdByUserId:owner.id,
   title:"Direct ORM tenant bypass",creativeId:foreignCreative.id,
   startDate:new Date(date(3)+"T00:00:00Z"),endDate:new Date(date(5)+"T00:00:00Z"),
   weekdays:[0,1,2,3,4,5,6]}}));
  assert.equal(await db.outboxEvent.count({where:{aggregateType:"campaign",
   aggregateId:draft.id}}),4);

  const shortVideo=await creativeFor(business.id,owner.id,true,{durationMs:9999});
  const exactVideo=await creativeFor(business.id,owner.id,true,{durationMs:10000});
  const longVideo=await creativeFor(business.id,owner.id,true,{durationMs:10001});
  const notMeasured=await creativeFor(business.id,owner.id,true,{durationMs:null});
  const slotPlanning={...payload.planning,slotDurationSeconds:10};
  const slotDraft={...payload,planning:slotPlanning,timeWindow:undefined,creativeId:shortVideo.id};
  const hasCode=async(response:Response,code:string,status=422)=>{
   assert.equal(response.status,status);
   assert.equal((await response.json() as {error:{code:string}}).error.code,code);
  };
  await hasCode(await post("/campaigns",{...slotDraft,timeWindow:{start:"08:00",end:"21:00"}},alice,"slot-window-"+seed),"SLOT_WINDOW_INVALID");
  await hasCode(await post("/campaigns",{...slotDraft,creativeId:exactVideo.id},alice,"slot-exact-rejected-"+seed),"SLOT_MEDIA_TOO_LONG");
  await hasCode(await post("/campaigns",{...slotDraft,creativeId:longVideo.id},alice,"slot-long-"+seed),"SLOT_MEDIA_TOO_LONG");
  await hasCode(await post("/campaigns",{...slotDraft,creativeId:notMeasured.id},alice,"slot-unverified-"+seed),"SLOT_MEDIA_DURATION_UNKNOWN");
  const slotted=await post("/campaigns",slotDraft,alice,"slot-short-"+seed);
  assert.equal(slotted.status,201);
  const slottedDraft=(await slotted.json() as {data:{id:string;planning:{slotDurationSeconds:number};timeWindow:{start:string;end:string}}}).data;
  assert.equal(slottedDraft.planning.slotDurationSeconds,10);
  assert.deepEqual(slottedDraft.timeWindow,{start:"09:00",end:"21:00"});
  const slotPath="/campaigns/"+slottedDraft.id;
  await hasCode(await post("/pricing/quotes",{businessId:business.id,campaignId:slottedDraft.id,screenIds:[randomUUID()],
   startDate:slotDraft.startDate,endDate:slotDraft.endDate,weekdays:slotDraft.weekdays},alice,"slot-legacy-quote-"+seed),"SHARED_SLOT_CHECKOUT_UNAVAILABLE",409);
  await hasCode(await patch(slotPath,{expectedRevision:1,creativeId:exactVideo.id,planning:expandedPlanning},alice),"SLOT_MEDIA_TOO_LONG");
  await hasCode(await patch(slotPath,{expectedRevision:1,creativeId:longVideo.id,planning:expandedPlanning},alice),"SLOT_MEDIA_TOO_LONG");
  await hasCode(await patch(slotPath,{expectedRevision:1,timeWindow:{start:"09:00",end:"20:00"}},alice),"SLOT_WINDOW_INVALID");
  const editedSlot=await patch(slotPath,{expectedRevision:1,planning:expandedPlanning},alice);
  assert.equal(editedSlot.status,200);
  assert.equal((await editedSlot.json() as {data:{planning:{slotDurationSeconds:number}}}).data.planning.slotDurationSeconds,10);
  assert.equal((await post(slotPath+"/submit",{},alice,"slot-submit-short-"+seed)).status,201);
  const snapshotSlot=await db.campaignSubmission.findFirstOrThrow({where:{campaignId:slottedDraft.id}});
  assert.equal((snapshotSlot.snapshot as {planning:{slotDurationSeconds:number}}).planning.slotDurationSeconds,10);
  const withoutCreative=await post("/campaigns",{...slotDraft,title:"Save and attach later",creativeId:null},alice,"without-creative-"+seed);
  assert.equal(withoutCreative.status,201,await withoutCreative.clone().text());
  const emptyDraft=(await withoutCreative.json() as {data:{id:string;creativeId:string|null;status:string;revision:number}}).data;
  const emptyPath="/campaigns/"+emptyDraft.id;
  assert.equal(emptyDraft.creativeId,null);
  assert.equal(emptyDraft.status,"draft");
  assert.equal((await get(emptyPath,alice)).status,200);
  const nullListed=(await (await get("/campaigns?q=Save+and+attach+later",alice)).json() as {data:Array<{id:string;creative:unknown}>}).data;
  assert.equal(nullListed.find(x=>x.id===emptyDraft.id)?.creative,null);
  assert.equal((await get(dashboard,alice)).status,200);
  await hasCode(await post(emptyPath+"/submit",{},alice,"empty-submit-"+seed),"CREATIVE_REQUIRED");
  await assert.rejects(db.campaign.update({where:{id:emptyDraft.id},data:{status:"SUBMITTED"}}));
  await hasCode(await patch(emptyPath,{expectedRevision:1,creativeId:foreignCreative.id},alice),"CREATIVE_NOT_OWNED");
  await hasCode(await patch(emptyPath,{expectedRevision:1,creativeId:exactVideo.id},alice),"SLOT_MEDIA_TOO_LONG");
  assert.equal((await patch(emptyPath,{expectedRevision:1,creativeId:shortVideo.id},alice)).status,200);
  assert.equal((await post(emptyPath+"/submit",{},alice,"empty-now-ready-"+seed)).status,201);
  const badImportedDraft=await db.campaign.create({data:{
   ownerBusinessId:business.id,createdByUserId:owner.id,title:"Imported equal-duration slot",
   creativeId:exactVideo.id,startDate:new Date(date(3)+"T00:00:00Z"),endDate:new Date(date(5)+"T00:00:00Z"),
   weekdays:payload.weekdays,startMinute:540,endMinute:1260,planning:slotPlanning,
  }});
  await hasCode(await post("/campaigns/"+badImportedDraft.id+"/submit",{},alice,"slot-submit-long-"+seed),"SLOT_MEDIA_TOO_LONG");
 }finally{
  await new Promise<void>((resolve,reject)=>server.close(e=>e?reject(e):resolve()));
  await db.$disconnect();
 }
});
