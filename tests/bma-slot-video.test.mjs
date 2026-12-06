import test from "node:test";
import assert from "node:assert/strict";
import {videoSlotError} from "../src/features/advertiser-live/slot-video.mjs";

test("valid video runtime can exactly fill each Bike Bag slot",()=>{
 for(const slot of [10,15,30]){
  assert.equal(videoSlotError(slot,slot),null);
  assert.equal(videoSlotError(slot-.001,slot),null);
  assert.match(videoSlotError(slot+.001,slot),new RegExp(slot+"-second slot"));
 }
});
test("unreadable MP4 metadata cannot be sent to storage",()=>{
 for(const duration of [NaN,Infinity,0,-1])assert.match(videoSlotError(duration,30),/could not be read/);
});
