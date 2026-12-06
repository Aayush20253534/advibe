import test from "node:test";
import assert from "node:assert/strict";
import {videoSlotError} from "../src/features/advertiser-live/slot-video.mjs";

test("video runtime must be strictly shorter than each Bike Bag slot",()=>{
 for(const slot of [10,15,30]){
  assert.match(videoSlotError(slot,slot),new RegExp("shorter than "+slot+" seconds"));
  assert.equal(videoSlotError(slot-.001,slot),null);
  assert.match(videoSlotError(slot+.001,slot),new RegExp("shorter than "+slot+" seconds"));
 }
});
test("unreadable MP4 metadata cannot be sent to storage",()=>{
 for(const duration of [NaN,Infinity,0,-1])assert.match(videoSlotError(duration,30),/could not be read/);
});
