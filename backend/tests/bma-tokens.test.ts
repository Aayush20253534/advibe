import {assessSlotBmaFunding} from "../src/modules/tokens/slot-funding.js";
import assert from "node:assert/strict";
import test from "node:test";
import {BMA_PROMOTIONAL_VALUE_PAISE,accountRegionPrefixes,bmaReferralCodeVariants,createBmaAccountId,referralCodeSchema,SIGNUP_BMA_CREDITS} from "../src/modules/tokens/account-id.js";
import {bookingTokenRate,grantInput,quoteBookingTokens,requireTokenMode} from "../src/modules/tokens/policy.js";
import {BMA_REFERRAL_RECEIVER_CREDITS,referralCredits} from "../src/modules/tokens/referral-policy.js";
import {promotionalExpiry} from "../src/modules/tokens/promo-expiry.js";
import {INDIA_REGION_GROUPS,indiaRegionCode} from "../src/modules/tokens/india-regions.js";
import {HttpError} from "../src/lib/http-error.js";

test("public BMA IDs include geography, role, and an exactly six-digit account number",()=>{
 const up=createBmaAccountId("UP","Lucknow","ADVERTISER",42);
 const bh=createBmaAccountId("BH","Patna","DRIVER",999999);
 assert.equal(up,"BMA-UP-LKO-ADV-000042");
 assert.equal(bh,"BMA-BR-PAT-DRI-999999");
 assert.equal(createBmaAccountId("DL","New Delhi","ADVERTISER",0),"BMA-DL-DEL-ADV-000000");
 assert.equal(referralCodeSchema.parse(bh.toLowerCase()),bh);
 assert.equal(createBmaAccountId("UP","Prayagraj","DRIVER",42),"BMA-UP-IXD-DRI-000042");
 assert.equal(createBmaAccountId("UP","Allahabad","DRIVER",42),"BMA-UP-IXD-DRI-000042");
 assert.equal(createBmaAccountId("TS","Hyderabad","ADVERTISER",42),"BMA-TG-HYD-ADV-000042");
 assert.equal(createBmaAccountId("GA","Old Goa","DRIVER",123),"BMA-GA-OLD_GOA-DRI-000123");
 assert.equal(new Set(Object.values(accountRegionPrefixes)).size,36);
 assert.ok(Object.values(accountRegionPrefixes).every(prefix=>/^[A-Z]{2}$/.test(prefix)));
 assert.equal(referralCodeSchema.parse("BMA-UP-LUCKNOW-ADVERTISER-000042"),"BMA-UP-LUCKNOW-ADVERTISER-000042");
 assert.equal(referralCodeSchema.safeParse("BMA-BH-PATNA-000").success,false);
 assert.equal(referralCodeSchema.safeParse("BMA-UP-LUCKNOW-0123456789ABCDEF").success,true);
 assert.equal(referralCodeSchema.safeParse("BMA-UTT-LKW-ADVERTISER-000042").success,true);
 assert.deepEqual(bmaReferralCodeVariants(up),[up,"BMA-UP-LKO-ADVERTISER-000042"]);
 assert.deepEqual(bmaReferralCodeVariants("BMA-UTT-LKW-DRIVER-000042"),["BMA-UTT-LKW-DRIVER-000042","BMA-UTT-LKW-DRI-000042","BMA-UTT-LKW-DVP-000042"]);
 assert.throws(()=>createBmaAccountId("BAD","Patna","ADVERTISER",12));
 assert.throws(()=>createBmaAccountId("BH","Patna<script>","ADVERTISER",12));
 assert.throws(()=>createBmaAccountId("BH","Patna","ADVERTISER",1000000));
});
test("operating token mode is explicit and mutually exclusive with the payment gateway",()=>{
 assert.doesNotThrow(()=>requireTokenMode("true",false));
 for(const [flag,provider] of [[undefined,false],["false",false],["TRUE",false],["true",true]] as const)
  assert.throws(()=>requireTokenMode(flag,provider),(e:unknown)=>e instanceof HttpError&&e.code==="TOKENS_DISABLED");
});
test("an admin grant requires positive bounded whole tokens and a stable reference, never money fields",()=>{
 const input={businessId:"1b126016-7f00-4bd9-aa95-cb24bf456fa2",tokens:35,reference:"Grant-ci-01",reason:"Synthetic batch reference"};
 assert.equal(grantInput.parse(input).reference,"GRANT-CI-01");
 for(const tokens of [0,-1,2.5,1_000_001,"35"])assert.equal(grantInput.safeParse({...input,tokens}).success,false);
 assert.equal(grantInput.safeParse({...input,currency:"INR"}).success,false);
 assert.equal(grantInput.safeParse({...input,reason:""}).success,false);
});
test("approved signup credits and nominal paise value are separate from manual grants",()=>{
 assert.equal(SIGNUP_BMA_CREDITS,500);
 assert.equal(BMA_PROMOTIONAL_VALUE_PAISE,100);
});

test("approved referral bands are per qualified referral, never retroactive",()=>{
 for(const [ordinal,credits] of [[1,500],[2,200],[20,200],[21,100],[50,100],[51,50],[100,50],[101,10],[1000,10]] as const)
  assert.equal(referralCredits(ordinal),credits);
 assert.equal(BMA_REFERRAL_RECEIVER_CREDITS,500);
 for(const invalid of [0,-1,1.1,NaN,Infinity,Number.MAX_SAFE_INTEGER+1])assert.throws(()=>referralCredits(invalid));
});

test("token booking uses an explicit configured quote rate and whole-unit prices",()=>{
 for(const rate of [undefined,"0","-1","1.5"," 100","100000001"])assert.throws(()=>bookingTokenRate(rate));
 assert.equal(bookingTokenRate("100"),100n);
 assert.equal(quoteBookingTokens(18700n,100n),187n);
 assert.equal(quoteBookingTokens(18701n,100n),188n);
 assert.throws(()=>quoteBookingTokens(0n,100n));
});

test("promotion expiry is explicitly opted in and measured from the immutable award",()=>{
 const awardedAt=new Date("2026-12-06T12:00:00.000Z");
 for(const invalid of [undefined,"","0","3651","1.5"," 30","NONE"])assert.equal(promotionalExpiry(invalid,awardedAt),undefined);
 assert.equal(promotionalExpiry("none",awardedAt),null);
 assert.equal(promotionalExpiry("30",awardedAt)?.toISOString(),"2027-01-05T12:00:00.000Z");
});

test("the region list includes all 28 states and 8 union territories",()=>{
 const codes=INDIA_REGION_GROUPS.flatMap(([,rows])=>rows.map(([code])=>code));
 assert.deepEqual(INDIA_REGION_GROUPS.map(([,rows])=>rows.length),[28,8]);
 assert.equal(new Set(codes).size,36);
 assert.equal(indiaRegionCode("Ladakh"),"LA");
 assert.equal(indiaRegionCode("Dadra and Nagar Haveli and Daman and Diu"),"DH");
 assert.equal(indiaRegionCode("Uttar Pradesh"),"UP");
});

test("a slot BMA funding preview only assesses exact whole-credit coverage; it cannot authorize payment",()=>{
 const insufficient=assessSlotBmaFunding(25_500n,250n);
 assert.deepEqual(insufficient,{mode:"BMA_ONLY",payable:false,bookingStatus:"SHARED_SLOT_CHECKOUT_UNAVAILABLE",
  estimatedTotalPaise:25_500,availableBma:"250",exactEstimateBma:"255",shortfallBma:"5",assessment:"INSUFFICIENT_BMA"});
 const covered=assessSlotBmaFunding(25_500n,255n);
 assert.equal(covered.assessment,"ESTIMATE_COVERED");
 assert.equal(covered.exactEstimateBma,"255");
 assert.equal(covered.shortfallBma,"0");
 assert.equal(covered.payable,false);
 const fractional=assessSlotBmaFunding(25_501n,1_000n);
 assert.equal(fractional.assessment,"NON_WHOLE_BMA_AMOUNT");
 assert.equal(fractional.exactEstimateBma,null);
 assert.equal(fractional.payable,false);
 assert.equal(assessSlotBmaFunding(0n,1000n).assessment,"ESTIMATE_NOT_POSITIVE");
 assert.throws(()=>assessSlotBmaFunding(100n,-1n),RangeError);
 assert.throws(()=>assessSlotBmaFunding(-100n,1n),RangeError);
 assert.throws(()=>assessSlotBmaFunding(BigInt(Number.MAX_SAFE_INTEGER)+1n,1n),RangeError);
});
