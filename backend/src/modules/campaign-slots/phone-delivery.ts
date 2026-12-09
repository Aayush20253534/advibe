import { randomUUID } from "node:crypto";
import { Prisma, type PhonePilotDevice } from "@prisma/client";
import { HttpError } from "../../lib/http-error.js";
import { createCreativeStorage, type PrivateCreativeStorage } from "../creatives/storage.js";
import { LIVE_PHONE_LOCATION_TTL_MS } from "../phone-pilot/dispatch.js";
import { eligibleScreenSlot,repeatCountForAirtime } from "./screen-window.js";
import { cloudinaryStorage } from "../../integrations/cloudinary.js";
import {rawPhoneVideoEnabled,rawPrivateAsset} from "./raw-phone-video.js";

type Tx=Prisma.TransactionClient;
const receipt={kind:"APPROVED",playbackSha256:{not:null},OR:[{playbackCreativeId:{not:null}},{playbackSourceAssetId:{not:null}}]} satisfies Prisma.CampaignBmaHoldDecisionWhereInput;
const refunded={none:{kind:{in:["REJECTED","CANCELLED"]}}} satisfies Prisma.CampaignBmaHoldDecisionListRelationFilter;
const noLongerValid=()=>new HttpError(409,"CAMPAIGN_PLAYBACK_INVALID","This campaign playback is no longer authorized.");
const continuousEnabled=()=>process.env.CAMPAIGN_SLOT_CONTINUOUS_ENABLED==="true";
const MIN_CLIP_MS=500;
const MAX_BLOCK_MS=90_000;
const NEXT_START_GRACE_MS=6_000;
const NEXT_RECEIPT_GRACE_MS=15_000;
export const liveCampaignPhoneEnabled=()=>process.env.CAMPAIGN_SLOT_REAL_BMA_ENABLED==="true"&&process.env.PHONE_PILOT_MODE==="live";

async function currentAsset(tx:Tx,businessId:string,creativeId:string,sha:string){
 return tx.creative.findFirst({where:{id:creativeId,ownerBusinessId:businessId,approval:"APPROVED",placement:"BIKE_REAR",
  asset:{state:"READY",processedSha256:sha,processedVersionId:{not:null},processedKey:{not:null},durationMs:{gt:0}}},
  select:{asset:{select:{processedKey:true,processedVersionId:true,durationMs:true}}}});
}
const campaignFilter=(device:PhonePilotDevice)=>({
 businessId:device.businessId,paymentCapturedAt:{not:null},
 snapshot:{path:["areaId"],equals:device.areaId!},
 decisions:{...refunded,some:receipt},
 business:{archivedAt:null,owner:{role:"ADVERTISER",status:"ACTIVE",emailVerifiedAt:{not:null},advertiserKycStatus:"APPROVED",advertiserKycApprovedAt:{not:null}}},
 campaign:{status:{notIn:["CANCELLED","REJECTED","CHANGES_REQUESTED"]}},
}) satisfies Prisma.CampaignBmaHoldWhereInput;
const planSelect={id:true,snapshot:true,actorUserId:true,business:{select:{ownerUserId:true}},decisions:{where:receipt,select:{playbackCreativeId:true,playbackSha256:true,playbackSourceAssetId:true,playbackSourceVersion:true,playbackDurationMs:true},take:1}} satisfies Prisma.CampaignBmaHoldSelect;
type Plan=Prisma.CampaignBmaHoldGetPayload<{select:typeof planSelect}>;
async function sign(tx:Tx,hold:Plan,device:PhonePilotDevice,storage?:Pick<PrivateCreativeStorage,"signedGet">){
 const consent=hold.decisions[0];
 if(hold.business.ownerUserId!==hold.actorUserId||!consent?.playbackSha256)return null;
 if(rawPhoneVideoEnabled()&&consent.playbackSourceAssetId&&consent.playbackSourceVersion&&consent.playbackDurationMs){
  const item=await rawPrivateAsset(tx,device.businessId,{assetId:consent.playbackSourceAssetId,
   version:consent.playbackSourceVersion,sha256:consent.playbackSha256});
  const url=await cloudinaryStorage().signedInlineGet(item.sourceKey,consent.playbackSourceVersion,continuousEnabled()?120:60);
  return {url,durationMs:consent.playbackDurationMs,rawVideo:true};
 }
 if(!consent.playbackCreativeId)return null;
 const media=await currentAsset(tx,device.businessId,consent.playbackCreativeId,consent.playbackSha256);
 if(!media?.asset.processedKey||!media.asset.processedVersionId||!media.asset.durationMs)return null;
 const url=await (storage??createCreativeStorage()).signedGet(media.asset.processedKey,media.asset.processedVersionId);
 const parsed=new URL(url);
 if(parsed.protocol!=="https:"||parsed.username||parsed.password)return null;
 return {url,durationMs:media.asset.durationMs,rawVideo:false};
}
function screenReady(device:PhonePilotDevice,now:Date){
 return !!device.tokenHash&&!!device.areaId&&!!device.playerLockedAt&&!device.removedAt&&
 device.locationState==="inside"&&!!device.lastCheckInAt&&+device.lastCheckInAt<=+now&&
 +now- +device.lastCheckInAt<=LIVE_PHONE_LOCATION_TTL_MS;
}
export async function stopCampaignPhonePlayback(tx:Tx,deviceId:string){
 await tx.campaignSlotPlayback.updateMany({where:{deviceId,state:{in:["running","queued"]}},data:{state:"failed"}});
}

type Window=NonNullable<ReturnType<typeof eligibleScreenSlot>>;
type Offer={hold:Plan;slot:Window;durationMs:number;remainingMs:number;maxBlockMs:number;lastTurn:Date|null};
const indiaDay=(now:Date)=>new Date(+now+330*60_000).toISOString().slice(0,10);
async function screenUse(tx:Tx,device:PhonePilotDevice,istDay:string){
 const used=await tx.$queryRaw<Array<{ms:bigint}>>`SELECT COALESCE(SUM(
  CASE WHEN "targetPlays" IS NULL THEN EXTRACT(EPOCH FROM ("slotUntil"-"startedAt"))*1000
       WHEN "partialPlayMs" IS NOT NULL THEN CASE WHEN state='delivered' THEN "partialPlayMs" ELSE 0 END
       ELSE "confirmedPlays"*"clipDurationMs" END),0)::bigint AS ms
  FROM "CampaignSlotPlayback" WHERE "deviceId"=${device.id}::uuid AND "istDay"=${istDay}`;
 return Number(used[0]?.ms??0n);
}
/** Only rotate among existing authorized paid offers, never across another business's private inventory. */
async function repeatOffers(tx:Tx,device:PhonePilotDevice,now:Date,exclude?:string,partialCapable=false){
 const istDay=indiaDay(now);
 const plans=await tx.campaignBmaHold.findMany({where:{...campaignFilter(device),...(exclude?{id:{not:exclude}}:{}),AND:[
  {snapshot:{path:["startDate"],lte:istDay}},{snapshot:{path:["endDate"],gte:istDay}},
 ]},select:planSelect,orderBy:[{createdAt:"asc"},{id:"asc"}],take:24});
 if(!plans.length)return [];
 const usedMs=await screenUse(tx,device,istDay);
 const aggregate=await tx.$queryRaw<Array<{holdId:string;legacy:bigint;repeatMs:bigint;lastTurn:Date|null}>>(Prisma.sql`
  SELECT "holdId",COUNT(*) FILTER(WHERE "targetPlays" IS NULL AND state IN ('running','delivered')) AS legacy,
   COALESCE(SUM(
     CASE WHEN "partialPlayMs" IS NOT NULL THEN CASE WHEN state='delivered' OR state IN ('running','queued') AND "leaseExpiresAt">${now} THEN "partialPlayMs" ELSE 0 END
     ELSE (CASE WHEN state IN ('running','queued') AND "leaseExpiresAt">${now} THEN "targetPlays" ELSE "confirmedPlays" END)*"clipDurationMs" END
   ),0)::bigint AS "repeatMs",
   MAX("startedAt") FILTER(WHERE "deviceId"=${device.id}::uuid AND state<>'queued'
    AND NOT (state='failed' AND "predecessorId" IS NOT NULL AND "deliveredAt" IS NULL)) AS "lastTurn"
  FROM "CampaignSlotPlayback" WHERE "istDay"=${istDay} AND "holdId" IN (${Prisma.join(plans.map(plan=>Prisma.sql`${plan.id}::uuid`))})
  GROUP BY "holdId"`);
 const byHold=new Map(aggregate.map(row=>[row.holdId,row]));
 const ids=plans.flatMap(p=>p.decisions[0]?.playbackCreativeId?[p.decisions[0].playbackCreativeId]:[]);
 const creatives=ids.length?await tx.creative.findMany({where:{id:{in:ids},ownerBusinessId:device.businessId,
  approval:"APPROVED",placement:"BIKE_REAR",asset:{state:"READY",processedVersionId:{not:null},processedKey:{not:null},durationMs:{gt:0}}},
  select:{id:true,asset:{select:{durationMs:true,processedSha256:true}}}}):[];
 const byCreative=new Map(creatives.map(creative=>[creative.id,creative.asset]));
 const offers:Offer[]=[];
 for(const hold of plans){
  const receipt=hold.decisions[0];
  if(!receipt?.playbackSha256||hold.business.ownerUserId!==hold.actorUserId)continue;
  const original=rawPhoneVideoEnabled()&&receipt.playbackSourceAssetId&&receipt.playbackSourceVersion?receipt.playbackDurationMs:null;
  const creative=receipt.playbackCreativeId?byCreative.get(receipt.playbackCreativeId):null;
  const durationMs=original??(creative?.processedSha256===receipt.playbackSha256?creative?.durationMs:null);
  if(!durationMs||durationMs<MIN_CLIP_MS)continue;
  const row=byHold.get(hold.id), legacy=Number(row?.legacy??0n);
  const slot=eligibleScreenSlot(hold.snapshot,now,original?0:legacy,Math.ceil(usedMs/1000),durationMs);
  if(!slot)continue;
  const remainingMs=slot.slotsPerDay*slot.slotMs-legacy*Math.min(slot.slotMs,original??slot.slotMs)-Number(row?.repeatMs??0n);
  const maxBlockMs=Math.min(original?MAX_BLOCK_MS:40_000,36_000_000-usedMs);
  const span=Math.min(maxBlockMs,+slot.windowEndsAt- +now-5000);
  if(!repeatCountForAirtime(remainingMs,span,durationMs)&&!(partialCapable&&remainingMs>0&&remainingMs<durationMs&&remainingMs<=span))continue;
  offers.push({hold,slot,durationMs,remainingMs,maxBlockMs,lastTurn:row?.lastTurn??null});
 }
 // Never-served campaigns take their first turn. Thereafter the least recently served goes next.
 return offers.sort((a,b)=>(a.lastTurn?.getTime()??0)-(b.lastTurn?.getTime()??0));
}
// A live screen claims a slice of the shared airtime, not the whole remainder.
 // Unavailable or stale screens are never counted, and there is no permanent per-screen quota.
export function spreadTurnSize(plays:number,readyScreens:number,eligibleCampaigns:number){
 if(plays<1)return 0;
 return eligibleCampaigns>1?1:Math.max(1,Math.ceil(plays/Math.max(1,readyScreens)));
}
async function readyScreenCount(tx:Tx,device:PhonePilotDevice,now:Date){
 return tx.phonePilotDevice.count({where:{businessId:device.businessId,areaId:device.areaId,
  removedAt:null,tokenHash:{not:null},playerLockedAt:{not:null},locationState:"inside",
  lastCheckInAt:{gte:new Date(+now-LIVE_PHONE_LOCATION_TTL_MS),lte:now}}});
}
async function newRepeatLease(tx:Tx,device:PhonePilotDevice,now:Date,storage:Pick<PrivateCreativeStorage,"signedGet">|undefined,clock:()=>Date,partialCapable:boolean){
 const offers=await repeatOffers(tx,device,now,undefined,partialCapable);
 const readyScreens=offers.length?await readyScreenCount(tx,device,now):0;
 for(const offer of offers){
  const media=await sign(tx,offer.hold,device,storage);
  if(!media||media.durationMs!==offer.durationMs)continue;
  const startedAt=clock();
  if(!screenReady(device,startedAt)||indiaDay(startedAt)!==offer.slot.istDay)continue;
  const span=Math.min(offer.maxBlockMs,+offer.slot.windowEndsAt- +startedAt-5000);
  const count=repeatCountForAirtime(offer.remainingMs,span,offer.durationMs);
  const partialPlayMs=partialCapable&&count===0&&offer.remainingMs>0&&offer.remainingMs<offer.durationMs&&offer.remainingMs<=span?offer.remainingMs:null;
  if(count<1&&partialPlayMs===null)continue;
  const targetPlays=partialPlayMs!==null?1:spreadTurnSize(count,readyScreens,offers.length);
  const slotUntil=new Date(+startedAt+(partialPlayMs??targetPlays*offer.durationMs));
  const leaseExpiresAt=new Date(Math.min(+offer.slot.windowEndsAt,+slotUntil+8000));
  const play=await tx.campaignSlotPlayback.create({data:{id:randomUUID(),holdId:offer.hold.id,deviceId:device.id,driverUserId:device.driverUserId,istDay:offer.slot.istDay,
   state:"running",startedAt,slotUntil,leaseExpiresAt,targetPlays,clipDurationMs:offer.durationMs,partialPlayMs}});
  await tx.phonePilotDevice.update({where:{id:device.id},data:{lastAssignedAt:startedAt}});
  return {id:play.id,orderId:offer.hold.id,expiresAt:leaseExpiresAt.toISOString(),slotMs:offer.slot.slotMs,targetPlays,confirmedPlays:0,...(partialPlayMs===null?{}:{partialPlayMs}),...media};
 }
 return null;
}

/** Caller holds the existing private area advisory lock. */
/** Refresh permission for a lease this phone already received. Do not wait
 * for another Cloudinary lookup or issue another media URL on a GPS heartbeat. */
export async function retainCampaignPhoneLease(tx:Tx,device:PhonePilotDevice,id:string,now:Date,partialCapable:boolean){
 if(!liveCampaignPhoneEnabled()||!continuousEnabled()||!screenReady(device,now))return null;
 const active=await tx.campaignSlotPlayback.findFirst({where:{id,deviceId:device.id,driverUserId:device.driverUserId,state:"running",leaseExpiresAt:{gt:now},targetPlays:{not:null}}});
 if(!active||active.partialPlayMs!==null&&!partialCapable)return null;
 const hold=await tx.campaignBmaHold.findFirst({where:{...campaignFilter(device),id:active.holdId},select:planSelect});
 const approved=hold?.decisions[0];
 if(!hold||hold.business.ownerUserId!==hold.actorUserId||!approved?.playbackSha256)return null;
 let durationMs:number|null|undefined;
 if(rawPhoneVideoEnabled()&&approved.playbackSourceAssetId&&approved.playbackSourceVersion&&approved.playbackDurationMs){
  const asset=await rawPrivateAsset(tx,device.businessId,{assetId:approved.playbackSourceAssetId,
   version:approved.playbackSourceVersion,sha256:approved.playbackSha256}).catch(error=>{
    if(error instanceof HttpError&&error.code==="RAW_PHONE_VIDEO_INVALID")return null;
    throw error;
   });
  durationMs=asset?approved.playbackDurationMs:null;
 }else if(approved.playbackCreativeId){
  durationMs=(await currentAsset(tx,device.businessId,approved.playbackCreativeId,approved.playbackSha256))?.asset.durationMs;
 }
 if(!durationMs||durationMs!==active.clipDurationMs||!eligibleScreenSlot(hold.snapshot,active.startedAt,0,0,durationMs))return null;
 const yieldAfterClip=(active.targetPlays??0)>active.confirmedPlays+1&&
  (await repeatOffers(tx,device,now,active.holdId,partialCapable)).length>0;
 return {id,yieldAfterClip};
}

export async function nextCampaignPhoneLease(tx:Tx,device:PhonePilotDevice,now:Date,storage?:Pick<PrivateCreativeStorage,"signedGet">,clock=()=>new Date(),repeatCapable=true,partialCapable=false){
 if(!liveCampaignPhoneEnabled()||!screenReady(device,now)||continuousEnabled()&&!repeatCapable)return null;
 await tx.campaignSlotPlayback.updateMany({where:{deviceId:device.id,state:{in:["running","queued"]},leaseExpiresAt:{lte:now}},data:{state:"failed"}});
 // Don't let migrating a phone into campaign playback displace a legacy in-flight ad.
 const legacy=await tx.phonePilotOrder.count({where:{state:"running",leaseExpiresAt:{gt:now},
  OR:[{dispatchDeviceId:device.id},{dispatchDeviceId:null,deviceId:device.id}]}});
 if(legacy)return null;
 const existing=await tx.campaignSlotPlayback.findFirst({where:{deviceId:device.id,state:"running"},select:{id:true,holdId:true,startedAt:true,slotUntil:true,leaseExpiresAt:true,targetPlays:true,confirmedPlays:true,clipDurationMs:true,partialPlayMs:true}});
 if(existing){
  if(existing.partialPlayMs!==null&&!partialCapable)return null;
  const hold=await tx.campaignBmaHold.findFirst({where:{...campaignFilter(device),id:existing.holdId},select:planSelect});
  const media=hold?await sign(tx,hold,device,storage):null;
  if(!hold||!media){await stopCampaignPhonePlayback(tx,device.id);return null;}
  if(existing.targetPlays&&(!continuousEnabled()||media.durationMs!==existing.clipDurationMs)){
   await stopCampaignPhonePlayback(tx,device.id);return null;
  }
  const offered=existing.targetPlays?eligibleScreenSlot(hold.snapshot,existing.startedAt,0,0,media.durationMs):null;
  if(existing.targetPlays&&!offered){await stopCampaignPhonePlayback(tx,device.id);return null;}
  return {id:existing.id,orderId:existing.holdId,expiresAt:existing.leaseExpiresAt.toISOString(),slotMs:offered?.slotMs??(+existing.slotUntil- +existing.startedAt),
   ...(existing.targetPlays?{targetPlays:existing.targetPlays,confirmedPlays:existing.confirmedPlays,
    yieldAfterClip:existing.targetPlays>existing.confirmedPlays+1&&(await repeatOffers(tx,device,now,existing.holdId,partialCapable)).length>0,
    ...(existing.partialPlayMs===null?{}:{partialPlayMs:existing.partialPlayMs})}:{}),...media};
 }
 // There is no active predecessor. Do not start an orphaned standby lease
 // if its predecessor expired without a verified receipt.
 await tx.campaignSlotPlayback.updateMany({where:{deviceId:device.id,state:"queued"},data:{state:"failed"}});
 if(await tx.campaignSlotPlayback.count({where:{deviceId:device.id,targetPlays:null,slotUntil:{gt:now}}}))return null;
 if(continuousEnabled())return newRepeatLease(tx,device,now,storage,clock,partialCapable);
 const istDay=indiaDay(now);
 const usedSeconds=Math.ceil((await screenUse(tx,device,istDay))/1000);
 const plans=await tx.campaignBmaHold.findMany({where:{...campaignFilter(device),AND:[
  {snapshot:{path:["startDate"],lte:istDay}},{snapshot:{path:["endDate"],gte:istDay}},
 ]},select:planSelect,orderBy:[{createdAt:"asc"},{id:"asc"}],take:24});
 for(const hold of plans){
  const assigned=await tx.campaignSlotPlayback.count({where:{holdId:hold.id,istDay,state:{in:["running","delivered"]}}});
  if(!eligibleScreenSlot(hold.snapshot,now,assigned,usedSeconds,1))continue;
  const media=await sign(tx,hold,device,storage);
  if(!media)continue;
  const startedAt=clock(),slot=eligibleScreenSlot(hold.snapshot,startedAt,assigned,usedSeconds,media.durationMs);
  if(!slot||!screenReady(device,startedAt))continue;
  const slotUntil=new Date(+startedAt+slot.slotMs);
  const leaseExpiresAt=new Date(Math.min(+slot.windowEndsAt,+slotUntil+4000));
  const play=await tx.campaignSlotPlayback.create({data:{id:randomUUID(),holdId:hold.id,deviceId:device.id,driverUserId:device.driverUserId,istDay,
   state:"running",startedAt,slotUntil,leaseExpiresAt,legacyClipDurationMs:media.durationMs}});
  await tx.phonePilotDevice.update({where:{id:device.id},data:{lastAssignedAt:startedAt}});
  return {id:play.id,orderId:hold.id,expiresAt:leaseExpiresAt.toISOString(),slotMs:slot.slotMs,...media};
 }
 return null;
}
/** Reserve at most one next turn on the same screen. It is authorised only
 * after this predecessor finishes, within the short handoff window. No
 * accounting changes until both their actual playback receipts are recorded. */
export async function prepareCampaignPhoneHandoff(tx:Tx,device:PhonePilotDevice,predecessorId:string,now:Date,partialCapable:boolean,storage?:Pick<PrivateCreativeStorage,"signedGet">,clock=()=>new Date()){
 if(!continuousEnabled()||!screenReady(device,now))return null;
 const predecessor=await tx.campaignSlotPlayback.findFirst({where:{id:predecessorId,deviceId:device.id,state:"running",targetPlays:1,leaseExpiresAt:{gt:now}}});
 if(!predecessor)return null;
 const startAt=predecessor.slotUntil,startBy=new Date(+startAt+NEXT_START_GRACE_MS);
 if(+startBy<=+now||indiaDay(startAt)!==predecessor.istDay)return null;
 const queued=await tx.campaignSlotPlayback.findFirst({where:{deviceId:device.id,state:"queued"}});
 if(queued){
  // Do not re-sign and duplicate-download an already offered standby clip.
  return null;
 }
 const candidates=await repeatOffers(tx,device,now,predecessor.holdId,partialCapable);
 for(const offer of candidates){
  const duration=Math.min(offer.remainingMs,offer.durationMs);
  if(duration<1||(duration<offer.durationMs&&!partialCapable)||
    +startBy+duration+NEXT_RECEIPT_GRACE_MS>+offer.slot.windowEndsAt)continue;
  // The rolling device capacity includes the active and standby turn.
  if((await screenUse(tx,device,predecessor.istDay))+(+predecessor.slotUntil- +predecessor.startedAt)+duration>36_000_000)continue;
  const media=await sign(tx,offer.hold,device,storage).catch(()=>null);
  const readyAt=clock();
  if(!media||media.durationMs!==offer.durationMs||+readyAt>=+startBy||!screenReady(device,readyAt))continue;
  const leaseExpiresAt=new Date(+startBy+duration+NEXT_RECEIPT_GRACE_MS);
  const partialPlayMs=duration<media.durationMs?duration:null;
  const play=await tx.campaignSlotPlayback.create({data:{
    id:randomUUID(),predecessorId,holdId:offer.hold.id,deviceId:device.id,driverUserId:device.driverUserId,
    istDay:predecessor.istDay,state:"queued",startedAt:startAt,slotUntil:new Date(+startAt+duration),
    leaseExpiresAt,targetPlays:1,clipDurationMs:media.durationMs,partialPlayMs,
  }});
  return {id:play.id,predecessorId,startsAt:startAt.toISOString(),startBy:startBy.toISOString(),
   orderId:offer.hold.id,expiresAt:leaseExpiresAt.toISOString(),slotMs:offer.slot.slotMs,targetPlays:1,confirmedPlays:0,
   ...(partialPlayMs===null?{}:{partialPlayMs}),...media};
 }
 return null;
}

export async function promoteCampaignPhoneHandoff(tx:Tx,device:PhonePilotDevice,predecessorId:string,now:Date){
 const queued=await tx.campaignSlotPlayback.findFirst({where:{deviceId:device.id,state:"queued",predecessorId}});
 if(!queued)return;
 const parent=await tx.campaignSlotPlayback.findUnique({where:{id:predecessorId},select:{state:true}});
 if(parent?.state!=="delivered")return;
 const hold=await tx.campaignBmaHold.findFirst({where:{...campaignFilter(device),id:queued.holdId},select:{snapshot:true}});
 const clipDuration=queued.clipDurationMs;
 const playMs=queued.partialPlayMs??clipDuration;
 // startBy is only the handset's deadline for a speculative instant switch.
 // An acknowledged predecessor can still hand off via normal polling as long
 // as the next clip and its receipt fit in the original authorised window.
 const schedule=hold&&clipDuration?eligibleScreenSlot(hold.snapshot,now,0,0,clipDuration):null;
 const until=schedule?Math.min(+queued.leaseExpiresAt,+schedule.windowEndsAt):0;
 if(!schedule||!playMs||!screenReady(device,now)||indiaDay(now)!==queued.istDay||
    +now+playMs+5000>until){
  await tx.campaignSlotPlayback.update({where:{id:queued.id},data:{state:"failed"}});
  return;
 }
 await tx.campaignSlotPlayback.update({where:{id:queued.id},data:{state:"running"}});
 await tx.phonePilotDevice.update({where:{id:device.id},data:{lastAssignedAt:now}});
}

export async function completeCampaignPhoneLease(tx:Tx,device:PhonePilotDevice,leaseId:string,now:Date,completedPlays?:number,endBlock=false,completedPartial=false){
 const attempt=await tx.campaignSlotPlayback.findUnique({where:{id:leaseId}});
 if(!attempt)return false;
 if(attempt.deviceId!==device.id||(attempt.driverUserId&&attempt.driverUserId!==device.driverUserId)||!liveCampaignPhoneEnabled())throw noLongerValid();
 if(completedPartial!==(attempt.partialPlayMs!==null)||completedPartial&&(completedPlays!==undefined||endBlock))throw noLongerValid();
 // The caller has already verified the authenticated driver and paired
 // device. Re-reading a confirmed receipt does not grant or credit playback.
 if(attempt.state==="delivered"&&(completedPartial||!attempt.targetPlays||completedPlays!==undefined&&completedPlays<=attempt.confirmedPlays))return true;
 if(attempt.state==="queued"&&attempt.leaseExpiresAt>now)throw new HttpError(409,"CAMPAIGN_PLAYBACK_PENDING","The preceding playback receipt is still pending.");
 if(attempt.state!=="running"||attempt.leaseExpiresAt<=now||!screenReady(device,now))throw noLongerValid();
 const hold=await tx.campaignBmaHold.findFirst({where:{...campaignFilter(device),id:attempt.holdId},select:planSelect});
 const approved=hold?.decisions[0];
 if(!hold||hold.business.ownerUserId!==hold.actorUserId||!approved?.playbackSha256)throw noLongerValid();
 let durationMs:number|null|undefined;
 if(rawPhoneVideoEnabled()&&approved.playbackSourceAssetId&&approved.playbackSourceVersion&&approved.playbackDurationMs){
  await rawPrivateAsset(tx,device.businessId,{assetId:approved.playbackSourceAssetId,
   version:approved.playbackSourceVersion,sha256:approved.playbackSha256});
  durationMs=approved.playbackDurationMs;
 }else if(approved.playbackCreativeId){
  durationMs=(await currentAsset(tx,device.businessId,approved.playbackCreativeId,approved.playbackSha256))?.asset.durationMs;
 }
 if(!durationMs)throw noLongerValid();
 if(attempt.partialPlayMs!==null){
  if(!continuousEnabled()||durationMs!==attempt.clipDurationMs||+now- +attempt.startedAt<attempt.partialPlayMs)throw noLongerValid();
  await tx.campaignSlotPlayback.update({where:{id:leaseId},data:{state:"delivered",deliveredAt:now,driverUserId:attempt.driverUserId??device.driverUserId}});
  return true;
 }
 if(+now- +attempt.startedAt<durationMs-150)throw noLongerValid();
 if(attempt.targetPlays){
  if(!continuousEnabled()||!completedPlays||completedPlays>attempt.targetPlays||
    durationMs!==attempt.clipDurationMs||+now- +attempt.startedAt<completedPlays*durationMs-150)throw noLongerValid();
  if(completedPlays<=attempt.confirmedPlays)return true;
  const full=completedPlays===attempt.targetPlays;
  await tx.campaignSlotPlayback.update({where:{id:leaseId},data:{confirmedPlays:completedPlays,deliveredAt:now,driverUserId:attempt.driverUserId??device.driverUserId,...(full||endBlock?{state:"delivered"}:{})}});
  return true;
 }
 if(completedPlays!==undefined||endBlock)throw noLongerValid();
 await tx.campaignSlotPlayback.update({where:{id:leaseId},data:{state:"delivered",deliveredAt:now,driverUserId:attempt.driverUserId??device.driverUserId,legacyClipDurationMs:durationMs}});
 await tx.auditEvent.create({data:{actorUserId:device.driverUserId,action:"campaign_slot.playback_completed",
  resourceType:"campaign_slot_playback",resourceId:leaseId,metadata:{holdId:attempt.holdId,deviceId:device.id}}});
 return true;
}
