import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import test from "node:test";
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
  assert.match(bmaAccountCode,/^BMA-UTT-LKW-ADV-\d{6}$/);
  assert.equal((await db.user.findUniqueOrThrow({where:{id:referrer.id}})).bmaLegacyReferralCode,legacy);
  // Existing stored long-role IDs must resolve through their short public presentation.
  await db.user.update({where:{id:referrer.id},data:{bmaAccountCode:bmaAccountCode.replace("-ADV-","-ADVERTISER-")}});
  assert.equal(await issue(),bmaAccountCode);

  const produce=(code:string)=>db.user.create({data:{email:email("referred"),displayName:"Synthetic referred account",role:"ADVERTISER",
   status:"ACTIVE",bmaRequestedReferralCode:code,emailVerifiedAt:new Date(),advertiserKycStatus:"APPROVED",
   advertiserKycApprovedAt:new Date(),advertiserApprovalBasis:"DOCUMENT_RECEIPT"}});
  const a=await produce(bmaAccountCode),b=await produce(legacy);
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
