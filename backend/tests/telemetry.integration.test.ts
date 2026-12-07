import assert from "node:assert/strict";
import { createHash,generateKeyPairSync,randomUUID,randomBytes,sign,verify } from "node:crypto";
import { once } from "node:events";
import type { AddressInfo } from "node:net";
import test from "node:test";
import argon2 from "argon2";
import { PrismaClient,type User } from "@prisma/client";
import { createApp } from "../src/app.js";
import { loadConfig } from "../src/config/env.js";
import { createLogger } from "../src/lib/logger.js";
import { hashToken,makeSessionToken,mac } from "../src/modules/auth/security.js";
import { encryptTotpSecret } from "../src/modules/auth/mfa.js";
import { loadAuthSettings } from "../src/modules/auth/settings.js";
import { atUtc,dateString } from "../src/modules/pricing/schemas.js";
import { deviceMessage } from "../src/modules/devices/crypto.js";
const uri=process.env.DATABASE_URL;
if(process.env.NODE_ENV!=="test"||process.env.DB_TEST_ALLOWED!=="true"||!uri)
 throw new Error("B16 tests require disposable local PostgreSQL");
const database=new URL(uri);
if(!["localhost","127.0.0.1","::1"].includes(database.hostname)||
 !/(^|[_-])(test|ci)([_-]|$)/.test(database.pathname.slice(1)))
 throw new Error("B16 refuses shared database");

test("B17 opt-in GPS trips, playback corroboration and B16 regressions",async()=>{
 const db=new PrismaClient();
 const config=loadConfig({NODE_ENV:"test",LOG_LEVEL:"silent",CLOUD_STORAGE_ENABLED:"true"});
 const settings=loadAuthSettings({AUTH_SECRET:"ci_only_dev_test_auth_secret_32_characters_long_value",
  MFA_ENCRYPTION_KEY:"3f4e8bb1976542ac8ef51b03d9607a2acb8970645a1ed3c0b7d14982f63a0e57"},config);
 await db.$connect();
 const seed=randomUUID().slice(0,8);
 const hash=await argon2.hash("B14-Cashfree-Password-2026!",{type:argon2.argon2id});
 const users=await Promise.all(["owner","outsider","admin","driver"].map(async kind=>
  db.user.create({data:{email:"b16-"+kind+"-"+seed+"@example.invalid",
   displayName:"B16 "+kind,passwordHash:hash,status:"ACTIVE",emailVerifiedAt:new Date(),
   role:kind==="admin"?"ADMIN":kind==="driver"?"DRIVER":"ADVERTISER",
   // Synthetic operational advertisers have already passed the KYC gate.
   ...(kind!=="admin"&&kind!=="driver"?{advertiserKycStatus:"APPROVED" as const,advertiserKycApprovedAt:new Date()}:{})}})));
 const [owner,outsider,admin,driver]=users as [User,User,User,User];
 await db.adminMfaCredential.create({data:{userId:admin.id,
  secretCipher:encryptTotpSecret(settings,admin.id,"GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ"),
  enabledAt:new Date(Date.now()-60000)}});
 type Auth={cookie:string;csrf:string};
 const credentials=await Promise.all(users.map(async u=>{
  const token=makeSessionToken();
  await db.session.create({data:{userId:u.id,tokenHash:hashToken(token),
   expiresAt:new Date(Date.now()+600000),
   ...(u.role==="ADMIN"?{mfaVerifiedAt:new Date()}:{}),
  }});
  return {cookie:"advibe_dev_session="+token,csrf:mac(settings,"csrf",hashToken(token))};
 }));
 const [alice,,staff]=credentials as [Auth,Auth,Auth,Auth];
 const business=await db.business.create({data:{
  ownerUserId:owner.id,slug:"b16-"+seed,displayName:"B16 Agency"}});
 const otherBusiness=await db.business.create({data:{
  ownerUserId:outsider.id,slug:"b16-other-"+seed,displayName:"B16 Other Agency"}});
 await db.businessMembership.createMany({data:[
  {businessId:business.id,userId:owner.id,role:"OWNER"},
  {businessId:otherBusiness.id,userId:outsider.id,role:"OWNER"}]});
 const city=await db.city.create({data:{slug:"b16-city-"+seed,name:"B16 City",
  countryCode:"IN",timeZone:"Asia/Kolkata",state:"PUBLISHED"}});
 const zone=await db.zone.create({data:{cityId:city.id,slug:"b16-zone",name:"B16 Zone",
  centerLat:25.45,centerLng:81.84,radiusMeters:1000,state:"PUBLISHED"}});
 const location=await db.location.create({data:{zoneId:zone.id,slug:"b16-location",
  name:"B16 Site",latitude:25.45,longitude:81.84,state:"PUBLISHED"}});
 const vehicle=await db.vehicle.create({data:{driverUserId:driver.id,type:"AUTO",
  model:"B16 CI Verified",year:2025,verification:"APPROVED"}});
 await db.driverApplication.create({data:{driverUserId:driver.id,
  vehicleId:vehicle.id,vehicleCategory:"AUTO",state:"APPROVED",completedStep:5,
  city:"Prayagraj",experience:"ONE_TO_THREE",screenChoice:"rear",
  agreementTemplateVersion:"b16-ci-only",confirmedReadiness:true,submittedAt:new Date()}});
 const key=generateKeyPairSync("ed25519");
 const spki=key.publicKey.export({type:"spki",format:"der"}).toString("base64url");
 const screens=await Promise.all([0,1].map(async i=>db.screen.create({data:{
  vehicleId:vehicle.id,locationId:location.id,state:"PAIRED",placement:"AUTO_REAR",
  installationReference:"b16-fixture-"+i,
  credential:{create:{publicKeySpki:spki,
   fingerprint:createHash("sha256").update(Buffer.from(spki,"base64url")).digest("hex")}},
 }})));
 const date=(days:number)=>dateString(new Date(Date.now()+19800000+days*86400000));
 const firstDate=date(0),lastDate=date(0),weekdays=[0,1,2,3,4,5,6];
 const testAmount=18700n;
 async function readyHold(screenId:string){
  const digest="a".repeat(64),time=new Date(Date.now()-120000);
  const asset=await db.mediaAsset.create({data:{businessId:business.id,
   uploaderUserId:owner.id,mimeType:"image/png",expectedBytes:100,
   expectedSha256:digest,sourceKey:"creative-source/"+business.id+"/"+randomUUID(),
   sourceVersionId:"b16-source-v1",state:"READY",
   uploadExpiresAt:new Date(Date.now()+100000),uploadedAt:new Date(),
   scannedAt:new Date(),processedAt:new Date(),sourceSha256:digest,
   processedKey:"creative-processed/"+business.id+"/"+randomUUID(),
   processedVersionId:"b16-process-v1",processedSha256:digest,
   processedMimeType:"image/png",width:800,height:400}});
  const creative=await db.creative.create({data:{ownerBusinessId:business.id,
   title:"B16 approved media",placement:"AUTO_REAR",mediaAssetId:asset.id,
   approval:"APPROVED",reviewedByUserId:admin.id,reviewedAt:time,
   reviewReason:"B16 test artwork approved"}});
  const campaign=await db.campaign.create({data:{ownerBusinessId:business.id,
   createdByUserId:owner.id,title:"B16 approved campaign",creativeId:creative.id,
   startDate:atUtc(firstDate),endDate:atUtc(lastDate),weekdays,status:"APPROVED",
   revision:4,submissionNumber:1,submittedAt:time,reviewedAt:time,
   reviewedByUserId:admin.id,reviewReason:"B16 CI campaign approval"}});
  const submission=await db.campaignSubmission.create({data:{campaignId:campaign.id,
   number:1,campaignRevision:2,snapshot:{campaignId:campaign.id,bookingStatus:"NOT_BOOKED"}}});
  await db.campaignReview.create({data:{campaignId:campaign.id,submissionNumber:1,
   adminUserId:admin.id,decision:"APPROVED",reason:"B16 approved campaign fixture",
   snapshotHash:createHash("sha256").update(JSON.stringify(submission.snapshot)).digest("hex")}});
  const quote=await db.priceQuote.create({data:{businessId:business.id,
   requestedByUserId:owner.id,campaignId:campaign.id,startDate:atUtc(firstDate),
   endDate:atUtc(lastDate),selectedWeekdays:weekdays,screenIds:[screenId],
   subtotalPaise:testAmount,discountPaise:0n,taxablePaise:testAmount,taxPaise:0n,
   totalPaise:testAmount,taxPolicyVersion:"b16-ci-only",
   pricingSnapshot:{test:true},expiresAt:new Date(Date.now()+600000)}});
  const hold=await db.reservationHold.create({data:{
   businessId:business.id,campaignId:campaign.id,quoteId:quote.id,
   createdByUserId:owner.id,expiresAt:new Date(Date.now()+300000)}});
  await db.reservationHoldItem.create({data:{holdId:hold.id,screenId,
   serviceDate:atUtc(firstDate)}});
  await db.inventorySlot.create({data:{holdId:hold.id,screenId,
   serviceDate:atUtc(firstDate)}});
  return {hold,campaign,quote};
 }
 const first=await readyHold(screens[0]!.id);

 const oldGps=process.env.GPS_CONSENT_POLICY_VERSION;
 process.env.GPS_CONSENT_POLICY_VERSION="b17-ci-v1";
 const manifestKey=generateKeyPairSync("ed25519");
 const oldKey=process.env.DEVICE_MANIFEST_SIGNING_KEY_PKCS8_B64;
 process.env.DEVICE_MANIFEST_SIGNING_KEY_PKCS8_B64=
  manifestKey.privateKey.export({type:"pkcs8",format:"der"}).toString("base64url");
 let signedGets=0;
 const app=createApp(config,createLogger(config),async()=>{await db.user.count();},
  {db,settings,sender:async()=>{}},async()=>false,undefined,undefined,undefined,{
   media:{async signedGet(k,v){
    assert.ok(k.startsWith("creative-processed/"));assert.equal(v,"b16-process-v1");
    signedGets++;return "https://private-media.example.invalid/"+encodeURIComponent(v)+"?signed=ci";
   }}
  });
 const server=app.listen(0,"127.0.0.1");
 try{
  await once(server,"listening");
  const root="http://127.0.0.1:"+(server.address() as AddressInfo).port+"/api/v1";
  const adminPost=(path:string,body:object,key?:string)=>fetch(root+path,{
   method:"POST",headers:{Origin:"http://localhost:3000",Cookie:staff.cookie,
    "X-CSRF-Token":staff.csrf,"Content-Type":"application/json",
    ...(key?{"Idempotency-Key":key}:{})},body:JSON.stringify(body)});
  const deviceSend=(method:string,path:string,body?:object,overrides:{
   nonce?:string;key?:typeof key.privateKey;cookie?:string;id?:string}={})=>{
   const stamp=String(Date.now()),nonce=overrides.nonce??randomBytes(24).toString("base64url");
   const signature=sign(null,deviceMessage(method,"/api/v1"+path,stamp,nonce,body??{}),
    overrides.key??key.privateKey).toString("base64url");
   return fetch(root+path,{method,headers:{
    "X-Device-ID":overrides.id??credential.id,"X-Device-Timestamp":stamp,
    "X-Device-Nonce":nonce,"X-Device-Signature":signature,
    ...(overrides.cookie?{Cookie:overrides.cookie}:{}),
    ...(body?{"Content-Type":"application/json"}:{})},
    ...(body?{body:JSON.stringify(body)}:{})});
  };
  const credential=await db.deviceCredential.findUniqueOrThrow({
   where:{screenId:screens[0]!.id}});
  type Manifest={screenId:string;version:number;expiresAt:string;signature:string;
   entries:Array<{campaignId:string;creativeId:string;mediaUrl:string;sha256:string;
    mimeType:string;startAt:string;endAt:string}>};
  const readManifest=async()=>{
   const response=await deviceSend("GET","/devices/manifest");
   assert.equal(response.status,200);
   return (await response.json() as {data:Manifest}).data;
  };
  const checkSignature=(m:Manifest)=>{
   const unsigned={screenId:m.screenId,version:m.version,expiresAt:m.expiresAt,entries:m.entries};
   assert.equal(verify(null,Buffer.from(JSON.stringify(unsigned)),manifestKey.publicKey,
    Buffer.from(m.signature,"base64url")),true);
  };
  assert.equal((await deviceSend("GET","/devices/manifest",undefined,
   {cookie:staff.cookie})).status,401);
  assert.equal((await deviceSend("GET","/devices/manifest",undefined,
   {key:generateKeyPairSync("ed25519").privateKey})).status,401);
  assert.equal((await deviceSend("GET","/devices/manifest")).status,503);
  assert.equal((await adminPost("/admin/devices/"+screens[0]!.id+"/manifests/empty",{})).status,201);
  const stop=await readManifest();
  assert.deepEqual(stop.entries,[]);checkSignature(stop);
  assert.equal(signedGets,0);
  const order=await db.paymentOrder.create({data:{
   businessId:business.id,campaignId:first.campaign.id,quoteId:first.quote.id,
   reservationHoldId:first.hold.id,createdByUserId:owner.id,
   providerOrderId:"adv_b16_"+randomUUID().replaceAll("-",""),
   currency:"INR",amountPaise:testAmount,state:"PAID",paidAt:new Date()}});
  await db.paymentAttempt.create({data:{paymentOrderId:order.id,
   providerPaymentId:"pay_b16_"+randomUUID().replaceAll("-",""),
   amountPaise:testAmount,currency:"INR",status:"SUCCESS"}});
  await db.reservationHold.update({where:{id:first.hold.id},
   data:{state:"CONFIRMED",confirmedAt:new Date()}});
  const activate="/admin/reservations/holds/"+first.hold.id+"/delivery/activate";
  const response=await adminPost(activate,{},"b16-activate-"+seed);
  assert.equal(response.status,201,JSON.stringify(await response.json()));
  const playing=await readManifest();
  checkSignature(playing);
  assert.equal(playing.screenId,screens[0]!.id);
  assert.equal(playing.entries.length,1);
  assert.equal(playing.entries[0]?.campaignId,first.campaign.id);
  assert.equal(playing.entries[0]?.sha256,"a".repeat(64));
  assert.ok(playing.entries[0]?.mediaUrl.startsWith("https://private-media.example.invalid/"));
  assert.ok(new Date(playing.expiresAt).getTime()-Date.now()<=45_000);
  assert.ok(playing.version>stop.version);
  assert.equal(signedGets,1);
  const beat={screenId:screens[0]!.id,deviceEventId:"b16-beat-"+seed,
   observedAt:new Date().toISOString(),firmwareVersion:"fw_1.0",
   manifestVersion:playing.version,playbackState:"PLAYING"};
  const beatResponse=await deviceSend("POST","/devices/heartbeat",beat);
  assert.equal(beatResponse.status,201,JSON.stringify(await beatResponse.json()));
  assert.equal((await deviceSend("POST","/devices/heartbeat",beat)).status,409);
  const record=await db.deviceHeartbeat.findFirstOrThrow({where:{
   credentialId:credential.id,deviceEventId:beat.deviceEventId}});
  assert.equal(record.manifestVersion,playing.version);
  assert.equal(record.playbackState,"PLAYING");
  await assert.rejects(db.deviceHeartbeat.delete({where:{id:record.id}}));
  const status=await fetch(root+"/admin/devices/"+screens[0]!.id+"/player-status",{
   headers:{Cookie:staff.cookie}});
  assert.equal(status.status,200);
  const diag=(await status.json() as {data:{reportedPlaybackState:string;verifiedImpressions:number}}).data;
  assert.equal(diag.reportedPlaybackState,"playing");
  assert.equal(diag.verifiedImpressions,0);
  assert.equal((await fetch(root+"/admin/devices/"+screens[0]!.id+"/player-status",{
   headers:{Cookie:alice.cookie}})).status,403);

  // B17: driver is the only party that can grant/revoke purpose-bound location tracking.
  const driverSession=credentials[3]!;
  const outsiderSession=credentials[1]!;
  const driverPost=(path:string,body:object,who=driverSession,csrf=true)=>
   fetch(root+path,{method:"POST",headers:{Origin:"http://localhost:3000",
    Cookie:who.cookie,...(csrf?{"X-CSRF-Token":who.csrf}:{}),
    "Content-Type":"application/json"},body:JSON.stringify(body)});
  const consentPath="/drivers/vehicles/"+vehicle.id+"/gps-consent";
  const startPath="/drivers/screens/"+screens[0]!.id+"/trips/start";
  assert.equal((await driverPost(startPath,{})).status,409,"No implicit location tracking");
  assert.equal((await driverPost(consentPath,{acknowledged:true,purposeVersion:"b17-ci-v1"},
   outsiderSession)).status,403);
  assert.equal((await driverPost(consentPath,{acknowledged:true,purposeVersion:"b17-ci-v1"},
   driverSession,false)).status,403);
  assert.equal((await driverPost(consentPath,{acknowledged:true,purposeVersion:"wrong-v1"})).status,422);
  const grantResponse=await driverPost(consentPath,{
   acknowledged:true,purposeVersion:"b17-ci-v1"});
  assert.equal(grantResponse.status,201);
  const grant=(await grantResponse.json() as {data:{id:string;purposeVersion:string}}).data;
  assert.equal(grant.purposeVersion,"b17-ci-v1");
  const tripResponse=await driverPost(startPath,{});
  assert.equal(tripResponse.status,201);
  const trip=(await tripResponse.json() as {data:{id:string;consentGrantId:string}}).data;
  assert.equal(trip.consentGrantId,grant.id);
  assert.equal((await driverPost(startPath,{})).status,409);
  const gps={
   screenId:screens[0]!.id,consentGrantId:grant.id,events:[{
    eventId:"b17-fix-"+seed,observedAt:new Date().toISOString(),
    lat:25.45123,lng:81.84123,accuracyMeters:8,
   }]};
  const gpsResponse=await deviceSend("POST","/devices/trip-events",gps);
  assert.equal(gpsResponse.status,201,JSON.stringify(await gpsResponse.json()));
  assert.equal((await deviceSend("POST","/devices/trip-events",gps)).status,409);
  const badGps={...gps,events:[{...gps.events[0]!,
   eventId:"b17-bad-"+seed,accuracyMeters:95,observedAt:new Date().toISOString()}]};
  assert.equal((await deviceSend("POST","/devices/trip-events",badGps)).status,422);
  const spoofGps={...gps,screenId:screens[1]!.id,events:[{...gps.events[0]!,
   eventId:"b17-other-"+seed,observedAt:new Date().toISOString()}]};
  assert.equal((await deviceSend("POST","/devices/trip-events",spoofGps)).status,403);
  const event={screenId:screens[0]!.id,manifestVersion:playing.version,
   events:[{deviceEventId:"b17-play-"+seed,creativeId:playing.entries[0]!.creativeId,
    playedAt:new Date().toISOString(),durationMs:1000}]};
  const playResponse=await deviceSend("POST","/devices/playback-events",event);
  assert.equal(playResponse.status,201,JSON.stringify(await playResponse.json()));
  assert.equal((await deviceSend("POST","/devices/playback-events",event)).status,409);
  const tamper={...event,events:[{...event.events[0]!,
   deviceEventId:"b17-tamper-"+seed,creativeId:randomUUID()}]};
  assert.equal((await deviceSend("POST","/devices/playback-events",tamper)).status,409);
  const reportUrl="/campaigns/"+first.campaign.id+"/exposures";
  const getReport=(who:typeof staff)=>fetch(root+reportUrl,{headers:{Cookie:who.cookie}});
  assert.equal((await getReport(outsiderSession)).status,404);
  const report=await getReport(alice);
  assert.equal(report.status,200);
  const aggregate=(await report.json() as {data:{
   qualifiedPlaybackCount:number;verifiedHumanImpressions:number;
   classification:string}}).data;
  assert.equal(aggregate.qualifiedPlaybackCount,1);
  assert.equal(aggregate.verifiedHumanImpressions,0);
  assert.equal(aggregate.classification,"qualified_device_report_only");
  const analyticsPath="/campaigns/"+first.campaign.id+"/analytics";
  const reportRequest=(path:string,who=alice)=>fetch(root+path,{headers:{Cookie:who.cookie}});
  const mapPath="/campaigns/"+first.campaign.id+"/delivery-map";
  assert.equal((await reportRequest(mapPath,outsiderSession)).status,404);
  const deliveryMap=await reportRequest(mapPath);
  assert.equal(deliveryMap.status,200);
  assert.match(deliveryMap.headers.get("cache-control")??"",/private, no-store/);
  const mapBody=await deliveryMap.json() as {data:unknown};
  const playback=await db.playbackProof.findFirstOrThrow({where:{campaignId:first.campaign.id}});
  assert.deepEqual(mapBody.data,{
   campaignId:first.campaign.id,freshness:"recent",lookbackDays:7,
   areas:[{area:"B16 Zone",city:"B16 City",center:{lat:25.45,lng:81.84},
    lastPlayedBucket:new Date(Math.floor(playback.playedAt.getTime()/900000)*900000).toISOString()}],
  });
  await db.zone.update({where:{id:zone.id},data:{state:"ARCHIVED"}});
  try {
   const archived=await reportRequest(mapPath);
   assert.equal(archived.status,200);
   assert.deepEqual((await archived.json() as {data:unknown}).data,{
    campaignId:first.campaign.id,freshness:"empty",lookbackDays:7,areas:[],
   });
  } finally {
   await db.zone.update({where:{id:zone.id},data:{state:"PUBLISHED"}});
  }
  assert.equal((await reportRequest(analyticsPath,outsiderSession)).status,404);
  assert.equal((await reportRequest(analyticsPath+"/export",outsiderSession)).status,404);
  assert.equal((await reportRequest(analyticsPath+"?from=2026-02-31")).status,422);
  const analytics=await reportRequest(analyticsPath);
  assert.equal(analytics.status,200);
  assert.match(analytics.headers.get("cache-control")??"",/no-store/);
  const safeBody=await analytics.text();
  for(const privateValue of [screens[0]!.id,trip.id,event.events[0]!.deviceEventId,"latitude","longitude","credentialId","zoneId"])
   assert.equal(safeBody.includes(privateValue),false);
  const {data:insights}=JSON.parse(safeBody) as {data:{
   qualifiedPlaybackCount:number;estimatedHumanViews:number|null;
   period:{from:string;to:string};days:Array<{qualifiedPlaybackCount:number}>;
   monitoring:{scheduledScreens:number;recentCheckInScreens:number;staleCheckInScreens:number;noCheckInScreens:number};
  }};
  assert.equal(insights.qualifiedPlaybackCount,1);
  assert.equal(insights.estimatedHumanViews,null);
  assert.equal(insights.days.length,14);
  assert.equal(insights.days.reduce((sum,d)=>sum+d.qualifiedPlaybackCount,0),1);
  assert.equal(insights.monitoring.scheduledScreens,1);
  assert.equal(insights.monitoring.recentCheckInScreens,1);
  const csv=await reportRequest(analyticsPath+"/export?from="+insights.period.from+"&to="+insights.period.to);
  assert.equal(csv.status,200);
  assert.match(csv.headers.get("content-type")??"",/text\/csv/);
  const csvBody=await csv.text();
  assert.match(csvBody,/^service_date_ist,qualified_device_playbacks\r?\n/);
  assert.equal(csvBody.trim().split(/\r?\n/).slice(1).reduce((sum,line)=>sum+Number(line.split(",")[1]),0),1);

  // Phase 12: read-only driver portal reports corroborated activity and does not start tracking.
  const noScreen=await db.vehicle.create({data:{driverUserId:driver.id,type:"AUTO",
   model:"B17 consent without a screen",year:2025}});
  const noScreenConsentPath="/drivers/vehicles/"+noScreen.id+"/gps-consent";
  assert.equal((await driverPost(noScreenConsentPath,{acknowledged:true,purposeVersion:"b17-ci-v1"})).status,201);
  const operationsUrl=root+"/drivers/me/operations";
  assert.equal((await fetch(operationsUrl)).status,401);
  assert.equal((await fetch(operationsUrl,{headers:{Cookie:staff.cookie}})).status,403);
  const driverRead=(url=operationsUrl)=>fetch(url,{headers:{Cookie:driverSession.cookie}});
  assert.equal((await driverRead(operationsUrl+"?userId="+owner.id)).status,422);
  const operations=await driverRead();
  assert.equal(operations.status,200);
  assert.equal(operations.headers.get("cache-control"),"no-store");
  type OperationsFixture={
   trips:Array<{id:string;verifiedPlays:number;state:string}>;screens:Array<{id:string;lastCheckIn:string|null}>;
   assignments:Array<{id:string;state:string;timeZone:string}>;
   gps:{purposeVersion:string|null;vehicles:Array<{vehicleId:string;screenId:string|null;openTripId:string|null;
    consent:{purposeVersion:string;expiresAt:string}|null}>}};
  const {data:activity}=await operations.json() as {data:OperationsFixture};
  assert.equal(activity.gps.purposeVersion,"b17-ci-v1");
  const control=activity.gps.vehicles.find(v=>v.vehicleId===vehicle.id);
  assert.equal(activity.gps.vehicles.filter(v=>v.vehicleId===vehicle.id).length,1,"Redact duplicate vehicle controls");
  assert.equal(control?.openTripId,trip.id);
  assert.equal(control?.consent?.purposeVersion,"b17-ci-v1");
  const unlinked=activity.gps.vehicles.find(v=>v.vehicleId===noScreen.id);
  assert.equal(unlinked?.screenId,null);
  assert.equal(unlinked?.consent?.purposeVersion,"b17-ci-v1","Older or unlinked consent stays withdrawable");
  assert.equal((await driverPost(noScreenConsentPath+"/revoke",{})).status,200);
  assert.equal(JSON.stringify(activity.gps).includes(grant.id),false,"Do not disclose the stored consent ID");
  assert.ok(activity.screens.find(s=>s.id===screens[0]!.id)?.lastCheckIn);
  assert.ok(activity.assignments.length>0);
  assert.equal(activity.trips.find(t=>t.id===trip.id)?.verifiedPlays,1);
  assert.equal(activity.trips.find(t=>t.id===trip.id)?.state,"active");
  assert.doesNotMatch(JSON.stringify(activity),/latitude|longitude|credentialId|consentGrantId|campaignId|businessId|publicKeySpki|firmwareVersion/);
  const raw=await db.gpsSample.findMany({where:{tripId:trip.id}});
  assert.equal(raw.length,1);
  process.env.GPS_CONSENT_POLICY_VERSION="b17-ci-revised-v2";
  try {
   const rotated=await driverRead();
   const {data:rotatedData}=await rotated.json() as {data:OperationsFixture};
   assert.equal(rotatedData.gps.purposeVersion,"b17-ci-revised-v2");
   assert.equal(rotatedData.trips.find(t=>t.id===trip.id)?.state,"expired");
   assert.equal((await deviceSend("POST","/devices/trip-events",{
    ...gps,events:[{...gps.events[0]!,eventId:"b17-policy-changed-"+seed,observedAt:new Date().toISOString()}]
   })).status,409,"Retired-purpose consent must not allow new location samples");
  }finally{process.env.GPS_CONSENT_POLICY_VERSION="b17-ci-v1";}
  const revoke=await driverPost(consentPath+"/revoke",{});
  assert.equal(revoke.status,200);
  const {data:withdrawn}=await (await driverRead()).json() as {data:OperationsFixture};
  const afterWithdrawal=withdrawn.gps.vehicles.find(v=>v.vehicleId===vehicle.id);
  assert.equal(afterWithdrawal?.consent,null);
  assert.equal(afterWithdrawal?.openTripId,null);
  assert.equal((await db.gpsSample.count({where:{tripId:trip.id}})),0,
   "Raw coordinates erased immediately on consent withdrawal");
  assert.equal((await driverPost(startPath,{})).status,409);
  assert.equal((await deviceSend("POST","/devices/trip-events",{
   ...gps,events:[{...gps.events[0]!,eventId:"b17-after-revoke-"+seed,
    observedAt:new Date().toISOString()}]})).status,409);
  assert.equal((await db.exposureAggregate.findFirstOrThrow({
   where:{campaignId:first.campaign.id}})).qualifiedPlaybackCount,1);

  const delivery="/reservations/holds/"+first.hold.id+"/delivery";
  assert.equal((await adminPost(delivery+"/pause",
   {expectedRevision:1,reason:"B16 emergency remote screen pause"},"b16-pause-"+seed)).status,200);
  const disabled=await readManifest();
  checkSignature(disabled);
  assert.deepEqual(disabled.entries,[]);
  assert.ok(disabled.version>playing.version);
  const denied={...beat,deviceEventId:"b16-paused-"+seed,observedAt:new Date().toISOString()};
  assert.equal((await deviceSend("POST","/devices/heartbeat",denied)).status,409);
  assert.equal((await adminPost(delivery+"/resume",{expectedRevision:2},"b16-resume-"+seed)).status,200);
  const restored=await readManifest();
  assert.equal(restored.entries.length,1);checkSignature(restored);
  await db.screen.update({where:{id:screens[0]!.id},data:{state:"REVOKED"}});
  assert.equal((await deviceSend("GET","/devices/manifest")).status,401);
  assert.equal((await deviceSend("POST","/devices/heartbeat",{
   ...beat,deviceEventId:"b16-revoked-"+seed,observedAt:new Date().toISOString()})).status,401);
 }finally{
  if(oldGps===undefined)delete process.env.GPS_CONSENT_POLICY_VERSION;
  else process.env.GPS_CONSENT_POLICY_VERSION=oldGps;
  if(oldKey===undefined)delete process.env.DEVICE_MANIFEST_SIGNING_KEY_PKCS8_B64;
  else process.env.DEVICE_MANIFEST_SIGNING_KEY_PKCS8_B64=oldKey;
  await new Promise<void>((resolve,reject)=>server.close(e=>e?reject(e):resolve()));
  await db.$disconnect();
 }
});
