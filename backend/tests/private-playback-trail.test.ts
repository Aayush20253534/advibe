import assert from "node:assert/strict";
import {test} from "node:test";
import {coarsePlaybackPoint} from "../src/modules/phone-pilot/playback-trail.js";

test("the private playback trail uses only recent accurate fixes and stores coarse buckets",()=>{
 const now=new Date("2026-12-07T08:55:04Z");
 const fix={latitude:25.43564,longitude:81.84643,accuracy:22,observedAt:"2026-12-07T08:55:02Z"};
 assert.deepEqual(coarsePlaybackPoint(fix,now),{latCell:25436,lngCell:81846,bucketAt:new Date("2026-12-07T08:55:00Z")});
 assert.equal(coarsePlaybackPoint({...fix,accuracy:200},now),null);
 assert.equal(coarsePlaybackPoint({...fix,observedAt:"2026-12-07T08:54:50Z"},now),null);
 assert.equal(coarsePlaybackPoint({...fix,observedAt:"2026-12-07T08:55:05Z"},now),null);
});
