import assert from "node:assert/strict";
import test from "node:test";
import { campaignBmaCommitted, campaignSlotPayment } from "../src/modules/campaign-slots/checkout-state.js";

const paidAt=new Date("2026-12-07T07:00:00Z");
const expiresAt=new Date("2026-12-07T08:00:00Z");
const later=new Date("2026-12-07T09:00:00Z");
test("approved captures stay paid despite the prior review deadline",()=>{
 const decision={kind:"APPROVED",createdAt:paidAt};
 assert.equal(campaignSlotPayment({paymentCapturedAt:paidAt,expiresAt,decisions:[decision]},later).status,"PAID");
 assert.deepEqual(campaignBmaCommitted(later).OR?.[1],{paymentCapturedAt:{not:null},decisions:{some:{kind:"APPROVED"}}});
});
test("rejection or unanswered review refunds a capture without changing legacy holds",()=>{
 const decision={kind:"REJECTED",createdAt:paidAt};
 assert.equal(campaignSlotPayment({paymentCapturedAt:paidAt,expiresAt,decisions:[decision]},later).refundedAt,paidAt.toISOString());
 assert.equal(campaignSlotPayment({paymentCapturedAt:paidAt,expiresAt,decisions:[]},later).refundedAt,expiresAt.toISOString());
 assert.equal(campaignSlotPayment({paymentCapturedAt:null,expiresAt,decisions:[]},later).kind,"hold");
});
