import assert from "node:assert/strict";
import test from "node:test";
import { HttpError } from "../src/lib/http-error.js";
import { assertSlotCreativeDuration,enforceSlotWindow } from "../src/modules/campaigns/slot-creative.js";

const asset={state:"READY",mimeType:"video/mp4",processedMimeType:"video/mp4",durationMs:10000};
const bike={placement:"BIKE_REAR",asset};
const rejects=(fn:()=>void,code:string)=>assert.throws(fn,(error:unknown)=>error instanceof HttpError&&error.code===code);

test("Bike Bag slots reject verified videos at or above their duration",()=>{
 for(const slot of [10,15,30] as const){
  assert.doesNotThrow(()=>assertSlotCreativeDuration(slot,{...bike,asset:{...asset,durationMs:slot*1000-1}}));
  rejects(()=>assertSlotCreativeDuration(slot,{...bike,asset:{...asset,durationMs:slot*1000}}),"SLOT_MEDIA_TOO_LONG");
  rejects(()=>assertSlotCreativeDuration(slot,{...bike,asset:{...asset,durationMs:slot*1000+1}}),"SLOT_MEDIA_TOO_LONG");
 }
});
test("duration checks fail closed on missing, unready or mismatched video metadata",()=>{
 rejects(()=>assertSlotCreativeDuration(10,{...bike,asset:null}),"SLOT_MEDIA_UNVERIFIED");
 rejects(()=>assertSlotCreativeDuration(10,{...bike,asset:{...asset,state:"PROCESSING"}}),"SLOT_MEDIA_UNVERIFIED");
 for(const durationMs of [null,NaN,Infinity,0,-5,9999.5])
  rejects(()=>assertSlotCreativeDuration(10,{...bike,asset:{...asset,durationMs}}),"SLOT_MEDIA_DURATION_UNKNOWN");
 rejects(()=>assertSlotCreativeDuration(10,{...bike,asset:{...asset,processedMimeType:"image/png"}}),"SLOT_MEDIA_DURATION_UNKNOWN");
});
test("historical slotless drafts and still imagery retain existing behavior",()=>{
 assert.doesNotThrow(()=>assertSlotCreativeDuration(undefined,{placement:"CAR_INTERIOR",asset:null}));
 assert.doesNotThrow(()=>assertSlotCreativeDuration(15,{...bike,asset:{...asset,mimeType:"image/jpeg",processedMimeType:"image/png",durationMs:null}}));
 rejects(()=>assertSlotCreativeDuration(10,{...bike,placement:"CAR_INTERIOR"}),"SLOT_FORMAT_INVALID");
});

test("slot campaigns must use the offered twelve-hour delivery window",()=>{
 assert.deepEqual(enforceSlotWindow(15),{start:"09:00",end:"21:00"});
 assert.deepEqual(enforceSlotWindow(30,{start:"09:00",end:"21:00"}),{start:"09:00",end:"21:00"});
 rejects(()=>enforceSlotWindow(10,{start:"08:00",end:"21:00"}),"SLOT_WINDOW_INVALID");
 assert.deepEqual(enforceSlotWindow(undefined,{start:"08:00",end:"21:00"}),{start:"08:00",end:"21:00"});
});
