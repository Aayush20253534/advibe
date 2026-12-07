import assert from "node:assert/strict";
import test from "node:test";
import { repeatCountForAirtime,eligibleScreenSlot } from "../src/modules/campaign-slots/screen-window.js";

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

test("continuous playback spends booked seconds without inventing partial plays",()=>{
 assert.equal(repeatCountForAirtime(10*8_000,90_000,4_000),20);
 assert.equal(repeatCountForAirtime(15_000,90_000,4_000),3);
 assert.equal(repeatCountForAirtime(150_000-10*3963,120_000,3963),20); // remaining airtime can use another block
 assert.equal(repeatCountForAirtime(150_000-30*3963,90_000,3963),7);
 assert.equal(repeatCountForAirtime(3_000,90_000,4_000),0);
 assert.equal(repeatCountForAirtime(80_000,30_000,4_000),7);
 assert.equal(repeatCountForAirtime(80_000,90_000,0),0);
});
