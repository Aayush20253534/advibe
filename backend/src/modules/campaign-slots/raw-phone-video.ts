import { createHash } from "node:crypto";
import type { Prisma } from "@prisma/client";
import { HttpError } from "../../lib/http-error.js";
import { cloudinaryStorage } from "../../integrations/cloudinary.js";
import { assertBikePortrait } from "../campaigns/slot-creative.js";
import { sniffMime } from "../creatives/schemas.js";
import type { PendingCreativeReceipt } from "../campaigns/pending-creative.js";

export const rawPhoneVideoEnabled=()=>process.env.CAMPAIGN_SLOT_RAW_PHONE_ENABLED==="true"&&
 process.env.CAMPAIGN_SLOT_REAL_BMA_ENABLED==="true"&&process.env.PHONE_PILOT_MODE==="live";
const bytesLimit=20*1024*1024;
const invalid=()=>new HttpError(422,"RAW_PHONE_VIDEO_INVALID","Upload a standard MP4 with a verifiable duration.");
type Box={type:string;start:number;end:number};
function boxes(buffer:Buffer,start:number,end:number):Box[]{
 const result:Box[]=[];
 while(start<end){
  if(end-start<8||result.length>=512)throw invalid();
  let size=buffer.readUInt32BE(start);
  const type=buffer.toString("ascii",start+4,start+8);
  const wide=size===1;
  const header=wide?16:8;
  if(end-start<header)throw invalid();
  if(wide){
   const bytes=buffer.readBigUInt64BE(start+8);
   if(bytes>BigInt(end-start))throw invalid();
   size=Number(bytes);
  }else if(size===0)size=end-start;
  if(size<header||start+size>end)throw invalid();
  result.push({type,start:start+header,end:start+size});start+=size;
 }
 return result;
}
export function rawMp4Duration(buffer:Buffer){
 if(buffer.length>bytesLimit||sniffMime(buffer)!=="video/mp4")throw invalid();
 const top=boxes(buffer,0,buffer.length);
 if(top.some(b=>b.type==="moof")||!top.some(b=>b.type==="mdat"&&b.end>b.start))throw invalid();
 const movie=top.find(b=>b.type==="moov");
 if(!movie)throw invalid();
 const children=boxes(buffer,movie.start,movie.end),header=children.find(b=>b.type==="mvhd");
 const hasVideo=children.filter(b=>b.type==="trak").some(track=>{
  const media=boxes(buffer,track.start,track.end).find(b=>b.type==="mdia");
  if(!media)return false;
  const handler=boxes(buffer,media.start,media.end).find(b=>b.type==="hdlr");
  return !!handler&&handler.end-handler.start>=12&&buffer.toString("ascii",handler.start+8,handler.start+12)==="vide";
 });
 if(!header||!hasVideo)throw invalid();
 const version=buffer[header.start];
 if((version!==0&&version!==1)||header.end-header.start<(version===1?32:20))throw invalid();
 const scale=buffer.readUInt32BE(header.start+(version===1?20:12));
 const duration=version===1?Number(buffer.readBigUInt64BE(header.start+24)):buffer.readUInt32BE(header.start+16);
 const ms=Math.ceil(duration*1000/scale);
 if(!Number.isSafeInteger(ms)||ms<1)throw invalid();
 return ms;
}
/** Use display geometry from the original, digest-bound MP4, not upload-client fields. */
export function assertRawMp4BikePortrait(buffer:Buffer){
 const one=(parent:Box,type:string)=>{
  const found=boxes(buffer,parent.start,parent.end).filter(x=>x.type===type);
  if(found.length!==1)throw invalid();
  return found[0]!;
 };
 const movie=one({type:"root",start:0,end:buffer.length},"moov");
 const video=boxes(buffer,movie.start,movie.end).filter(track=>{
  if(track.type!=="trak")return false;
  const handler=one(one(track,"mdia"),"hdlr");
  return handler.end-handler.start>=12&&buffer.toString("ascii",handler.start+8,handler.start+12)==="vide";
 });
 if(video.length!==1)throw invalid();
 const track=video[0]!,tkhd=one(track,"tkhd");
 const version=buffer[tkhd.start],offset=version===0?40:version===1?52:-1;
 if(offset<0||tkhd.end-tkhd.start<offset+44)throw invalid();
 const m=tkhd.start+offset,fp=65536;
 const [a,b,u,c,d,v,,,w]=Array.from({length:9},(_,n)=>buffer.readInt32BE(m+n*4));
 if(u!==0||v!==0||w!==0x40000000)throw invalid();
 const normal=b===0&&c===0&& (a===fp&&d===fp||a===-fp&&d===-fp);
 const sideways=a===0&&d===0&&(b===fp&&c===-fp||b===-fp&&c===fp);
 if(!normal&&!sideways)throw invalid();
 const table=one(one(one(one(track,"mdia"),"minf"),"stbl"),"stsd");
 if(table.end-table.start<8||buffer.readUInt32BE(table.start+4)!==1)throw invalid();
 const samples=boxes(buffer,table.start+8,table.end);
 if(samples.length!==1||!["avc1","avc3","hvc1","hev1","av01","vp09","mp4v"].includes(samples[0]!.type))throw invalid();
 const sample=samples[0]!;
 if(sample.end-sample.start<78)throw invalid();
 const width=buffer.readUInt16BE(sample.start+24),height=buffer.readUInt16BE(sample.start+26);
 // Reject clean aperture and non-square pixels rather than guessing how an Android decoder will size them.
 const extensions=boxes(buffer,sample.start+78,sample.end),aspect=extensions.filter(x=>x.type==="pasp");
 if(extensions.some(x=>x.type==="clap")||aspect.length>1||aspect.some(x=>x.end-x.start!==8||
    buffer.readUInt32BE(x.start)===0||buffer.readUInt32BE(x.start)!==buffer.readUInt32BE(x.start+4)))throw invalid();
 if(buffer.readUInt32BE(m+36)!==width*fp||buffer.readUInt32BE(m+40)!==height*fp)throw invalid();
 assertBikePortrait(sideways?height:width,sideways?width:height);
}
export async function rawPrivateAsset(db:Pick<Prisma.TransactionClient,"mediaAsset">,businessId:string,receipt:PendingCreativeReceipt){
 const item=await db.mediaAsset.findFirst({where:{id:receipt.assetId,businessId,mimeType:"video/mp4",
  state:{in:["UPLOADED","PROCESSING","READY"]},sourceVersionId:receipt.version,expectedSha256:receipt.sha256,
  sourceKey:{startsWith:"cloudinary/creative-source/"},expectedBytes:{lte:bytesLimit},uploadedAt:{not:null}},
  select:{id:true,sourceKey:true,expectedBytes:true}});
 if(!item)throw invalid();
 return item;
}
export async function verifyRawPrivateVideo(db:Pick<Prisma.TransactionClient,"mediaAsset">,businessId:string,receipt:PendingCreativeReceipt,
 slotSeconds:number,storage:Pick<ReturnType<typeof cloudinaryStorage>,"readVersion">=cloudinaryStorage()){
 const item=await rawPrivateAsset(db,businessId,receipt);
 const deadline=AbortSignal.timeout(12_000);
 let bytes:Buffer;
 try{bytes=await storage.readVersion(item.sourceKey,receipt.version,item.expectedBytes,deadline);}
 catch(error){
  if(deadline.aborted)throw new HttpError(503,"BIKE_MEDIA_CHECK_RETRY","Video verification timed out. Try again.");
  throw error;
 }
 if(bytes.length!==item.expectedBytes||createHash("sha256").update(bytes).digest("hex")!==receipt.sha256)throw invalid();
 const durationMs=rawMp4Duration(bytes);
 if(durationMs>=slotSeconds*1000)throw new HttpError(422,"SLOT_MEDIA_TOO_LONG",`Video must be shorter than ${slotSeconds} seconds. Shorten it or choose a longer slot.`);
 assertRawMp4BikePortrait(bytes);
 return {...item,durationMs};
}
