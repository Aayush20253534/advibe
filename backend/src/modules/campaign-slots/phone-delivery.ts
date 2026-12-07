import { randomUUID } from "node:crypto";
import type { PhonePilotDevice, Prisma } from "@prisma/client";
import { HttpError } from "../../lib/http-error.js";
import { createCreativeStorage, type PrivateCreativeStorage } from "../creatives/storage.js";
import { LIVE_PHONE_LOCATION_TTL_MS } from "../phone-pilot/dispatch.js";
import { eligibleScreenSlot } from "./screen-window.js";
import { cloudinaryStorage } from "../../integrations/cloudinary.js";
import {rawPhoneVideoEnabled,rawPrivateAsset} from "./raw-phone-video.js";

type Tx=Prisma.TransactionClient;
const receipt={kind:"APPROVED",playbackSha256:{not:null},OR:[{playbackCreativeId:{not:null}},{playbackSourceAssetId:{not:null}}]} satisfies Prisma.CampaignBmaHoldDecisionWhereInput;
const refunded={none:{kind:{in:["REJECTED","CANCELLED"]}}} satisfies Prisma.CampaignBmaHoldDecisionListRelationFilter;
const noLongerValid=()=>new HttpError(409,"CAMPAIGN_PLAYBACK_INVALID","This campaign playback is no longer authorized.");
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
async function sign(tx:Tx,hold:Prisma.CampaignBmaHoldGetPayload<{select:typeof planSelect}>,device:PhonePilotDevice,storage?:Pick<PrivateCreativeStorage,"signedGet">){
 const consent=hold.decisions[0];
 if(hold.business.ownerUserId!==hold.actorUserId||!consent?.playbackSha256)return null;
 if(rawPhoneVideoEnabled()&&consent.playbackSourceAssetId&&consent.playbackSourceVersion&&consent.playbackDurationMs){
  const item=await rawPrivateAsset(tx,device.businessId,{assetId:consent.playbackSourceAssetId,
   version:consent.playbackSourceVersion,sha256:consent.playbackSha256});
  const url=await cloudinaryStorage().signedInlineGet(item.sourceKey,consent.playbackSourceVersion);
  return {url,durationMs:consent.playbackDurationMs,rawVideo:true};
 }
 if(!consent.playbackCreativeId)return null;
 const media=await currentAsset(tx,device.businessId,consent.playbackCreativeId,consent.playbackSha256);
 if(!media?.asset.processedKey||!media.asset.processedVersionId||!media.asset.durationMs)return null;
 const url=await (storage??createCreativeStorage()).signedGet(media.asset.processedKey,media.asset.processedVersionId);
 const parsed=new URL(url);
 if(parsed.protocol!=="https:"||parsed.username||parsed.password)return null;
 return {url,durationMs:media.asset.durationMs};
}
function screenReady(device:PhonePilotDevice,now:Date){
 return !!device.tokenHash&&!!device.areaId&&!!device.playerLockedAt&&!device.removedAt&&
 device.locationState==="inside"&&!!device.lastCheckInAt&&+device.lastCheckInAt<=+now&&
 +now- +device.lastCheckInAt<=LIVE_PHONE_LOCATION_TTL_MS;
}
export async function stopCampaignPhonePlayback(tx:Tx,deviceId:string){
 await tx.campaignSlotPlayback.updateMany({where:{deviceId,state:"running"},data:{state:"failed"}});
}

/** Caller holds the existing private area advisory lock. */
export async function nextCampaignPhoneLease(tx:Tx,device:PhonePilotDevice,now:Date,storage?:Pick<PrivateCreativeStorage,"signedGet">,clock=()=>new Date()){
 if(!liveCampaignPhoneEnabled()||!screenReady(device,now))return null;
 await tx.campaignSlotPlayback.updateMany({where:{deviceId:device.id,state:"running",leaseExpiresAt:{lte:now}},data:{state:"failed"}});
 // Don't let migrating a phone into campaign playback displace a legacy in-flight ad.
 const legacy=await tx.phonePilotOrder.count({where:{state:"running",leaseExpiresAt:{gt:now},
  OR:[{dispatchDeviceId:device.id},{dispatchDeviceId:null,deviceId:device.id}]}});
 if(legacy)return null;
 const existing=await tx.campaignSlotPlayback.findFirst({where:{deviceId:device.id,state:"running"},select:{id:true,holdId:true,startedAt:true,slotUntil:true,leaseExpiresAt:true}});
 if(existing){
  const hold=await tx.campaignBmaHold.findFirst({where:{...campaignFilter(device),id:existing.holdId},select:planSelect});
  const media=hold?await sign(tx,hold,device,storage):null;
  if(!media){await stopCampaignPhonePlayback(tx,device.id);return null;}
  return {id:existing.id,orderId:existing.holdId,expiresAt:existing.leaseExpiresAt.toISOString(),slotMs:+existing.slotUntil- +existing.startedAt,...media};
 }
 if(await tx.campaignSlotPlayback.count({where:{deviceId:device.id,slotUntil:{gt:now}}}))return null;
 const istDay=new Date(now.getTime()+330*60_000).toISOString().slice(0,10);
 const used=await tx.campaignSlotPlayback.findMany({where:{deviceId:device.id,istDay},select:{startedAt:true,slotUntil:true}});
 const usedSeconds=used.reduce((n,x)=>n+Math.floor((+x.slotUntil- +x.startedAt)/1000),0);
 const plans=await tx.campaignBmaHold.findMany({where:{...campaignFilter(device),AND:[
  {snapshot:{path:["startDate"],lte:istDay}},{snapshot:{path:["endDate"],gte:istDay}},
 ]},select:planSelect,orderBy:[{createdAt:"asc"},{id:"asc"}],take:24});
 for(const hold of plans){
  const assigned=await tx.campaignSlotPlayback.count({where:{holdId:hold.id,istDay,state:{in:["running","delivered"]}}});
  // First test schedule/quota without acquiring a signed media URL.
  if(!eligibleScreenSlot(hold.snapshot,now,assigned,usedSeconds,1))continue;
  const media=await sign(tx,hold,device,storage);
  if(!media)continue;
  const startedAt=clock();
  const slot=eligibleScreenSlot(hold.snapshot,startedAt,assigned,usedSeconds,media.durationMs);
  if(!slot||!screenReady(device,startedAt))continue;
  const slotUntil=new Date(+startedAt+slot.slotMs);
  // Keep the device occupied for the full slot; allow a small reporting margin.
  const leaseExpiresAt=new Date(+slotUntil+4_000);
  const play=await tx.campaignSlotPlayback.create({data:{id:randomUUID(),holdId:hold.id,deviceId:device.id,istDay,
   state:"running",startedAt,slotUntil,leaseExpiresAt}});
  await tx.phonePilotDevice.update({where:{id:device.id},data:{lastAssignedAt:startedAt}});
  return {id:play.id,orderId:hold.id,expiresAt:leaseExpiresAt.toISOString(),slotMs:slot.slotMs,...media};
 }
 return null;
}
export async function completeCampaignPhoneLease(tx:Tx,device:PhonePilotDevice,leaseId:string,now:Date){
 const attempt=await tx.campaignSlotPlayback.findUnique({where:{id:leaseId}});
 if(!attempt)return false;
 if(attempt.deviceId!==device.id||!liveCampaignPhoneEnabled()||!screenReady(device,now))throw noLongerValid();
 if(attempt.state==="delivered")return true;
 if(attempt.state!=="running"||attempt.leaseExpiresAt<=now)throw noLongerValid();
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
 if(!durationMs||now.getTime()-attempt.startedAt.getTime()<durationMs-150)throw noLongerValid();
 await tx.campaignSlotPlayback.update({where:{id:leaseId},data:{state:"delivered",deliveredAt:now}});
 await tx.auditEvent.create({data:{actorUserId:device.driverUserId,action:"campaign_slot.playback_completed",
  resourceType:"campaign_slot_playback",resourceId:leaseId,metadata:{holdId:attempt.holdId,deviceId:device.id}}});
 return true;
}
