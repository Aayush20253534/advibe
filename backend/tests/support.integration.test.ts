import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import {once} from "node:events";
import type {AddressInfo} from "node:net";
import test from "node:test";
import argon2 from "argon2";
import {PrismaClient,type User} from "@prisma/client";
import {createApp} from "../src/app.js";
import {loadConfig} from "../src/config/env.js";
import {createLogger} from "../src/lib/logger.js";
import {hashToken,mac,makeSessionToken} from "../src/modules/auth/security.js";
import {loadAuthSettings} from "../src/modules/auth/settings.js";
import {encryptTotpSecret} from "../src/modules/auth/mfa.js";
import {leaseJobs,processLeasedJob,runNotificationJobs} from "../src/modules/support/jobs.js";

const url=process.env.DATABASE_URL;
if(process.env.NODE_ENV!=="test"||process.env.DB_TEST_ALLOWED!=="true"||!url)
 throw new Error("B20 tests require disposable PostgreSQL");
const target=new URL(url);
if(!["localhost","127.0.0.1","::1"].includes(target.hostname)||
 !/(^|[_-])(test|ci)([_-]|$)/.test(target.pathname.slice(1)))
 throw new Error("B20 refuses remote or shared databases");

test("B20 support RBAC, maintenance, durable notifications, lease/retry/dead letters",async()=>{
 const db=new PrismaClient();
 const config=loadConfig({NODE_ENV:"test",LOG_LEVEL:"silent"});
 const settings=loadAuthSettings({AUTH_SECRET:"ci_only_dev_test_auth_secret_32_characters_long_value",
  MFA_ENCRYPTION_KEY:"3f4e8bb1976542ac8ef51b03d9607a2acb8970645a1ed3c0b7d14982f63a0e57"},config);
 await db.$connect();
 const tag=randomUUID().slice(0,8);
 const hash=await argon2.hash("B20-Long-Support-Password!",{type:argon2.argon2id});
 const users=await Promise.all(["driver","otherDriver","owner","stranger","admin"].map(async kind=>
  db.user.create({data:{email:"b20-"+kind.toLowerCase()+"-"+tag+"@example.invalid",
   displayName:"B20 "+kind,passwordHash:hash,emailVerifiedAt:new Date(),
   status:"ACTIVE",role:kind==="admin"?"ADMIN":kind==="owner"||kind==="stranger"?
   "ADVERTISER":"DRIVER",
      ...(kind==="owner"||kind==="stranger"?{advertiserKycStatus:"APPROVED" as const,advertiserKycApprovedAt:new Date()}:{})}})));
 const [driver,otherDriver,owner,stranger,admin]=users as [User,User,User,User,User];
 await db.adminMfaCredential.create({data:{userId:admin.id,
  secretCipher:encryptTotpSecret(settings,admin.id,"GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ"),
  enabledAt:new Date(Date.now()-60000)}});
 type Identity={cookie:string;csrf:string};
 const identities=await Promise.all(users.map(async u=>{
  const token=makeSessionToken();
  await db.session.create({data:{userId:u.id,tokenHash:hashToken(token),
   expiresAt:new Date(Date.now()+3600000),
   ...(u.role==="ADMIN"?{mfaVerifiedAt:new Date()}:{}),
  }});
  return {cookie:"advibe_dev_session="+token,csrf:mac(settings,"csrf",hashToken(token))};
 }));
 const [driverAuth,otherAuth,ownerAuth,strangerAuth,adminAuth]=identities as [Identity,Identity,Identity,Identity,Identity];
 const business=await db.business.create({data:{
  ownerUserId:owner.id,slug:"b20-company-"+tag,displayName:"B20 Company"}});
 const foreign=await db.business.create({data:{
  ownerUserId:stranger.id,slug:"b20-foreign-"+tag,displayName:"B20 Foreign"}});
 await db.businessMembership.createMany({data:[
  {businessId:business.id,userId:owner.id,role:"OWNER"},
  {businessId:foreign.id,userId:stranger.id,role:"OWNER"}]});
 const vehicle=await db.vehicle.create({data:{
  driverUserId:driver.id,type:"AUTO",model:"B20 test",year:2025,verification:"APPROVED"}});
 const foreignVehicle=await db.vehicle.create({data:{
  driverUserId:otherDriver.id,type:"AUTO",model:"B20 other",year:2025,verification:"APPROVED"}});
 const screen=await db.screen.create({data:{
  vehicleId:vehicle.id,placement:"AUTO_REAR",state:"PAIRED",
  installationReference:"b20-"+tag}});
 const otherScreen=await db.screen.create({data:{
  vehicleId:foreignVehicle.id,placement:"AUTO_REAR",state:"PAIRED",
  installationReference:"b20-other-"+tag}});
 const app=createApp(config,createLogger(config),async()=>db.user.count().then(()=>{}),
  {db,settings,sender:async()=>{}},async()=>false);
 const server=app.listen(0,"127.0.0.1");
 try{
  await once(server,"listening");
  const root="http://127.0.0.1:"+(server.address() as AddressInfo).port+"/api/v1";
  const request=(method:string,path:string,who:Identity,body?:object,key?:string,csrf=true)=>{
   const headers:Record<string,string>={Cookie:who.cookie,Origin:"http://localhost:3000"};
   if(csrf)headers["X-CSRF-Token"]=who.csrf;
   if(body)headers["Content-Type"]="application/json";
   if(key)headers["Idempotency-Key"]=key;
   return fetch(root+path,{method,headers,...(body?{body:JSON.stringify(body)}:{})});
  };
  const post=(path:string,who:Identity,body:object,key?:string)=>
   request("POST",path,who,body,key);
  const get=(path:string,who:Identity)=>request("GET",path,who);
  const patch=(path:string,who:Identity,body:object)=>request("PATCH",path,who,body);
  const open={category:"DEVICE",screenId:screen.id,subject:"Screen stopped working",
   description:"Screen flickers intermittently and needs field inspection"};
  assert.equal((await post("/support/tickets",driverAuth,open)).status,422);
  assert.equal((await request("POST","/support/tickets",driverAuth,open,"b20-csrf-"+tag,false)).status,403);
  assert.equal((await post("/support/tickets",otherAuth,open,"b20-other-"+tag)).status,404);
  assert.equal((await post("/support/tickets",driverAuth,{
   ...open,screenId:otherScreen.id},"b20-screen-"+tag)).status,404);
  assert.equal((await post("/support/tickets",ownerAuth,open,"b20-ad-screen-"+tag)).status,422);
  const created=await post("/support/tickets",driverAuth,open,"b20-driver-"+tag);
  assert.equal(created.status,201,JSON.stringify(await created.json()));
  const stored=await db.supportTicket.findFirstOrThrow({where:{
   createdByUserId:driver.id}});
  assert.equal((await post("/support/tickets",driverAuth,open,"b20-driver-"+tag)).status,201);
  assert.equal((await post("/support/tickets",driverAuth,{...open,subject:"Different title"},
   "b20-driver-"+tag)).status,409);
  assert.equal((await get("/support/tickets/"+stored.id,otherAuth)).status,404);
  assert.equal((await get("/support/tickets/"+stored.id,strangerAuth)).status,404);
  assert.equal((await get("/support/tickets/"+stored.id,adminAuth)).status,200);
  assert.deepEqual((await (await get("/support/tickets",otherAuth)).json() as {
   data:Array<{id:string}>}).data,[]);
  const advert={category:"BILLING",businessId:business.id,
   subject:"Payment query for booking",description:"Please clarify the invoice schedule"};
  assert.equal((await post("/support/tickets",strangerAuth,advert,"b20-otherbus-"+tag)).status,404);
  assert.equal((await post("/support/tickets",ownerAuth,advert,"b20-advert-"+tag)).status,201);
  const advertTicket=await db.supportTicket.findFirstOrThrow({where:{businessId:business.id}});
  assert.equal((await get("/support/tickets/"+advertTicket.id,strangerAuth)).status,404);
  assert.equal((await get("/support/tickets/"+advertTicket.id,ownerAuth)).status,200);
  const studioIssue={...advert,category:"DESIGN_STUDIO",subject:"Studio design export help"};
  const studioResponse=await post("/support/tickets",ownerAuth,studioIssue,"b20-studio-"+tag);
  assert.equal(studioResponse.status,201);
  const studioTicket=(await studioResponse.json() as {data:{id:string;category:string}}).data;
  assert.equal(studioTicket.category,"design_studio");
  assert.equal((await db.supportTicket.findUniqueOrThrow({where:{id:studioTicket.id}})).category,"DESIGN_STUDIO");
  assert.equal((await post("/support/tickets",ownerAuth,{...advert,category:"INVENTED"},"b20-invalid-category-"+tag)).status,422);
  assert.equal((await post("/support/tickets",driverAuth,{category:"DESIGN_STUDIO",subject:advert.subject,
   description:advert.description},"b20-driver-category-"+tag)).status,403);
  assert.equal((await post("/support/tickets/"+stored.id+"/messages",driverAuth,
   {body:"Private operator entry",visibility:"INTERNAL"},"b20-internaldeny-"+tag)).status,403);
  const note=await post("/support/tickets/"+stored.id+"/messages",adminAuth,
   {body:"Maintenance route assigned to field operations",visibility:"INTERNAL"},
   "b20-internal-"+tag);
  assert.equal(note.status,201);
  assert.equal((await post("/support/tickets/"+stored.id+"/messages",otherAuth,
   {body:"Can I see this ticket?"},"b20-hijack-"+tag)).status,404);
  const visible=(await (await get("/support/tickets/"+stored.id,driverAuth)).json() as {
   data:{messages:Array<{visibility:string}>}}).data;
  assert.equal(visible.messages.length,0);
  const administrative=(await (await get("/support/tickets/"+stored.id,adminAuth)).json() as {
   data:{messages:Array<{visibility:string}>}}).data;
  assert.equal(administrative.messages.length,1);
  const publicMessage=await post("/support/tickets/"+stored.id+"/messages",driverAuth,
   {body:"Awaiting technical inspection",visibility:"PUBLIC"},"b20-public-"+tag);
  assert.equal(publicMessage.status,201);
  assert.equal((await post("/support/tickets/"+stored.id+"/messages",driverAuth,
   {body:"Awaiting technical inspection",visibility:"PUBLIC"},"b20-public-"+tag)).status,201);
  const maintenance=await post("/admin/support/tickets/"+stored.id+"/maintenance",adminAuth,
   {},"b20-maint-"+tag);
  assert.equal(maintenance.status,201,JSON.stringify(await maintenance.json()));
  const caseFile=await db.screenMaintenance.findUniqueOrThrow({where:{ticketId:stored.id}});
  assert.equal((await post("/admin/support/tickets/"+stored.id+"/maintenance",adminAuth,
   {},"b20-maint-"+tag)).status,201);
  assert.equal((await post("/admin/support/tickets/"+stored.id+"/maintenance",adminAuth,
   {},"b20-maint2-"+tag)).status,409);
  assert.equal((await patch("/admin/maintenance/"+caseFile.id,driverAuth,{
   expectedState:"OPEN",state:"IN_PROGRESS"})).status,403);
  assert.equal((await patch("/admin/maintenance/"+caseFile.id,adminAuth,{
   expectedState:"OPEN",state:"RESOLVED"})).status,422);
  assert.equal((await patch("/admin/maintenance/"+caseFile.id,adminAuth,{
   expectedState:"OPEN",state:"IN_PROGRESS"})).status,200);
  assert.equal((await patch("/admin/maintenance/"+caseFile.id,adminAuth,{
   expectedState:"OPEN",state:"IN_PROGRESS"})).status,409);
  assert.equal((await patch("/admin/maintenance/"+caseFile.id,adminAuth,{
   expectedState:"IN_PROGRESS",state:"RESOLVED"})).status,422);
  assert.equal((await patch("/admin/maintenance/"+caseFile.id,adminAuth,{
   expectedState:"IN_PROGRESS",state:"RESOLVED",resolutionNote:"Display connector replaced in field"})).status,200);
  assert.equal((await get("/maintenance",otherAuth)).status,200);
  assert.equal((await get("/maintenance",driverAuth)).status,200);
  assert.equal((await patch("/admin/support/tickets/"+stored.id,ownerAuth,{
   expectedVersion:1,status:"IN_PROGRESS"})).status,403);
  assert.equal((await patch("/admin/support/tickets/"+stored.id,adminAuth,{
   expectedVersion:1,status:"IN_PROGRESS"})).status,200);
  assert.equal((await patch("/admin/support/tickets/"+stored.id,adminAuth,{
   expectedVersion:1,status:"RESOLVED"})).status,409);
  assert.equal((await patch("/admin/support/tickets/"+stored.id,adminAuth,{
   expectedVersion:2,status:"RESOLVED"})).status,200);
  assert.equal((await patch("/admin/support/tickets/"+stored.id,adminAuth,{
   expectedVersion:3,status:"CLOSED"})).status,200);
  assert.equal((await post("/support/tickets/"+stored.id+"/messages",driverAuth,
   {body:"Should be rejected"},"b20-closed-"+tag)).status,409);
  const firstJob=await db.durableJob.findFirstOrThrow({where:{
   ticketId:stored.id,recipientUserId:driver.id,state:"PENDING"}});
  // Other suites leave durable jobs and immutable audit history in the same disposable DB.
  // Do not assume this test's recipient appears in the first FIFO batch.
  const fixtureIds=new Set((await db.durableJob.findMany({where:{ticketId:stored.id,state:"PENDING",attempts:0},select:{id:true}})).map(x=>x.id));
  const claimed:Awaited<ReturnType<typeof leaseJobs>>=[];
  for(let batch=0;batch<100;batch++){
   const next=await leaseJobs(db,50);claimed.push(...next);
   if([...fixtureIds].every(id=>claimed.some(x=>x.id===id))||!next.length)break;
  }
  const lease=claimed.filter(x=>fixtureIds.has(x.id));
  assert.ok(lease.length>0);
  const specific=lease.find(x=>x.id===firstJob.id)!;
  assert.ok(specific);
  const [one,two]=await Promise.all([processLeasedJob(db,specific),processLeasedJob(db,specific)]);
  assert.deepEqual([one,two].sort(),["completed","stale"]);
  const before=await db.userNotification.count({where:{dedupeKey:firstJob.dedupeKey}});
  assert.equal(before,1);
  // Reclaim expired job lease, but old worker token may no longer deliver.
  const victim=lease.find(x=>x.id!==specific.id)!;
  assert.ok(victim);
  await db.durableJob.update({where:{id:victim.id},
   data:{state:"LEASED",leaseUntil:new Date(Date.now()-1000)}});
  const reclaims=await leaseJobs(db,50);
  const replacement=reclaims.find(x=>x.id===victim.id)!;
  assert.ok(replacement);
  assert.equal(await processLeasedJob(db,victim),"stale");
  assert.equal(await processLeasedJob(db,replacement),"completed");
  // Controlled failure -> backoff -> dead letter, no duplicate receipt.
  const failing=lease.find(x=>x.id!==specific.id&&x.id!==victim.id)!;
  assert.ok(failing);
  assert.equal(await processLeasedJob(db,failing,async()=>{throw Error("synthetic failure")}),"failed");
  for(let k=1;k<5;k++){
   await db.durableJob.update({where:{id:failing.id},data:{availableAt:new Date(Date.now()-1000)}});
   const claims=await leaseJobs(db,50);
   const attempt=claims.find(x=>x.id===failing.id);
   assert.ok(attempt);
   assert.equal(await processLeasedJob(db,attempt!,async()=>{throw Error("synthetic failure")}),"failed");
  }
  assert.equal((await db.durableJob.findUniqueOrThrow({where:{id:failing.id}})).state,"DEAD");
  assert.equal((await post("/admin/jobs/"+failing.id+"/retry",driverAuth,{})).status,403);
  assert.equal((await post("/admin/jobs/"+failing.id+"/retry",adminAuth,{})).status,200);
  assert.equal((await db.durableJob.findUniqueOrThrow({where:{id:failing.id}})).attempts,0);
  const remaining=await runNotificationJobs(db,50);
  assert.ok(remaining.leased>=1);
  assert.equal(remaining.failed,0);
  assert.equal(await db.userNotification.count({where:{dedupeKey:firstJob.dedupeKey}}),1);
  const notices=await get("/notifications",driverAuth);
  assert.equal(notices.status,200);
  const inbox=(await notices.json() as {data:Array<{id:string;readAt:string|null}>,
   meta:{unreadCount:number}});assert.ok(inbox.data.length>0);
  const item=inbox.data[0]!;
  assert.equal((await post("/notifications/"+item.id+"/read",otherAuth,{})).status,404);
  assert.equal((await post("/notifications/"+item.id+"/read",driverAuth,{})).status,200);
  assert.equal((await post("/notifications/"+item.id+"/read",driverAuth,{})).status,200);
  assert.equal((await get("/admin/jobs",driverAuth)).status,403);
  assert.equal((await get("/admin/jobs",adminAuth)).status,200);
 }finally{
  await new Promise<void>((resolve,reject)=>server.close(e=>e?reject(e):resolve()));
  await db.$disconnect();
 }
});

test("Private support screenshots enforce the 20 MB limit, actual image content and ticket scope",async()=>{
 const db=new PrismaClient();
 const config=loadConfig({NODE_ENV:"test",LOG_LEVEL:"silent",CLOUD_STORAGE_ENABLED:"true"});
 const settings=loadAuthSettings({AUTH_SECRET:"ci_only_dev_test_auth_secret_32_characters_long_value",
  MFA_ENCRYPTION_KEY:"3f4e8bb1976542ac8ef51b03d9607a2acb8970645a1ed3c0b7d14982f63a0e57"},config);
 const seed=randomUUID().slice(0,12);
 const passwordHash=await argon2.hash("B20-Long-Support-Password!",{type:argon2.argon2id});
 const createIdentity=async(label:string,role:"ADVERTISER"|"ADMIN"|"DRIVER")=>{
  const user=await db.user.create({data:{email:`b20-shot-${label}-${seed}@example.invalid`,displayName:label,
   role,status:"ACTIVE",emailVerifiedAt:new Date(),passwordHash,
   ...(role==="ADVERTISER"?{advertiserKycStatus:"APPROVED" as const,advertiserKycApprovedAt:new Date()}:{})}});
  if(role==="ADMIN")await db.adminMfaCredential.create({data:{userId:user.id,
   secretCipher:encryptTotpSecret(settings,user.id,"GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ"),enabledAt:new Date(Date.now()-60000)}});
  const token=makeSessionToken(),digest=hashToken(token);
  await db.session.create({data:{userId:user.id,tokenHash:digest,expiresAt:new Date(Date.now()+3600000),mfaVerifiedAt:role==="ADMIN"?new Date():null}});
  return {...user,cookie:"advibe_dev_session="+token,csrf:mac(settings,"csrf",digest)};
 };
 const [owner,other,staff,driver]=await Promise.all([
  createIdentity("owner","ADVERTISER"),createIdentity("other","ADVERTISER"),createIdentity("staff","ADMIN"),createIdentity("driver","DRIVER"),
 ]);
 const business=await db.business.create({data:{ownerUserId:owner.id,slug:"b20-shot-"+seed,displayName:"Support image test"}});
 const foreign=await db.business.create({data:{ownerUserId:other.id,slug:"b20-shot-other-"+seed,displayName:"Foreign screenshot tenant"}});
 await db.businessMembership.createMany({data:[{businessId:business.id,userId:owner.id,role:"OWNER"},
  {businessId:foreign.id,userId:other.id,role:"OWNER"}]});
 const sharp=(await import("sharp")).default;
 const image=await sharp({create:{width:16,height:16,channels:3,background:"#4a6eef"}}).png().toBuffer();
 const objects=new Map<string,{bytes:Buffer;contentType:string;versionId:string}>();
 const safeAttachmentCalls:string[]=[];
 const storage:import("../src/modules/creatives/storage.js").PrivateCreativeStorage={
  async signedPut(key){return {url:"https://support-fixture.invalid/upload/"+encodeURIComponent(key),headers:{}};},
  async signedGet(key,version,attachment){
   assert.equal(attachment,true);assert.equal(objects.get(key)?.versionId,version);safeAttachmentCalls.push(key);
   return "https://support-fixture.invalid/private/file?token=synthetic";
  },
  async head(key){const object=objects.get(key);if(!object)throw Error("No fixture");return {sizeBytes:object.bytes.length,contentType:object.contentType,versionId:object.versionId};},
  async readVersion(key,version,max){const object=objects.get(key);assert.equal(object?.versionId,version);assert.equal(max,20*1024*1024);return object!.bytes;},
  async writeProcessed(){throw Error("Not used");},
 };
 const app=createApp(config,createLogger(config),async()=>{}, {db,settings,sender:async()=>{}},async()=>false,undefined,{storage});
 const server=app.listen(0,"127.0.0.1");
 try{
  await once(server,"listening");
  const base="http://127.0.0.1:"+(server.address() as AddressInfo).port+"/api/v1";
  const request=(path:string,identity:typeof owner,body?:object,key?:string,csrf=true)=>fetch(base+path,
   {method:body?"POST":"GET",headers:{Cookie:identity.cookie,Origin:"http://localhost:3000",
     ...(csrf?{"X-CSRF-Token":identity.csrf}:{}),...(key?{"Idempotency-Key":key}:{}),...(body?{"Content-Type":"application/json"}:{})},
    ...(body?{body:JSON.stringify(body)}:{})});
  const upload="/support/screenshot-uploads";
  const intent={businessId:business.id,contentType:"image/png",sizeBytes:image.length};
  const ticket={businessId:business.id,category:"GENERAL",subject:"Advertising screen issue",description:"The screen details do not match the current selection."};
  assert.equal((await request(upload,owner,{...intent,sizeBytes:20*1024*1024+1})).status,422);
  assert.equal((await request(upload,owner,{...intent,contentType:"image/svg+xml"})).status,422);
  assert.equal((await request(upload,owner,intent,undefined,false)).status,403);
  assert.equal((await request(upload,other,intent)).status,404);
  assert.equal((await request(upload,driver,intent)).status,403);
  const prepared=await request(upload,owner,intent);
  assert.equal(prepared.status,201);
  const screenshotId=(await prepared.json() as {data:{id:string}}).data.id;
  const row=await db.supportScreenshot.findUniqueOrThrow({where:{id:screenshotId}});
  assert.ok(row.storageKey.includes("support-screenshots/"));
  const complete=upload+"/"+screenshotId+"/complete";
  assert.equal((await request(complete,other,{})).status,404);
  assert.equal((await request("/support/tickets",owner,{...ticket,screenshotId},"unverified-"+seed)).status,422);
  assert.equal(await db.supportTicket.count({where:{businessId:business.id}}),0);
  objects.set(row.storageKey,{bytes:Buffer.alloc(image.length,65),contentType:"image/png",versionId:"synthetic-v1"});
  assert.equal((await request(complete,owner,{})).status,422);
  objects.set(row.storageKey,{bytes:Buffer.concat([image,Buffer.from([0])]),contentType:"image/png",versionId:"synthetic-v2"});
  assert.equal((await request(complete,owner,{})).status,422);
  objects.set(row.storageKey,{bytes:image,contentType:"image/png",versionId:"synthetic-v3"});
  assert.equal((await request(complete,owner,{})).status,200);
  assert.equal((await request(complete,owner,{})).status,200);
  assert.equal((await request("/support/tickets",other,{...ticket,businessId:foreign.id,screenshotId},"foreign-upload-"+seed)).status,422);
  const created=await request("/support/tickets",owner,{...ticket,screenshotId},"screenshot-ticket-"+seed);
  assert.equal(created.status,201);
  const saved=(await created.json() as {data:{id:string;screenshot:object}}).data;
  assert.deepEqual(saved.screenshot,{contentType:"image/png",sizeBytes:image.length});
  assert.equal((await request("/support/tickets",owner,{...ticket,screenshotId},"screenshot-ticket-"+seed)).status,201);
  assert.equal((await request("/support/tickets",owner,{...ticket,screenshotId},"duplicate-screenshot-"+seed)).status,422);
  const uri="/support/tickets/"+saved.id+"/screenshot";
  assert.equal((await request(uri,other)).status,404);
  assert.equal((await request(uri,staff)).status,200);
  const opened=await request(uri,owner);
  assert.equal(opened.status,200);
  assert.match(opened.headers.get("cache-control")??"",/private.*no-store/);
  assert.equal(safeAttachmentCalls.length,2);
  assert.deepEqual((await opened.json() as {data:{expiresInSeconds:number}}).data.expiresInSeconds,60);
  assert.equal(await db.auditEvent.count({where:{resourceId:saved.id,action:"support.screenshot_accessed"}}),2);
  await db.businessMembership.update({where:{businessId_userId:{businessId:business.id,userId:owner.id}},data:{revokedAt:new Date()}});
  assert.equal((await request(uri,owner)).status,404);
 }finally{
  await new Promise<void>((resolve,reject)=>server.close(e=>e?reject(e):resolve()));
  await db.$disconnect();
 }
});
