import { createHash } from "node:crypto";
import type { Prisma } from "@prisma/client";
import { HttpError } from "../../lib/http-error.js";
import { cloudinaryStorage } from "../../integrations/cloudinary.js";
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
 const bytes=await storage.readVersion(item.sourceKey,receipt.version,item.expectedBytes);
 if(bytes.length!==item.expectedBytes||createHash("sha256").update(bytes).digest("hex")!==receipt.sha256)throw invalid();
 const durationMs=rawMp4Duration(bytes);
 if(durationMs>=slotSeconds*1000)throw new HttpError(422,"SLOT_MEDIA_TOO_LONG",`Video must be shorter than ${slotSeconds} seconds. Shorten it or choose a longer slot.`);
 return {...item,durationMs};
}
