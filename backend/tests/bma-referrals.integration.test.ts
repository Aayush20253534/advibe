import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import test from "node:test";
import {once} from "node:events";
import type {AddressInfo} from "node:net";
import {createApp} from "../src/app.js";
import {loadConfig} from "../src/config/env.js";
import {createLogger} from "../src/lib/logger.js";
import {loadAuthSettings} from "../src/modules/auth/settings.js";
import {encryptTotpSecret} from "../src/modules/auth/mfa.js";
import {hashToken,mac,makeSessionToken} from "../src/modules/auth/security.js";
import {availableBma} from "../src/modules/tokens/bma-balance.js";
import argon2 from "argon2";
import {PrismaClient} from "@prisma/client";
import {serializableTransaction} from "../src/db/transaction.js";
import {ensureBmaAccountId} from "../src/modules/tokens/account-id.js";
import {recordQualifiedReferral} from "../src/modules/tokens/referral-awards.js";

const uri=process.env.DATABASE_URL;
if(process.env.NODE_ENV!=="test"||process.env.DB_TEST_ALLOWED!=="true"||!uri)
 throw Error("BMA referrals require an isolated PostgreSQL test database");
const loc=new URL(uri);
if(!["localhost","127.0.0.1","[::1]"].includes(loc.hostname)||!/(^|[_-])(test|ci)([_-]|$)/.test(loc.pathname.slice(1)))
 throw Error("BMA referrals refuse a shared database");

async function completedBusinessProfile(db:PrismaClient,userId:string,date=new Date()){
 const business=await db.business.create({data:{ownerUserId:userId,slug:"finished-"+userId,displayName:"Synthetic business",
  memberships:{create:{userId,role:"OWNER"}}}});
 await db.user.update({where:{id:userId},data:{advertiserOnboardingBusinessId:business.id,
  advertiserProfileSavedAt:date,advertiserTermsAcceptedAt:date,advertiserTermsDigest:"a".repeat(64),
  advertiserApprovalBasis:"DOCUMENT_RECEIPT",advertiserKycApprovedAt:date,advertiserKycStatus:"APPROVED"}});
}

test("BMA referral approvals allocate immutable unique awards with serialized ordinals",async()=>{
 const db=new PrismaClient();
 const prior=process.env.BMA_REFERRAL_QUALIFICATION,priorExpiry=process.env.BMA_PROMOTIONAL_EXPIRY;
 const email=(suffix:string)=>"referral-fixture-"+randomUUID()+"-"+suffix+"@example.invalid";
 const legacy="BMA-UP-LUCKNOW-"+randomUUID().replaceAll("-","").slice(0,16).toUpperCase();
 const old=new Date(Date.now()-60_000);
 try{
  const referrer=await db.user.create({data:{email:email("referrer"),displayName:"Synthetic referrer",role:"ADVERTISER",
   status:"ACTIVE",bmaAccountCode:legacy,emailVerifiedAt:old,createdAt:old,advertiserKycStatus:"APPROVED",advertiserKycApprovedAt:old}});
  const issue=()=>serializableTransaction(db,tx=>ensureBmaAccountId(tx,referrer.id,"ADVERTISER","UP","Lucknow"));
  const [bmaAccountCode,same]=await Promise.all([issue(),issue()]);
  assert.equal(same,bmaAccountCode);
  assert.match(bmaAccountCode,/^BMA-UP-LKO-ADV-\d{6}$/);
  assert.equal((await db.user.findUniqueOrThrow({where:{id:referrer.id}})).bmaLegacyReferralCode,legacy);
  // Existing stored long-role IDs must resolve through their short public presentation.
  const previous=bmaAccountCode.replace("BMA-UP-LKO-","BMA-UTT-LKW-");
  await db.user.update({where:{id:referrer.id},data:{bmaAccountCode:bmaAccountCode.replace("-ADV-","-ADVERTISER-"),bmaPreviousAccountCode:previous}});
  assert.equal(await issue(),bmaAccountCode);

  const produce=(code:string)=>db.user.create({data:{email:email("referred"),displayName:"Synthetic referred account",role:"ADVERTISER",
   status:"ACTIVE",bmaRequestedReferralCode:code,emailVerifiedAt:new Date(),advertiserKycStatus:"APPROVED",
   advertiserKycApprovedAt:new Date(),advertiserApprovalBasis:"DOCUMENT_RECEIPT"}});
  const a=await produce(previous),b=await produce(legacy);
  const award=(id:string,cashfree=false)=>serializableTransaction(db,tx=>recordQualifiedReferral(tx,id,id,"DOCUMENT_RECEIPT",cashfree));

  delete process.env.BMA_REFERRAL_QUALIFICATION;
  await award(a.id);
  assert.equal(await db.bmaReferralAward.count({where:{referredUserId:a.id}}),0);
  process.env.BMA_REFERRAL_QUALIFICATION="MANUAL_ATTESTATION";
  await award(a.id);
  assert.equal(await db.bmaReferralAward.count({where:{referredUserId:a.id}}),0);
  process.env.BMA_REFERRAL_QUALIFICATION="DOCUMENT_RECEIPT";
  await award(a.id,true);
  assert.equal(await db.bmaReferralAward.count({where:{referredUserId:a.id}}),0);
  delete process.env.BMA_PROMOTIONAL_EXPIRY;
  await award(a.id);
  assert.equal(await db.bmaReferralAward.count({where:{referredUserId:a.id}}),0);
  process.env.BMA_PROMOTIONAL_EXPIRY="30";
  await award(a.id);
  assert.equal(await db.bmaReferralAward.count({where:{referredUserId:a.id}}),0,"Approval marker without onboarding is insufficient");
  await completedBusinessProfile(db,a.id);
  await completedBusinessProfile(db,b.id);
  await award(a.id);
  assert.equal(await db.bmaReferralAward.count({where:{referredUserId:a.id}}),0,"Incomplete referrer cannot earn or trigger credits");
  await completedBusinessProfile(db,referrer.id,old);
  await Promise.all([award(a.id),award(b.id)]);
  await award(a.id);
  const awards=await db.bmaReferralAward.findMany({where:{referrerUserId:referrer.id},orderBy:{ordinal:"asc"}});
  assert.deepEqual(awards.map(x=>[x.ordinal,x.credits]),[[1,500],[2,200]]);
  assert.deepEqual(awards.map(x=>x.receiverCredits),[500,500]);
  assert.equal(awards[0]?.qualificationBasis,"DOCUMENT_RECEIPT");
  for(const award of awards)assert.equal(award.expiresAt!.getTime()-award.createdAt.getTime(),30*86_400_000);
  assert.equal((await db.bmaReferralCounter.findUniqueOrThrow({where:{referrerUserId:referrer.id}})).qualifiedCount,2);
  await assert.rejects(db.bmaReferralAward.update({where:{referredUserId:a.id},data:{credits:1}}));
 }finally{
  if(prior===undefined)delete process.env.BMA_REFERRAL_QUALIFICATION;
  else process.env.BMA_REFERRAL_QUALIFICATION=prior;
  if(priorExpiry===undefined)delete process.env.BMA_PROMOTIONAL_EXPIRY;
  else process.env.BMA_PROMOTIONAL_EXPIRY=priorExpiry;
  await db.$disconnect();
 }
});

test("admin BMA changes are protected, immutable, permanently idempotent, and allocated against live balances",async()=>{
 const db=new PrismaClient();
 const config=loadConfig({NODE_ENV:"test",LOG_LEVEL:"silent"});
 const settings=loadAuthSettings({AUTH_SECRET:"ci_only_dev_test_auth_secret_32_characters_long_value",
  MFA_ENCRYPTION_KEY:"3f4e8bb1976542ac8ef51b03d9607a2acb8970645a1ed3c0b7d14982f63a0e57"},config);
 const original=process.env.BMA_PROMOTIONAL_EXPIRY;
 const originalAdminGrantExpiry=process.env.BMA_ADMIN_GRANT_EXPIRY;
 delete process.env.BMA_ADMIN_GRANT_EXPIRY;
 const passwordHash=await argon2.hash("Admin-BMA-CI-Only-Fixture!",{type:argon2.argon2id});
 const create=async(role:"ADMIN"|"ADVERTISER"|"DRIVER")=>db.user.create({data:{
  email:`admin-bma-${randomUUID()}@example.invalid`,displayName:`Test ${role}`,role,status:"ACTIVE",
  emailVerifiedAt:new Date(),passwordHash,
  ...(role==="ADVERTISER"?{advertiserKycStatus:"APPROVED" as const,advertiserKycApprovedAt:new Date()}:{}),
 }});
 const [operator,account,driver]=await Promise.all([create("ADMIN"),create("ADVERTISER"),create("DRIVER")]);
 const accountCode=await serializableTransaction(db,tx=>ensureBmaAccountId(tx,account.id,"ADVERTISER","UP","Lucknow"));
 await db.adminMfaCredential.create({data:{userId:operator.id,
  secretCipher:encryptTotpSecret(settings,operator.id,"GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ"),
  enabledAt:new Date(Date.now()-60_000)}});
 const makeAuth=async(userId:string,mfa:boolean,passwordAdmin=false)=>{
  const token=makeSessionToken(),tokenHash=hashToken(token);
  await db.session.create({data:{userId,tokenHash,expiresAt:new Date(Date.now()+600_000),
   ...(mfa?{mfaVerifiedAt:new Date()}:{}),...(passwordAdmin?{adminPasswordVerifiedAt:new Date()}: {})}});
  return {cookie:"advibe_dev_session="+token,csrf:mac(settings,"csrf",tokenHash)};
 };
 const [staff,staffWithoutMfa,advertiser,pilotAdmin]=await Promise.all([
  makeAuth(operator.id,true),makeAuth(operator.id,false),makeAuth(account.id,false),makeAuth(operator.id,false,true),
 ]);
 const app=createApp(config,createLogger(config),async()=>{}, {db,settings,sender:async()=>{}},async()=>false);
 const server=app.listen(0,"127.0.0.1");
 try{
  await once(server,"listening");
  const base="http://127.0.0.1:"+(server.address() as AddressInfo).port+"/api/v1";
  const walletPath="/admin/bma?account="+accountCode;
  const reason="Synthetic manual credit correction";
  const lookup=(auth=staff)=>fetch(base+walletPath,{headers:{Cookie:auth.cookie}});
  const change=(delta:number,key=randomUUID(),options:{csrf?:string;target?:string;who?:typeof staff}={})=>{
   const who=options.who??staff;
   return fetch(base+"/admin/bma/"+(options.target??account.id)+"/adjustments",{method:"POST",
    headers:{Cookie:who.cookie,Origin:"http://localhost:3000","Content-Type":"application/json",
     "Idempotency-Key":key,"X-CSRF-Token":options.csrf??who.csrf},
    body:JSON.stringify({delta,reason})});
  };
  const balance=()=>db.$transaction(tx=>availableBma(tx,account.id));
  const forbidden=await lookup(advertiser);
  assert.equal(forbidden.status,403);
  assert.equal((await forbidden.json() as {error:{code:string}}).error.code,"FORBIDDEN");
  assert.equal((await lookup(staffWithoutMfa)).status,401);
  assert.equal((await lookup(pilotAdmin)).status,401);
  const incomplete=await lookup();
  assert.equal((await incomplete.json() as {data:{account:{canGrant:boolean}}}).data.account.canGrant,false);
  const blocked=await change(5);
  assert.equal(blocked.status,409);
  assert.equal((await blocked.json() as {error:{code:string}}).error.code,"INELIGIBLE_FOR_BMA_GRANT");
  await completedBusinessProfile(db,account.id);
  const complete=await lookup();
  assert.equal((await complete.json() as {data:{account:{canGrant:boolean}}}).data.account.canGrant,true);
  settings.adminMfaRequired=false;
  assert.equal((await lookup(pilotAdmin)).status,403);
  settings.adminPilotToolsUntil=new Date(Date.now()+600_000).toISOString();
  assert.equal((await lookup(staffWithoutMfa)).status,401);
  assert.equal((await lookup(pilotAdmin)).status,200);
  assert.equal((await lookup(advertiser)).status,403);
  assert.equal((await change(-1,undefined,{who:pilotAdmin})).status,403);
  assert.equal((await change(1,undefined,{who:pilotAdmin,csrf:"wrong"})).status,403);
  assert.equal((await change(1,undefined,{who:pilotAdmin,target:driver.id})).status,404);
  delete process.env.BMA_PROMOTIONAL_EXPIRY;
  assert.equal((await change(1,undefined,{who:pilotAdmin})).status,503);
  settings.adminPilotToolsUntil=new Date(Date.now()-10_000).toISOString();
  assert.equal((await lookup(pilotAdmin)).status,403);
  assert.equal((await change(1,undefined,{who:pilotAdmin})).status,403);
  settings.adminMfaRequired=true;
  assert.equal((await change(1,undefined,{csrf:"wrong"})).status,403);
  assert.equal((await change(1,undefined,{target:driver.id})).status,404);
  assert.equal((await change(0)).status,422);
  assert.equal((await change(1_000_001)).status,422);
  assert.equal((await change(-10_001)).status,422);
  assert.equal(await balance(),0n);

  const expiry=new Date(Date.now()+3_600_000);
  await db.bmaSignupCredit.create({data:{userId:account.id,credits:500,expiresAt:expiry}});
  delete process.env.BMA_PROMOTIONAL_EXPIRY;
  assert.equal((await change(250)).status,503);
  process.env.BMA_PROMOTIONAL_EXPIRY="30";
  const grantKey=randomUUID();
  const [grantA,grantB]=await Promise.all([change(250,grantKey),change(250,grantKey)]);
  assert.deepEqual([grantA.status,grantB.status].sort(),[200,201]);
  const a=await grantA.json() as {data:AdjustmentResult},b=await grantB.json() as {data:AdjustmentResult};
  type AdjustmentResult={id:string;expiresAt:string};
  assert.equal(a.data.id,b.data.id);
  assert.equal((await change(251,grantKey)).status,409);
  assert.equal(await balance(),750n);
  assert.equal(await db.auditEvent.count({where:{action:"admin.bma_adjusted",resourceId:a.data.id}}),1);
  assert.equal(await db.idempotencyRecord.count({where:{key:grantKey}}),0);
  assert.equal((await change(-500)).status,201);
  assert.equal(await balance(),250n);
  const onlyAdmin=await db.bmaAdminDeduction.findMany({where:{adjustment:{targetUserId:account.id}}});
  assert.deepEqual(onlyAdmin.map(x=>[x.sourceKind,x.sourceId,x.credits]),[["SIGNUP",account.id,500]]);
  assert.equal(await db.$transaction(tx=>availableBma(tx,account.id,new Date(expiry.getTime()+1))),250n);
  assert.equal(await db.$transaction(tx=>availableBma(tx,account.id,new Date(Date.parse(a.data.expiresAt)+1))),0n);

  const [d1,d2]=await Promise.all([change(-200),change(-200)]);
  assert.deepEqual([d1.status,d2.status].sort(),[201,409]);
  assert.equal(await balance(),50n);
  assert.ok(await db.bmaAdminDeduction.findFirst({where:{sourceKind:"ADMIN",sourceId:a.data.id,credits:200}}));
  const snapshot=await lookup();
  assert.equal(snapshot.status,200);
  assert.equal(snapshot.headers.get("cache-control"),"private, no-store");
  const {data}=await snapshot.json() as {data:{balance:string;availableBySource:object;adjustments:unknown[]}};
  assert.equal(data.balance,"50");
  assert.deepEqual(data.availableBySource,{signup:"0",referral:"0",admin:"50"});
  assert.equal(data.adjustments.length,3);
  await assert.rejects(db.bmaAdminAdjustment.update({where:{id:a.data.id},data:{delta:300}}));
  await assert.rejects(db.bmaAdminDeduction.deleteMany({where:{sourceId:a.data.id,sourceKind:"ADMIN"}}));
  settings.adminMfaRequired=false;
  settings.adminPilotToolsUntil=new Date(Date.now()+600_000).toISOString();
  process.env.BMA_ADMIN_GRANT_EXPIRY="none";
  const pilotGrant=await change(10,undefined,{who:pilotAdmin});
  assert.equal(pilotGrant.status,201);
  const {data:{id:pilotGrantId,expiresAt}}=await pilotGrant.json() as {data:{id:string;expiresAt:string|null}};
  assert.equal(expiresAt,null);
  assert.equal(await balance(),60n);
  const history=(auth=advertiser,query="")=>fetch(base+"/me/bma-transactions"+query,{headers:{Cookie:auth.cookie}});
  assert.equal((await fetch(base+"/me/bma-transactions")).status,401);
  assert.equal((await history(staff)).status,403);
  assert.equal((await history(advertiser,"?cursor=invalid")).status,400);
  const page1=await history(advertiser,"?limit=2");
  assert.equal(page1.status,200);
  assert.equal(page1.headers.get("cache-control"),"private, no-store");
  type History={data:{id:string;kind:string;amount:string}[];meta:{nextCursor:string|null}};
  const firstPage=await page1.json() as History;
  assert.ok(firstPage.meta.nextCursor);
  const secondPage=await (await history(advertiser,"?limit=3&cursor="+firstPage.meta.nextCursor)).json() as History;
  assert.equal(secondPage.meta.nextCursor,null);
  assert.equal(new Set([...firstPage.data,...secondPage.data].map(x=>x.id)).size,5);
  assert.deepEqual([...firstPage.data,...secondPage.data].map(x=>[x.kind,x.amount]),[
    ["admin_grant","10"],["admin_deduction","-200"],["admin_deduction","-500"],["admin_grant","250"],["signup","500"],
  ]);
  assert.ok(!JSON.stringify(firstPage).includes(account.id));
  const audit=await db.auditEvent.findFirstOrThrow({where:{resourceId:pilotGrantId,action:"admin.bma_adjusted"}});
  assert.equal((audit.metadata as {adminVerification:string}).adminVerification,"pilot_password");
  settings.adminMfaRequired=true;
  const limitView=await (await lookup()).json() as {data:{adjustmentLimits:{grant:number;deduct:number}}};
  assert.deepEqual(limitView.data.adjustmentLimits,{grant:1_000_000,deduct:10_000});
  const millionKey=randomUUID();
  assert.equal((await change(1_000_000,millionKey,{who:staffWithoutMfa})).status,401);
  assert.equal((await change(1_000_000,millionKey)).status,201);
  assert.equal((await change(1_000_000,millionKey)).status,200);
  assert.equal(await balance(),1_000_060n,"The upper-bound grant is applied once");
  assert.equal(await db.bmaAdminAdjustment.count({where:{targetUserId:account.id,requestKey:millionKey}}),1);
 }finally{
  if(original===undefined)delete process.env.BMA_PROMOTIONAL_EXPIRY;
  else process.env.BMA_PROMOTIONAL_EXPIRY=original;
  if(originalAdminGrantExpiry===undefined)delete process.env.BMA_ADMIN_GRANT_EXPIRY;
  else process.env.BMA_ADMIN_GRANT_EXPIRY=originalAdminGrantExpiry;
  await new Promise<void>(resolve=>server.close(()=>resolve()));
  await db.$disconnect();
 }
});

test("random six-digit account numbers are unique across roles and survive account deletion",async()=>{
 const db=new PrismaClient();
 try{
  const ids:string[]=[];
  for(let i=0;i<8;i++){
   const role=i%2===0?"DRIVER":"ADVERTISER";
   const user=await db.user.create({data:{email:`${randomUUID()}@example.invalid`,displayName:"Reservation fixture",role}});
   const code=await serializableTransaction(db,tx=>ensureBmaAccountId(tx,user.id,role,"UP","Prayagraj"));
   assert.match(code,role==="DRIVER"?/^BMA-UP-IXD-DRI-\d{6}$/:/^BMA-UP-IXD-ADV-\d{6}$/);
   ids.push(code.slice(-6));
   const reservation=await db.bmaIssuedAccountNumber.findUniqueOrThrow({where:{number:Number(code.slice(-6))}});
   assert.equal(reservation.userId,user.id);
   await db.user.delete({where:{id:user.id}});
   assert.equal(await db.bmaIssuedAccountNumber.count({where:{number:reservation.number}}),1);
   await assert.rejects(db.user.create({data:{email:`${randomUUID()}@example.invalid`,displayName:"Reuse fixture",role,bmaAccountNumber:reservation.number}}));
  }
  assert.equal(new Set(ids).size,ids.length);
  assert.ok(ids.some((id,i)=>i>0&&Number(id)!==Number(ids[i-1])+1));
 }finally{await db.$disconnect();}
});
