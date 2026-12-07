import assert from "node:assert/strict";
import test from "node:test";
import { eligibleScreenSlot } from "../src/modules/campaign-slots/screen-window.js";

const snapshot = {startDate:"2026-12-07",endDate:"2026-12-11",weekdays:[1,3,5],
 durationSeconds:15,estimate:{slotsPerDay:5,unitPricePaise:2500}};
const day = new Date("2026-12-07T12:00:00+05:30");

test("uses the campaign's approved duration, rate, and selected IST days",()=>{
 const slot=eligibleScreenSlot(snapshot,day,0,0,12_000);
 assert.equal(slot?.slotMs,15_000);
 assert.equal(slot?.pricePaise,2500);
 assert.equal(slot?.istDay,"2026-12-07");
 assert.equal(eligibleScreenSlot(snapshot,new Date("2026-12-08T12:00:00+05:30"),0,0,12_000),null);
 assert.equal(eligibleScreenSlot(snapshot,new Date("2026-12-07T08:59:59+05:30"),0,0,12_000),null);
 assert.equal(eligibleScreenSlot(snapshot,new Date("2026-12-07T20:59:50+05:30"),0,0,12_000),null);
});
test("blocks a long creative, exhausted campaign quota, or exhausted screen airtime",()=>{
 assert.equal(eligibleScreenSlot(snapshot,day,0,0,15_001),null);
 assert.equal(eligibleScreenSlot(snapshot,day,5,0,12_000),null);
 assert.equal(eligibleScreenSlot(snapshot,day,0,35_990,12_000),null);
 assert.ok(eligibleScreenSlot(snapshot,day,4,35_985,15_000));
});
