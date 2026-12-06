import assert from "node:assert/strict";
import test from "node:test";
import {BMA_PROMOTIONAL_VALUE_PAISE,createBmaAccountId,referralCodeSchema,SIGNUP_BMA_CREDITS} from "../src/modules/tokens/account-id.js";
import {bookingTokenRate,grantInput,quoteBookingTokens,requireTokenMode} from "../src/modules/tokens/policy.js";
import {referralCredits} from "../src/modules/tokens/referral-policy.js";
import {promotionalExpiry} from "../src/modules/tokens/promo-expiry.js";
import {HttpError} from "../src/lib/http-error.js";

test("public BMA account and referral code has the requested geography and a random suffix",()=>{
 const up=createBmaAccountId("UP","Prayagraj");
 const bh=createBmaAccountId("BH","Patna");
 assert.match(up,/^BMA-UP-PRAYAGRAJ-[A-F0-9]{16}$/);
 assert.match(bh,/^BMA-BH-PATNA-[A-F0-9]{16}$/);
 assert.notEqual(up,createBmaAccountId("UP","Prayagraj"));
 assert.match(createBmaAccountId("DL","New Delhi"),/^BMA-DL-NEW_DELHI-[A-F0-9]{16}$/);
 assert.equal(referralCodeSchema.parse(bh.toLowerCase()),bh);
 assert.equal(referralCodeSchema.safeParse("BMA-BH-PATNA-000").success,false);
 assert.throws(()=>createBmaAccountId("BAD","Patna"));
 assert.throws(()=>createBmaAccountId("BH","Patna<script>"));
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
 for(const [ordinal,credits] of [[1,100],[10,100],[11,50],[20,50],[100,50],[101,10],[1000,10]] as const)
  assert.equal(referralCredits(ordinal),credits);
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
