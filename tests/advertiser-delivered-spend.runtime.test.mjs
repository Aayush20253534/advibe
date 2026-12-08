import assert from "node:assert/strict";
import {test} from "node:test";
import {dashboardTotalSpendPaise,deliveredSpendPaise,formatSpendRupees} from "../src/features/advertiser-live/delivered-spend.ts";

test("delivered spend follows confirmed seconds, including fractional slots",()=>{
 const sample={paidBma:"1000",bookedSlots:10,durationSeconds:10,airtimeMs:12000};
 assert.equal(deliveredSpendPaise(sample),12000n);
 assert.equal(formatSpendRupees(deliveredSpendPaise(sample)),"₹120.00");
 assert.equal(deliveredSpendPaise({...sample,paidBma:"135",bookedSlots:1,durationSeconds:15,airtimeMs:4000}),3600n);
 assert.equal(formatSpendRupees(deliveredSpendPaise({...sample,paidBma:"5400",bookedSlots:40,durationSeconds:15,airtimeMs:92000})),"₹828.00");
});

test("delivered spend starts at zero, never exceeds checkout and respects integer precision",()=>{
 const sample={paidBma:"9007199254740993",bookedSlots:3,durationSeconds:10,airtimeMs:10000};
 assert.equal(deliveredSpendPaise(sample),300239975158033100n);
 assert.equal(deliveredSpendPaise({...sample,airtimeMs:0}),0n);
 assert.equal(formatSpendRupees(0n),"₹0.00");
 assert.equal(deliveredSpendPaise({...sample,airtimeMs:34000}),900719925474099300n);
 assert.equal(formatSpendRupees(12001n),"₹120.01");
 assert.equal(formatSpendRupees(12010n),"₹120.10");
});

test("invalid or absent booking inputs are unavailable, not reported as zero spend",()=>{
 const sample={paidBma:"500",bookedSlots:5,durationSeconds:10,airtimeMs:4000};
 for(const bad of [{bookedSlots:0},{durationSeconds:0},{airtimeMs:-1},{airtimeMs:NaN},{paidBma:"₹500"}]){
  assert.equal(deliveredSpendPaise({...sample,...bad}),null);
 }
 assert.equal(formatSpendRupees(null),"Unavailable");
});

test("Dashboard presents one exact total or no number if either component is missing",()=>{
 assert.equal(formatSpendRupees(dashboardTotalSpendPaise("125000","82800")),"₹2,078.00");
 assert.equal(formatSpendRupees(dashboardTotalSpendPaise("0","42800")),"₹428.00");
 assert.equal(formatSpendRupees(dashboardTotalSpendPaise("0","0")),"₹0.00");
 assert.equal(formatSpendRupees(dashboardTotalSpendPaise("-125","0")),"−₹1.25");
 assert.equal(dashboardTotalSpendPaise("125000",null),null);
 assert.equal(dashboardTotalSpendPaise(null,"82800"),null);
 assert.equal(dashboardTotalSpendPaise("abc","82800"),null);
 assert.equal(dashboardTotalSpendPaise("425","-1"),null);
});
