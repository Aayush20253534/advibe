import type {Prisma} from "@prisma/client";

const TTL_MS=24*60*60_000;
const BUCKET_MS=5_000;
type Position={latitude:number;longitude:number;accuracy:number;observedAt:string};
type Store=Pick<Prisma.TransactionClient,"campaignPlaybackTrailPoint">;

export function coarsePlaybackPoint(position:Position,now:Date){
 const ms=Date.parse(position.observedAt);
 if(!Number.isFinite(ms)||ms>+now||+now-ms>6_000||position.accuracy>70||position.accuracy<=0)return null;
 if(!Number.isFinite(position.latitude)||!Number.isFinite(position.longitude)||
   Math.abs(position.latitude)>90||Math.abs(position.longitude)>180)return null;
 return {bucketAt:new Date(Math.floor(ms/BUCKET_MS)*BUCKET_MS),latCell:Math.round(position.latitude*1000),lngCell:Math.round(position.longitude*1000)};
}

/** Caller holds a verified active lease for the correctly paired phone. */
export async function savePlaybackTrailPoint(tx:Store,playbackId:string,position:Position,now:Date){
 const point=coarsePlaybackPoint(position,now);
 if(!point)return;
 await tx.campaignPlaybackTrailPoint.createMany({data:[{playbackId,...point}],skipDuplicates:true});
 await tx.campaignPlaybackTrailPoint.deleteMany({where:{bucketAt:{lt:new Date(+now-TTL_MS)}}});
}

/** This is only called after the advertiser's campaign ownership is checked. */
export async function readPlaybackTrail(tx:Store,holdId:string,now:Date){
 const points=await tx.campaignPlaybackTrailPoint.findMany({where:{bucketAt:{gte:new Date(+now-TTL_MS),lte:now},
  playback:{holdId,OR:[{state:"delivered"},{confirmedPlays:{gt:0}},{state:"running",leaseExpiresAt:{gt:now}}]}},
  select:{playbackId:true,bucketAt:true,latCell:true,lngCell:true},orderBy:[{bucketAt:"desc"},{playbackId:"asc"}],take:120});
 type Point={lat:number;lng:number;time:string};
 const lastSegment=new Map<string,{segment:Point[];at:number}>();
 const segments:Point[][]=[];
 for(const row of points.reverse()){
  const prior=lastSegment.get(row.playbackId);
  const segment=prior&&+row.bucketAt-prior.at<=15_000?prior.segment:[];
  if(!segment.length)segments.push(segment);
  segment.push({lat:row.latCell/1000,lng:row.lngCell/1000,time:row.bucketAt.toISOString()});
  lastSegment.set(row.playbackId,{segment,at:+row.bucketAt});
 }
 const newest=points.at(-1)?.bucketAt;
 return {lookbackHours:24,lastSampleAt:newest?.toISOString()??null,segments};
}
