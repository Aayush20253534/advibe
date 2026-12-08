import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import test from "node:test";
import {assertRawMp4BikePortrait,rawMp4Duration,verifyRawPrivateVideo} from "../src/modules/campaign-slots/raw-phone-video.js";

function box(type:string,...payload:Buffer[]){
 const contents=Buffer.concat(payload);
 const header=Buffer.alloc(8);header.writeUInt32BE(contents.length+8);header.write(type,4,"ascii");
 return Buffer.concat([header,contents]);
}
function fixture(ms=9000,track="vide",width=1080,height=1920,rotated=false){
 const mvhd=Buffer.alloc(20);mvhd.writeUInt32BE(1000,12);mvhd.writeUInt32BE(ms,16);
 const handler=Buffer.alloc(12);handler.write(track,8,"ascii");
 const tkhd=Buffer.alloc(84);
 const fp=65536;
 tkhd.writeInt32BE(rotated?0:fp,40);tkhd.writeInt32BE(rotated?fp:0,44);
 tkhd.writeInt32BE(rotated?-fp:0,52);tkhd.writeInt32BE(rotated?0:fp,56);
 tkhd.writeInt32BE(0x40000000,72);
 tkhd.writeUInt32BE(width*fp,76);tkhd.writeUInt32BE(height*fp,80);
 const stsd=Buffer.alloc(8);stsd.writeUInt32BE(1,4);
 const sample=Buffer.alloc(78);sample.writeUInt16BE(width,24);sample.writeUInt16BE(height,26);
 const stream=box("minf",box("stbl",box("stsd",stsd,box("avc1",sample))));
 return Buffer.concat([box("ftyp",Buffer.from("isom\0\0\0\0isom")),box("moov",box("mvhd",mvhd),
  box("trak",box("tkhd",tkhd),box("mdia",box("hdlr",handler),stream))),box("mdat",Buffer.from("clip"))]);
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

test("private original reconciles MP4 track and codec geometry, including display rotation",()=>{
 assert.doesNotThrow(()=>assertRawMp4BikePortrait(fixture()));
 assert.doesNotThrow(()=>assertRawMp4BikePortrait(fixture(9000,"vide",1920,1080,true)));
 assert.throws(()=>assertRawMp4BikePortrait(fixture(9000,"vide",1920,1080)),/vertical 9:16/);
 assert.throws(()=>assertRawMp4BikePortrait(fixture(9000,"vide",1080,1918)),/vertical 9:16/);
 const mismatch=fixture();
 mismatch.writeUInt16BE(720,mismatch.indexOf("avc1")+4+24);
 assert.throws(()=>assertRawMp4BikePortrait(mismatch),/standard MP4/);
});
