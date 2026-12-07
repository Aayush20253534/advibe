import assert from "node:assert/strict";
import {test} from "node:test";
import {playScreenVideo} from "../src/features/driver-live/phone-playback-audio.ts";

test("live video starts with audio and leaves it on for the next loop", async () => {
  const observed=[];
  const video={muted:false,async play(){observed.push(this.muted);}};
  await playScreenVideo(video,()=>true,()=>assert.fail("sound was not blocked"));
  await playScreenVideo(video,()=>true,()=>assert.fail("sound was not blocked"));
  assert.deepEqual(observed,[false,false]);
});

test("an autoplay-policy denial falls back to muted without a second button", async()=>{
  const observed=[];
  const video={muted:false,async play(){observed.push(this.muted);if(!this.muted)throw new DOMException("Blocked","NotAllowedError");}};
  let warned=false;
  await playScreenVideo(video,()=>true,()=>{warned=true;});
  assert.equal(warned,true);
  assert.deepEqual(observed,[false,true]);
});

test("stale video never retries and other media errors surface", async()=>{
  let current=true, calls=0;
  const video={muted:false,async play(){calls++;current=false;throw new DOMException("Blocked","NotAllowedError");}};
  await playScreenVideo(video,()=>current,()=>assert.fail("the lease expired"));
  assert.equal(calls,1);
  await assert.rejects(playScreenVideo({muted:false,async play(){throw new DOMException("No decoder","NotSupportedError");}},()=>true,()=>assert.fail("not an autoplay error")),/No decoder/);
});
