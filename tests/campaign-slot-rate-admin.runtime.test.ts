import assert from "node:assert/strict";
import test from "node:test";
import {conflictingSlotRate,parseSlotRatePaise} from "../src/features/admin-live/campaign-slot-rate-values";

test("admin slot rates require positive whole rupees supplied as paise",()=>{
 for(const input of ["","0","99","105","-100","100.5","1e4","100000100","9000000000000000000000000"])
  assert.equal(parseSlotRatePaise(input),null,input);
 assert.equal(parseSlotRatePaise("100"),100);
 assert.equal(parseSlotRatePaise("1800"),1800);
 assert.equal(parseSlotRatePaise("100000000"),100000000);
});
test("admin slot pricing permits ties but refuses a higher longer-slot rate",()=>{
 const short={durationSeconds:10,pricePaise:1500} as const;
 const long={durationSeconds:30,pricePaise:"1000"} as const;
 const middle={durationSeconds:15,pricePaise:1200} as const;
 assert.equal(conflictingSlotRate([short,long],15,1600),short);
 assert.equal(conflictingSlotRate([short,long],15,900),long);
 assert.equal(conflictingSlotRate([short,long],15,1500),undefined);
 assert.equal(conflictingSlotRate([short,middle],15,1500),undefined);
 assert.equal(conflictingSlotRate([],30,10000),undefined);
});
