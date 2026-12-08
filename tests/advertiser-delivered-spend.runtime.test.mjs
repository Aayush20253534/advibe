import assert from "node:assert/strict";
import {test} from "node:test";
import {deliveredSpendHundredths,formatBmaHundredths} from "../src/features/advertiser-live/delivered-spend.ts";

test("delivered spend follows confirmed seconds, including fractional slots",()=>{
 const sample={paidBma:"1000",bookedSlots:10,durationSeconds:10,airtimeMs:12000};
 assert.equal(deliveredSpendHundredths(sample),12000n);
 assert.equal(formatBmaHundredths(deliveredSpendHundredths(sample)),"120 BMA");
 assert.equal(deliveredSpendHundredths({...sample,paidBma:"135",bookedSlots:1,durationSeconds:15,airtimeMs:4000}),3600n);
 assert.equal(formatBmaHundredths(deliveredSpendHundredths({...sample,paidBma:"5400",bookedSlots:40,durationSeconds:15,airtimeMs:92000})),"828 BMA");
});

test("delivered spend starts at zero, never exceeds checkout and respects integer precision",()=>{
 const sample={paidBma:"9007199254740993",bookedSlots:3,durationSeconds:10,airtimeMs:10000};
 assert.equal(deliveredSpendHundredths(sample),300239975158033100n);
 assert.equal(deliveredSpendHundredths({...sample,airtimeMs:0}),0n);
 assert.equal(deliveredSpendHundredths({...sample,airtimeMs:34000}),900719925474099300n);
 assert.equal(formatBmaHundredths(12001n),"120.01 BMA");
 assert.equal(formatBmaHundredths(12010n),"120.1 BMA");
});

test("invalid or absent booking inputs are unavailable, not reported as zero spend",()=>{
 const sample={paidBma:"500",bookedSlots:5,durationSeconds:10,airtimeMs:4000};
 for(const bad of [{bookedSlots:0},{durationSeconds:0},{airtimeMs:-1},{airtimeMs:NaN},{paidBma:"₹500"}]){
  assert.equal(deliveredSpendHundredths({...sample,...bad}),null);
 }
 assert.equal(formatBmaHundredths(null),"Unavailable");
});
