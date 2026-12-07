import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import test from "node:test";
import {rawMp4Duration,verifyRawPrivateVideo} from "../src/modules/campaign-slots/raw-phone-video.js";

function box(type:string,...payload:Buffer[]){
 const contents=Buffer.concat(payload);
 const header=Buffer.alloc(8);header.writeUInt32BE(contents.length+8);header.write(type,4,"ascii");
 return Buffer.concat([header,contents]);
}
function fixture(ms=9000,track="vide"){
 const mvhd=Buffer.alloc(20);mvhd.writeUInt32BE(1000,12);mvhd.writeUInt32BE(ms,16);
 const handler=Buffer.alloc(12);handler.write(track,8,"ascii");
 return Buffer.concat([box("ftyp",Buffer.from("isom\0\0\0\0isom")),box("moov",box("mvhd",mvhd),
  box("trak",box("mdia",box("hdlr",handler)))),box("mdat",Buffer.from("clip"))]);
}
test("private raw MP4 reads duration and rejects audio-only, fragmented or malformed sources",()=>{
 assert.equal(rawMp4Duration(fixture()),9000);
 assert.throws(()=>rawMp4Duration(fixture(9000,"soun")));
 assert.throws(()=>rawMp4Duration(Buffer.concat([fixture(),box("moof")])));
 assert.throws(()=>rawMp4Duration(fixture().subarray(0,-1)));
});
test("private slot approval binds the original to owner, receipt version and digest, and enforces slot length",async()=>{
 const clip=fixture(),sha256=createHash("sha256").update(clip).digest("hex");
 const receipt={assetId:"asset",sha256,version:"version"};
 const sourceKey="cloudinary/creative-source/clip.mp4";
 type Db=Parameters<typeof verifyRawPrivateVideo>[0];
 const db={mediaAsset:{findFirst:async({where}:{where:Record<string,unknown>})=>{
  assert.equal(where.businessId,"owner");
  assert.equal(where.expectedSha256,sha256);
  assert.equal(where.sourceVersionId,receipt.version);
  return {id:receipt.assetId,sourceKey,expectedBytes:clip.length};
 }}} as unknown as Db;
 const storage={readVersion:async(key:string, version:string, maxBytes:number)=>{
  assert.equal(key,sourceKey);assert.equal(version,receipt.version);assert.equal(maxBytes,clip.length);return clip;
 }};
 assert.equal((await verifyRawPrivateVideo(db,"owner",receipt,10,storage)).durationMs,9000);
 await assert.rejects(()=>verifyRawPrivateVideo(db,"owner",receipt,9,storage),/shorter than 9 seconds/);
 await assert.rejects(()=>verifyRawPrivateVideo(db,"owner",receipt,10,{readVersion:async()=>Buffer.alloc(clip.length)}),/standard MP4/);
});
