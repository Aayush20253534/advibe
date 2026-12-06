import assert from "node:assert/strict";
import { createHash,createHmac,generateKeyPairSync,randomUUID } from "node:crypto";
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
import { verifyWebhook } from "../src/modules/payments/verify.js";
import { availableBma } from "../src/modules/tokens/bma-balance.js";
import { decimalPaise,type CashfreeGateway } from "../src/modules/payments/provider.js";
const uri=process.env.DATABASE_URL;
if(process.env.NODE_ENV!=="test"||process.env.DB_TEST_ALLOWED!=="true"||!uri)
 throw new Error("B14 tests require isolated local PostgreSQL");
const database=new URL(uri);
if(!["localhost","127.0.0.1","::1"].includes(database.hostname)||
 !/(^|[_-])(test|ci)([_-]|$)/.test(database.pathname.slice(1)))
 throw new Error("B14 refuses shared database");

test("B14 Cashfree orders, verified webhooks, duplicate and expired-hold protection",async()=>{
 const db=new PrismaClient();
 const config=loadConfig({NODE_ENV:"test",LOG_LEVEL:"silent",CASHFREE_ENABLED:"true"});
 const settings=loadAuthSettings({AUTH_SECRET:"ci_only_dev_test_auth_secret_32_characters_long_value",
  MFA_ENCRYPTION_KEY:"3f4e8bb1976542ac8ef51b03d9607a2acb8970645a1ed3c0b7d14982f63a0e57"},config);
 await db.$connect();
 assert.equal(decimalPaise("52.03"),5203n);
 assert.equal(decimalPaise(1.5),150n);
 assert.throws(()=>decimalPaise("1.001"));
 const seed=randomUUID().slice(0,8);
 const hash=await argon2.hash("B14-Cashfree-Password-2026!",{type:argon2.argon2id});
 const users=await Promise.all(["owner","outsider","admin","driver"].map(async kind=>
  db.user.create({data:{email:"b14-"+kind+"-"+seed+"@example.invalid",
   displayName:"B14 "+kind,passwordHash:hash,status:"ACTIVE",emailVerifiedAt:new Date(),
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
 const [alice,bob,staff,motorist]=credentials as [Auth,Auth,Auth,Auth];
 const business=await db.business.create({data:{
  ownerUserId:owner.id,slug:"b14-"+seed,displayName:"B14 Agency"}});
 const otherBusiness=await db.business.create({data:{
  ownerUserId:outsider.id,slug:"b14-other-"+seed,displayName:"B14 Other Agency"}});
 await db.businessMembership.createMany({data:[
  {businessId:business.id,userId:owner.id,role:"OWNER"},
  {businessId:otherBusiness.id,userId:outsider.id,role:"OWNER"}]});
 const city=await db.city.create({data:{slug:"b14-city-"+seed,name:"B14 City",
  countryCode:"IN",timeZone:"Asia/Kolkata",state:"PUBLISHED"}});
 const zone=await db.zone.create({data:{cityId:city.id,slug:"b14-zone",name:"B14 Zone",
  centerLat:25.45,centerLng:81.84,radiusMeters:1000,state:"PUBLISHED"}});
 const location=await db.location.create({data:{zoneId:zone.id,slug:"b14-location",
  name:"B14 Site",latitude:25.45,longitude:81.84,state:"PUBLISHED"}});
 const vehicle=await db.vehicle.create({data:{driverUserId:driver.id,type:"CAR",
  model:"B14 CI Verified",year:2025,verification:"APPROVED"}});
 await db.driverApplication.create({data:{driverUserId:driver.id,
  vehicleId:vehicle.id,vehicleCategory:"CAR",state:"APPROVED",completedStep:5,
  city:"Prayagraj",experience:"ONE_TO_THREE",screenChoice:"Car interior screen",
  agreementTemplateVersion:"b14-ci-only",confirmedReadiness:true,submittedAt:new Date()}});
 const key=generateKeyPairSync("ed25519");
 const spki=key.publicKey.export({type:"spki",format:"der"}).toString("base64url");
 const screens=await Promise.all([0,1,2,3,4,5,6].map(async i=>db.screen.create({data:{
  vehicleId:vehicle.id,locationId:location.id,state:"PAIRED",placement:"CAR_INTERIOR",
  installationReference:"b14-fixture-"+i,
  credential:{create:{publicKeySpki:spki,
   fingerprint:createHash("sha256").update(Buffer.from(spki,"base64url")).digest("hex")}},
 }})));
 const date=(days:number)=>dateString(new Date(Date.now()+days*86400000));
 const firstDate=date(2),lastDate=date(2),weekdays=[0,1,2,3,4,5,6];
 const testAmount=18700n;
 async function readyHold(screenId:string){
  const digest="a".repeat(64),time=new Date(Date.now()-120000);
  const asset=await db.mediaAsset.create({data:{businessId:business.id,
   uploaderUserId:owner.id,mimeType:"image/png",expectedBytes:100,
   expectedSha256:digest,sourceKey:"creative-source/"+business.id+"/"+randomUUID(),
   sourceVersionId:"b14-source-v1",state:"READY",
   uploadExpiresAt:new Date(Date.now()+100000),uploadedAt:new Date(),
   scannedAt:new Date(),processedAt:new Date(),sourceSha256:digest,
   processedKey:"creative-processed/"+business.id+"/"+randomUUID(),
   processedVersionId:"b14-process-v1",processedSha256:digest,
   processedMimeType:"image/png",width:800,height:400}});
  const creative=await db.creative.create({data:{ownerBusinessId:business.id,
   title:"B14 approved media",placement:"CAR_INTERIOR",mediaAssetId:asset.id,
   approval:"APPROVED",reviewedByUserId:admin.id,reviewedAt:time,
   reviewReason:"B14 test artwork approved"}});
  const campaign=await db.campaign.create({data:{ownerBusinessId:business.id,
   createdByUserId:owner.id,title:"B14 approved campaign",creativeId:creative.id,
   startDate:atUtc(firstDate),endDate:atUtc(lastDate),weekdays,status:"APPROVED",
   revision:4,submissionNumber:1,submittedAt:time,reviewedAt:time,
   reviewedByUserId:admin.id,reviewReason:"B14 CI campaign approval"}});
  const submission=await db.campaignSubmission.create({data:{campaignId:campaign.id,
   number:1,campaignRevision:2,snapshot:{campaignId:campaign.id,bookingStatus:"NOT_BOOKED"}}});
  await db.campaignReview.create({data:{campaignId:campaign.id,submissionNumber:1,
   adminUserId:admin.id,decision:"APPROVED",reason:"B14 approved campaign fixture",
   snapshotHash:createHash("sha256").update(JSON.stringify(submission.snapshot)).digest("hex")}});
  const quote=await db.priceQuote.create({data:{businessId:business.id,
   requestedByUserId:owner.id,campaignId:campaign.id,startDate:atUtc(firstDate),
   endDate:atUtc(lastDate),selectedWeekdays:weekdays,screenIds:[screenId],
   subtotalPaise:testAmount,discountPaise:0n,taxablePaise:testAmount,taxPaise:0n,
   totalPaise:testAmount,taxPolicyVersion:"b14-ci-only",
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
 const first=await readyHold(screens[0]!.id),second=await readyHold(screens[1]!.id);
 const orders=new Map<string,{amount:bigint;status:string;paymentId:string}>();
 let providerCalls=0;
 const gateway:CashfreeGateway={
  async createOrder({providerOrderId,amountPaise}){
   providerCalls++;
   if(!orders.has(providerOrderId))
    orders.set(providerOrderId,{amount:amountPaise,status:"ACTIVE",
     paymentId:"pay_"+randomUUID().replaceAll("-","")});
   return {providerOrderId,orderAmountPaise:amountPaise,currency:"INR",
    paymentSessionId:"session_"+providerOrderId};
  },
  async getOrder(id){const x=orders.get(id);if(!x)throw Error("Unknown payment order");
   return {providerOrderId:id,amountPaise:x.amount,currency:"INR",status:x.status};},
  async getPayment(id,transaction){const x=orders.get(id);
   if(!x||x.paymentId!==transaction)throw Error("Unknown provider transaction");
   return {providerOrderId:id,providerPaymentId:transaction,amountPaise:x.amount,
    currency:"INR",status:x.status==="PAID"?"SUCCESS":"PENDING"};},
  async listPayments(id){const x=orders.get(id);return x?[
   {providerOrderId:id,providerPaymentId:x.paymentId,amountPaise:x.amount,
    currency:"INR",status:x.status==="PAID"?"SUCCESS":"PENDING"}]:[];}
 };
 const secret="b14-test-provider-secret";
 const app=createApp(config,createLogger(config),async()=>{await db.user.count();},
  {db,settings,sender:async()=>{}},async()=>false,undefined,undefined,
  {gateway,webhookSecret:secret});
 const server=app.listen(0,"127.0.0.1");
 try{
  await once(server,"listening");
  const root="http://127.0.0.1:"+(server.address() as AddressInfo).port+"/api/v1";
  const send=(method:string,path:string,who?:Auth,body?:object,key?:string,csrf=true)=>{
   const headers:Record<string,string>={Origin:"http://localhost:3000"};
   if(who)headers.Cookie=who.cookie;
   if(who&&csrf)headers["X-CSRF-Token"]=who.csrf;
   if(key)headers["Idempotency-Key"]=key;
   if(body)headers["Content-Type"]="application/json";
   return fetch(root+path,{method,headers,...(body?{body:JSON.stringify(body)}:{})});
  };
  const post=(path:string,body:object,who?:Auth,key?:string)=>send("POST",path,who,body,key);
  const get=(path:string,who?:Auth)=>send("GET",path,who);
  const payload=(h:typeof first)=>({campaignId:h.campaign.id,quoteId:h.quote.id,
   reservationHoldId:h.hold.id,customerPhone:"9876543210"});
  assert.equal((await post("/payments/orders",payload(first),alice)).status,422);
  assert.equal((await send("POST","/payments/orders",alice,payload(first),
   "missing-csrf-"+seed,false)).status,403);
  assert.equal((await post("/payments/orders",payload(first),motorist,"driver-"+seed)).status,403);
  assert.equal((await post("/payments/orders",payload(first),bob,"foreign-"+seed)).status,404);
  assert.equal((await post("/payments/orders",{...payload(first),customerPhone:"12345"},
   alice,"phone-"+seed)).status,422);
  const firstResponse=await post("/payments/orders",payload(first),alice,"order-"+seed);
  assert.equal(firstResponse.status,201);
  const firstOrder=(await firstResponse.json() as {data:{id:string;status:string;
   checkoutSession:string;amountPaise:number}}).data;
  assert.equal(firstOrder.status,"active");assert.equal(firstOrder.amountPaise,Number(testAmount));
  assert.ok(firstOrder.checkoutSession.startsWith("session_"));
  assert.equal((await post("/payments/orders",payload(first),alice,"order-"+seed)).status,201);
  assert.equal(providerCalls,1);
  assert.equal((await post("/payments/orders",{...payload(first),customerPhone:"9876543211"},
   alice,"order-"+seed)).status,409);
  assert.equal((await post("/payments/orders",payload(first),alice,"other-order-"+seed)).status,409);
  assert.equal((await get("/payments/orders/"+firstOrder.id,bob)).status,404);
  assert.equal((await get("/payments/orders/"+firstOrder.id,alice)).status,200);
  assert.equal((await get("/payments/orders/"+firstOrder.id,staff)).status,200);
  assert.deepEqual((await (await get("/payments",bob)).json() as {data:unknown[]}).data,[]);
  const raw=(orderId:string,paymentId:string)=>Buffer.from(JSON.stringify({
   type:"PAYMENT_SUCCESS_WEBHOOK",data:{order:{order_id:orderId},
    payment:{cf_payment_id:paymentId}}}),"utf8");
  const webhook=async(payload:Buffer,signatureValid=true)=>{
   const stamp=Math.floor(Date.now()/1000).toString();
   const sig=createHmac("sha256",secret).update(stamp).update(payload).digest("base64");
   return fetch(root+"/webhooks/cashfree/payments",{
    method:"POST",headers:{"Content-Type":"application/json","x-webhook-timestamp":stamp,
     "x-webhook-signature":signatureValid?sig:"A".repeat(43)+"="},
    body:payload});
  };
  const databaseOrder=await db.paymentOrder.findUniqueOrThrow({where:{id:firstOrder.id}});
  const providerOrder=orders.get(databaseOrder.providerOrderId)!;
  const signed=raw(databaseOrder.providerOrderId,providerOrder.paymentId);
  assert.equal((await webhook(signed,false)).status,401);
  assert.equal((await post("/reservations/holds/"+first.hold.id+"/confirm",{},alice,"reconcile-before-"+seed)).status,409);
  assert.equal((await db.reservationHold.findUniqueOrThrow({where:{id:first.hold.id}})).state,"HELD");
  providerOrder.status="PAID";
  assert.equal((await webhook(signed)).status,200);
  assert.equal((await webhook(signed)).status,200);
  const confirmed=await db.reservationHold.findUniqueOrThrow({where:{id:first.hold.id}});
  assert.equal(confirmed.state,"CONFIRMED");
  assert.ok(confirmed.confirmedAt);
  assert.equal((await db.paymentOrder.findUniqueOrThrow({where:{id:firstOrder.id}})).state,"PAID");
  assert.equal(await db.paymentAttempt.count({where:{paymentOrderId:firstOrder.id}}),1);
  assert.equal(await db.paymentWebhookEvent.count({where:{paymentOrderId:firstOrder.id}}),1);
  const dashboardPath="/reports/dashboard?businessId="+business.id;
  const spend=async()=>{const response=await get(dashboardPath,alice);assert.equal(response.status,200);
   return (await response.json() as {data:{metrics:{totalSpendPaise:string;impressions:null}}}).data.metrics;};
  assert.equal((await spend()).totalSpendPaise,testAmount.toString());
  assert.equal((await spend()).impressions,null);
  assert.equal((await post("/reservations/holds/"+first.hold.id+"/confirm",{},alice,"reconcile-after-"+seed)).status,200);
  assert.equal((await send("DELETE","/reservations/holds/"+first.hold.id,alice,{})).status,409);
  const activeSlot=await db.inventorySlot.findFirstOrThrow({where:{holdId:first.hold.id}});
  await assert.rejects(db.inventorySlot.delete({where:{screenId_serviceDate:{
   screenId:activeSlot.screenId,serviceDate:activeSlot.serviceDate}}}));
  const secondRes=await post("/payments/orders",payload(second),alice,"second-"+seed);
  assert.equal(secondRes.status,201);
  const secondOrderId=(await secondRes.json() as {data:{id:string}}).data.id;
  const lateOrder=await db.paymentOrder.findUniqueOrThrow({where:{id:secondOrderId}});
  const lateProvider=orders.get(lateOrder.providerOrderId)!;
  await db.reservationHold.update({where:{id:second.hold.id},data:{
   expiresAt:new Date(Date.now()-1000),createdAt:new Date(Date.now()-120000)}});
  lateProvider.status="PAID";
  const late=await webhook(raw(lateOrder.providerOrderId,lateProvider.paymentId));
  assert.equal(late.status,200);
  const paidLate=await db.paymentOrder.findUniqueOrThrow({where:{id:secondOrderId}});
  assert.equal(paidLate.state,"PAID_UNALLOCATED");assert.equal(paidLate.requiresResolution,true);
  assert.equal((await db.reservationHold.findUniqueOrThrow({where:{id:second.hold.id}})).state,"HELD");
  assert.equal((await post("/reservations/holds/"+second.hold.id+"/confirm",{},alice,"reconcile-late-"+seed)).status,200);
  assert.ok((await db.outboxEvent.findMany({where:{
   aggregateType:"payment_order",aggregateId:secondOrderId,
   eventType:"payment.paid_unallocated"}})).length===1);
  assert.equal((await get("/payments",alice)).status,200);
  const record=await db.paymentAttempt.findFirstOrThrow({where:{paymentOrderId:firstOrder.id}});
  await assert.rejects(db.paymentAttempt.delete({where:{id:record.id}}));
  // Token redemption is a separate gateway-off path with no provider evidence.
  const third=await readyHold(screens[2]!.id),fourth=await readyHold(screens[3]!.id);
  const tokenRoute=(h:typeof third)=>"/reservations/holds/"+h.hold.id+"/token-redemption";
  const tokenConfig=loadConfig({NODE_ENV:"test",LOG_LEVEL:"silent",CASHFREE_ENABLED:"false"});
  const tokenApp=createApp(tokenConfig,createLogger(tokenConfig),async()=>{await db.user.count();},
   {db,settings,sender:async()=>{}},async()=>false);
  const tokenServer=tokenApp.listen(0,"127.0.0.1");
  let crossCampaignSpend=0n;
  process.env.ADVERTISER_TOKENS_ENABLED="true";
  process.env.ADVERTISER_TOKEN_BOOKING_ENABLED="true";
  process.env.ADVERTISER_TOKEN_BOOKING_PAISE_PER_UNIT="100";
  try{
   await once(tokenServer,"listening");
   const tokenRoot="http://127.0.0.1:"+(tokenServer.address() as AddressInfo).port+"/api/v1";
   const tokenGet=(path:string,who:Auth)=>fetch(tokenRoot+path,{headers:{Cookie:who.cookie}});
   const tokenPost=(path:string,key:string,expectedTokens="187",csrf=true,expectedBmaCredits?:string)=>fetch(tokenRoot+path,{
    method:"POST",headers:{Cookie:alice.cookie,Origin:"http://localhost:3000",
     "Content-Type":"application/json","Idempotency-Key":key,...(csrf?{"X-CSRF-Token":alice.csrf}:{})},
    body:JSON.stringify({expectedTokens,...(expectedBmaCredits===undefined?{}:{useBma:true,expectedBmaCredits})}),
   });
   assert.equal((await get(tokenRoute(third),alice)).status,503);
   assert.equal((await tokenGet(tokenRoute(third),bob)).status,404);
   assert.equal((await tokenGet(tokenRoute(third),alice)).status,200);
   assert.equal((await tokenPost(tokenRoute(third),"no-csrf-"+seed,"187",false)).status,403);
   assert.equal((await tokenPost(tokenRoute(third),"bad-price-"+seed,"186")).status,409);
   assert.equal((await tokenPost(tokenRoute(third),"low-balance-"+seed)).status,409);
   assert.equal(await db.advertiserTokenRedemption.count({where:{businessId:business.id}}),0);
   await db.advertiserTokenGrant.create({data:{businessId:business.id,
    tokens:187n,actorUserId:admin.id,reference:"B14-TOKEN-"+seed,reason:"Synthetic booking tokens"}});
   const paths=[tokenRoute(third),tokenRoute(fourth)];
   const outcomes=await Promise.all(paths.map((path,i)=>tokenPost(path,"token-"+seed+"-"+i)));
   assert.deepEqual(outcomes.map(r=>r.status).sort(),[201,409]);
   const won=outcomes.findIndex(r=>r.status===201);
   assert.equal((await tokenPost(paths[won]!,"token-"+seed+"-"+won)).status,200);
   const debit=await db.advertiserTokenRedemption.findFirstOrThrow({where:{businessId:business.id}});
   assert.equal(debit.tokens,187n);
   assert.equal(await db.advertiserTokenRedemption.count({where:{businessId:business.id}}),1);
   assert.equal(await db.paymentOrder.count({where:{reservationHoldId:debit.holdId}}),0);
   const receiptPath="/payments/campaign-bookings?limit=1&businessId="+business.id;
   assert.equal((await tokenGet(receiptPath,bob)).status,404);
   const receipts=await tokenGet(receiptPath,alice);
   assert.equal(receipts.status,200);
   const receiptPage=(await receipts.json() as {data:Array<{id:string;tokens:string;bmaCredits:string;status:string;campaignId:string}>;meta:{nextCursor:string|null}});
   assert.deepEqual(receiptPage.data.map(({id,tokens,bmaCredits,status,campaignId})=>[id,tokens,bmaCredits,status,campaignId]),
    [[debit.id,"187","0","confirmed",won===0?third.campaign.id:fourth.campaign.id]]);
   assert.equal(receiptPage.meta.nextCursor,null);

   const activated=await fetch(tokenRoot+"/admin/reservations/holds/"+debit.holdId+"/delivery/activate",{
    method:"POST",headers:{Cookie:staff.cookie,Origin:"http://localhost:3000",
     "Content-Type":"application/json","X-CSRF-Token":staff.csrf,"Idempotency-Key":"token-delivery-"+seed},
    body:"{}",
   });
   assert.equal(activated.status,201,await activated.clone().text());
   const plan=await db.deliveryPlan.findUniqueOrThrow({where:{reservationHoldId:debit.holdId}});
   assert.equal(plan.paymentOrderId,null);
   assert.equal(plan.tokenRedemptionId,debit.id);

   assert.equal((await db.reservationHold.findUniqueOrThrow({where:{id:debit.holdId}})).state,"CONFIRMED");
   const wallet=await tokenGet("/me/token-wallet/"+business.id,alice);
   assert.equal((await wallet.json() as {data:{balanceTokens:string}}).data.balanceTokens,"0");
   await assert.rejects(db.advertiserTokenRedemption.delete({where:{id:debit.id}}));
   const reversalPost=(holdId:string,key:string,who:Auth=staff)=>fetch(
    tokenRoot+"/admin/reservations/holds/"+holdId+"/token-reversal",{method:"POST",headers:{
     Cookie:who.cookie,Origin:"http://localhost:3000","Content-Type":"application/json",
     "X-CSRF-Token":who.csrf,"Idempotency-Key":key,
    },body:JSON.stringify({reason:"Synthetic operator cancellation before delivery"})});
   assert.equal((await reversalPost(debit.holdId,"disabled-reversal-"+seed)).status,503);
   process.env.ADVERTISER_TOKEN_REVERSALS_ENABLED="true";
   assert.equal((await reversalPost(debit.holdId,"activated-reversal-"+seed)).status,409);
   await db.advertiserTokenGrant.create({data:{businessId:business.id,
    tokens:187n,actorUserId:admin.id,reference:"B14-REVERSE-"+seed,reason:"Synthetic reversal funding"}});
   const otherPath=paths[1-won]!;
   const otherHold=won===0?fourth:third;
   assert.equal((await tokenPost(otherPath,"redeem-after-grant-"+seed)).status,201);
   assert.equal((await reversalPost(otherHold.hold.id,"foreign-reversal-"+seed,alice)).status,403);
   assert.equal((await reversalPost(otherHold.hold.id,"good-reversal-"+seed)).status,201);
   assert.equal((await reversalPost(otherHold.hold.id,"good-reversal-"+seed)).status,200);
   assert.equal((await tokenPost(otherPath,"redeem-after-grant-"+seed)).status,409);
   assert.equal((await db.reservationHold.findUniqueOrThrow({where:{id:otherHold.hold.id}})).state,"RELEASED");
   assert.equal(await db.inventorySlot.count({where:{holdId:otherHold.hold.id}}),0);
   const newest=await (await tokenGet(receiptPath,alice)).json() as {data:Array<{status:string;reversedAt:string|null}>;meta:{nextCursor:string|null}};
   assert.equal(newest.data[0]?.status,"reversed");
   assert.ok(newest.data[0]?.reversedAt);
   assert.ok(newest.meta.nextCursor);
   const oldest=await (await tokenGet(receiptPath+"&cursor="+newest.meta.nextCursor,alice)).json() as {data:Array<{id:string}>;meta:{nextCursor:string|null}};
   assert.deepEqual(oldest.data.map(x=>x.id),[debit.id]);
   assert.equal(oldest.meta.nextCursor,null);

   const restored=await tokenGet("/me/token-wallet/"+business.id,alice);
   const restoredBalance=(await restored.json() as {data:{balanceTokens:string;availableFundsPaise:string|null}}).data;
   assert.equal(restoredBalance.balanceTokens,"187");
   assert.equal(restoredBalance.availableFundsPaise,"18700");
   process.env.ADVERTISER_TOKEN_BOOKING_PAISE_PER_UNIT="125";
   const repriced=await tokenGet("/me/token-wallet/"+business.id,alice);
   assert.equal((await repriced.json() as {data:{availableFundsPaise:string|null}}).data.availableFundsPaise,"23375");
   delete process.env.ADVERTISER_TOKEN_BOOKING_PAISE_PER_UNIT;
   const noRate=await tokenGet("/me/token-wallet/"+business.id,alice);
   assert.equal((await noRate.json() as {data:{availableFundsPaise:string|null}}).data.availableFundsPaise,null);
   process.env.ADVERTISER_TOKEN_BOOKING_PAISE_PER_UNIT="100";

   // BMA stays opt-in and never lowers the ordinary operating-token price.
   const fifth=await readyHold(screens[4]!.id),sixth=await readyHold(screens[5]!.id);
   await db.bmaSignupCredit.create({data:{userId:owner.id,credits:500,
    createdAt:new Date(Date.now()-120_000),expiresAt:new Date(Date.now()-60_000)}});
   const promoExpiry=new Date(Date.now()+120_000);
   await db.bmaReferralAward.create({data:{referrerUserId:owner.id,referredUserId:outsider.id,ordinal:1,
    credits:50,policyVersion:"b14-ci",qualificationBasis:"MANUAL_ATTESTATION",expiresAt:promoExpiry}});
   assert.equal((await tokenPost(tokenRoute(fifth),"disabled-bma-"+seed,"137",true,"50")).status,503);
   process.env.BMA_CAMPAIGN_REDEMPTION_ENABLED="true";
   await db.advertiserTokenGrant.create({data:{businessId:business.id,
    tokens:300n,actorUserId:admin.id,reference:"B14-BMA-RACE-"+seed,reason:"Ensure tokens do not constrain the BMA concurrency test"}});
   const bmaPath=tokenRoute(fifth)+"?useBma=true";
   assert.equal((await tokenGet(bmaPath,bob)).status,404);
   assert.equal((await get(bmaPath,alice)).status,503); // Cashfree never accepts BMA.
   const noPromo=(await (await tokenGet(tokenRoute(fifth),alice)).json() as {data:{tokens:string;bmaCredits:string}}).data;
   assert.deepEqual([noPromo.tokens,noPromo.bmaCredits],["187","0"]);
   const withPromo=(await (await tokenGet(bmaPath,alice)).json() as {data:{tokens:string;bmaCredits:string;balanceBma:string}}).data;
   assert.deepEqual([withPromo.tokens,withPromo.bmaCredits,withPromo.balanceBma],["137","50","50"]);
   assert.equal((await tokenPost(tokenRoute(fifth),"bma-stale-total-"+seed,"137",true,"51")).status,409);
   const bmaHolds=[fifth,sixth];
   const bmaOutcomes=await Promise.all(bmaHolds.map((h,i)=>
    tokenPost(tokenRoute(h),"race-bma-"+seed+"-"+i,"137",true,"50")));
   assert.deepEqual(bmaOutcomes.map(r=>r.status).sort(),[201,409]);
   const promoWinner=bmaOutcomes.findIndex(r=>r.status===201);
   const promoHold=bmaHolds[promoWinner]!,remainingHold=bmaHolds[1-promoWinner]!;
   assert.equal((await tokenPost(tokenRoute(promoHold),"race-bma-"+seed+"-"+promoWinner,"137",true,"50")).status,200);
   const promoDebit=await db.advertiserTokenRedemption.findUniqueOrThrow({where:{holdId:promoHold.hold.id},include:{bmaSpend:true}});
   assert.equal(promoDebit.tokens,137n);
   assert.equal(promoDebit.bmaCredits,50n);
   assert.equal((await spend()).totalSpendPaise,(3n*testAmount-5000n).toString());
   assert.deepEqual(promoDebit.bmaSpend.map(spend=>[spend.sourceKind,spend.sourceId,spend.credits]),[["REFERRER",outsider.id,50]]);
   assert.equal(await availableBma(db,owner.id),0n);
   assert.equal((await reversalPost(promoHold.hold.id,"reverse-bma-"+seed)).status,201);
   assert.equal((await reversalPost(promoHold.hold.id,"reverse-bma-"+seed)).status,200);
   assert.equal(await availableBma(db,owner.id),50n);
   assert.equal((await spend()).totalSpendPaise,(2n*testAmount).toString());
   assert.equal(await availableBma(db,owner.id,new Date(promoExpiry.getTime()+1)),0n);
   await db.bmaReferralAward.create({data:{referrerUserId:outsider.id,referredUserId:owner.id,ordinal:1,
    credits:500,receiverCredits:500,policyVersion:"b14-ci",qualificationBasis:"MANUAL_ATTESTATION"}});
   const fullyFunded=await tokenPost(tokenRoute(remainingHold),"full-bma-"+seed,"0",true,"187");
   assert.equal(fullyFunded.status,201,await fullyFunded.clone().text());
   const fullyFundedDebit=await db.advertiserTokenRedemption.findUniqueOrThrow({where:{holdId:remainingHold.hold.id},include:{bmaSpend:true}});
   assert.equal(fullyFundedDebit.tokens,0n);
   assert.equal(fullyFundedDebit.bmaCredits,187n);
   assert.equal((await spend()).totalSpendPaise,(2n*testAmount).toString());
   assert.deepEqual(fullyFundedDebit.bmaSpend.map(spend=>[spend.sourceKind,spend.credits]).sort(),[["RECEIVER",137],["REFERRER",50]]);
   assert.equal(await availableBma(db,owner.id),363n);
   assert.equal(await db.paymentOrder.count({where:{reservationHoldId:remainingHold.hold.id}}),0);
   const bmaActivated=await fetch(tokenRoot+"/admin/reservations/holds/"+remainingHold.hold.id+"/delivery/activate",{
    method:"POST",headers:{Cookie:staff.cookie,Origin:"http://localhost:3000",
     "Content-Type":"application/json","X-CSRF-Token":staff.csrf,"Idempotency-Key":"bma-delivery-"+seed},
    body:"{}",
   });
   assert.equal(bmaActivated.status,201,await bmaActivated.clone().text());
   assert.equal((await reversalPost(remainingHold.hold.id,"activated-bma-reversal-"+seed)).status,409);

   // Studio purchases and campaign reservations must compete for the very same business tokens.
   const crossCampaign=await readyHold(screens[6]!.id);
   const currentWallet=await tokenGet("/me/token-wallet/"+business.id,alice);
   const {balanceTokens:crossBalance}=(await currentWallet.json() as {data:{balanceTokens:string}}).data;
   const finalStudioTotal=BigInt(crossBalance)*100n;
   const request=await db.studioQuoteRequest.create({data:{businessId:business.id,createdById:owner.id,
    estimate:{label:"Synthetic Studio item",subtotalPaise:8000}}});
   await db.studioQuoteRequest.update({where:{id:request.id},data:{status:"REVIEWED",reviewedById:admin.id,
    reviewedAt:new Date(),reviewReason:"Approved cross-flow fixture"}});
   await db.studioFinalQuote.create({data:{quoteRequestId:request.id,createdById:admin.id,totalPaise:finalStudioTotal,
    terms:"Includes all tax and distribution for fixture.",expiresAt:new Date(Date.now()+60_000)}});
   const studioPath="/businesses/"+business.id+"/studio/quote-requests/"+request.id+"/checkout";
   const studioPreview=(await (await tokenGet(studioPath,alice)).json() as {data:{tokens:string;balanceTokens:string}}).data;
   assert.deepEqual([studioPreview.tokens,studioPreview.balanceTokens],[crossBalance,crossBalance]);
   const results=await Promise.all([
    tokenPost(tokenRoute(crossCampaign),"cross-campaign-"+seed),
    fetch(tokenRoot+studioPath,{method:"POST",headers:{Cookie:alice.cookie,Origin:"http://localhost:3000",
     "Content-Type":"application/json","X-CSRF-Token":alice.csrf,"Idempotency-Key":"cross-studio-"+seed},
     body:JSON.stringify({expectedTotalPaise:finalStudioTotal.toString(),expectedTokens:crossBalance})}),
   ]);
   assert.deepEqual(results.map(r=>r.status).sort(),[201,409]);
   crossCampaignSpend=results[0]?.status===201?testAmount:0n;
   const campaignPreview=(await (await tokenGet(tokenRoute(crossCampaign),alice)).json() as {data:{balanceTokens:string}}).data;
   assert.equal(campaignPreview.balanceTokens,(crossCampaignSpend>0n?BigInt(crossBalance)-187n:0n).toString());



  }finally{
   delete process.env.BMA_CAMPAIGN_REDEMPTION_ENABLED;
   delete process.env.ADVERTISER_TOKEN_REVERSALS_ENABLED;
   delete process.env.ADVERTISER_TOKENS_ENABLED;
   delete process.env.ADVERTISER_TOKEN_BOOKING_ENABLED;
   delete process.env.ADVERTISER_TOKEN_BOOKING_PAISE_PER_UNIT;
   await new Promise<void>((resolve,reject)=>tokenServer.close(e=>e?reject(e):resolve()));
  }
  await db.paymentRefund.create({data:{paymentOrderId:firstOrder.id,providerRefundId:"b14-refund-"+seed,
   amountPaise:1000n,reason:"Synthetic dashboard refund",policyReference:"b14-ci-only",
   reviewedByUserId:admin.id,state:"SUCCEEDED",succeededAt:new Date()}});
  assert.equal((await spend()).totalSpendPaise,(2n*testAmount+crossCampaignSpend-1000n).toString());
  assert.throws(()=>verifyWebhook(signed,"A".repeat(43)+"=",
   Math.floor(Date.now()/1000).toString(),secret));
 }finally{
  await new Promise<void>((resolve,reject)=>server.close(e=>e?reject(e):resolve()));
  await db.$disconnect();
 }
});
