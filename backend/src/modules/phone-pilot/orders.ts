import {availablePhones,lockPhoneArea,PHONE_ORDER_QUEUE_MAX} from "./dispatch.js";
import {randomUUID} from "node:crypto";
import {Prisma,type PrismaClient,type PhonePilotOrder} from "@prisma/client";
import {z} from "zod";
import {serializableTransaction} from "../../db/transaction.js";
import {HttpError} from "../../lib/http-error.js";
import {allocateBma,availableBma,bmaCreditGrants,sumBmaGrants} from "../tokens/bma-balance.js";
import {createCreativeStorage,type PrivateCreativeStorage} from "../creatives/storage.js";

type Tx=Prisma.TransactionClient;
export type PilotMode="sandbox"|"live";
type Device={id:string;businessId:string;priceBma:number};
type DeviceAuthorization=(tx:Tx)=>Promise<void>;
export const bookingInput=z.strictObject({creativeId:z.uuid(),expectedBma:z.union([
 z.string().regex(/^(?:[1-9][0-9]?|100)$/),z.number().int().min(1).max(100),
]).transform(Number)});
export const decisionInput=z.strictObject({decision:z.enum(["approve","cancel"])});
const activeStates=["processing","scheduled","running"];
const leaseMs=45_000;
const maxHoldMs=3_600_000;
export const pilotSample={
 id:"00000000-0000-4000-8000-000000003017",title:"BlinkMyAd test clip",durationMs:4_000,
 sha256:"57366d9195763574b9489bc519878411f833dd10874ca5b2c81000c82d65e983",
 url:"/phone-pilot-test.webm",
} as const;
const appError=(code:string,message:string,status=409)=>new HttpError(status,code,message);
const active=(now:Date)=>({
 state:{in:activeStates},expiresAt:{gt:now},OR:[{leaseExpiresAt:null},{leaseExpiresAt:{gt:now}}],
}) satisfies Prisma.PhonePilotOrderWhereInput;
const approvedAsset=(businessId:string)=>({
 ownerBusinessId:businessId,approval:"APPROVED",placement:"BIKE_REAR",
 asset:{businessId,state:"READY",processedMimeType:"video/mp4",processedKey:{not:null},
  processedVersionId:{not:null},processedSha256:{not:null},durationMs:{gt:0,lt:10_000}},
}) satisfies Prisma.CreativeWhereInput;

function toOrder(order:PhonePilotOrder,now:Date){
 const expired=activeStates.includes(order.state)&&(order.expiresAt<=now||!!(order.leaseExpiresAt&&order.leaseExpiresAt<=now));
 return {id:order.id,title:order.title,amount:order.amount,state:expired?"expired":order.state,
  createdAt:order.createdAt.toISOString(),expiresAt:order.expiresAt.toISOString(),mode:order.mode};
}
async function lockDevice(tx:Tx,id:string){
 await lockPhoneArea(tx);
 const rows=await tx.$queryRaw<{id:string}[]>`SELECT id FROM "PhonePilotDevice" WHERE id=${id}::uuid FOR UPDATE`;
 if(!rows.length)throw appError("PHONE_PILOT_UNAVAILABLE","Phone pilot is unavailable.",404);
}
async function owner(tx:Tx,businessId:string,userId:string){
 const business=await tx.business.findFirst({where:{id:businessId,archivedAt:null,ownerUserId:userId,owner:{
  role:"ADVERTISER",status:"ACTIVE",emailVerifiedAt:{not:null},advertiserKycStatus:"APPROVED",
  advertiserKycApprovedAt:{not:null},
 }},select:{id:true}});
 if(!business)throw appError("PHONE_PILOT_UNAVAILABLE","Phone pilot is unavailable.",404);
}
async function creative(tx:Tx,businessId:string,creativeId:string,mode:PilotMode,
 expected?:{assetSha256:string;durationMs:number}){
 if(creativeId===pilotSample.id){
  if(mode==="sandbox"&&(!expected||(expected.assetSha256===pilotSample.sha256&&expected.durationMs===pilotSample.durationMs)))
   return pilotSample;
  throw appError("PHONE_PILOT_MEDIA_UNAVAILABLE","The built-in test clip is only available in the sandbox.");
 }
 const item=await tx.creative.findFirst({where:{id:creativeId,...approvedAsset(businessId)},
  select:{id:true,title:true,asset:{select:{processedKey:true,processedVersionId:true,processedSha256:true,durationMs:true}}}});
 if(!item||!item.asset.processedKey||!item.asset.processedVersionId||!item.asset.processedSha256||!item.asset.durationMs||
  (!/^[a-f0-9]{64}$/i.test(item.asset.processedSha256))||
  (expected!==undefined&&(expected.assetSha256!==item.asset.processedSha256||expected.durationMs!==item.asset.durationMs)))
  throw appError("PHONE_PILOT_MEDIA_UNAVAILABLE","Choose an approved, processed Bike Bag MP4 shorter than 10 seconds.");
 return {id:item.id,title:item.title,key:item.asset.processedKey,version:item.asset.processedVersionId,
  sha256:item.asset.processedSha256,durationMs:item.asset.durationMs};
}
async function audit(tx:Tx,userId:string,order:PhonePilotOrder,action:string){
 await tx.auditEvent.create({data:{actorUserId:userId,action:"phone_pilot."+action,resourceType:"phone_pilot_order",
  resourceId:order.id,metadata:{mode:order.mode,amount:order.amount,businessId:order.businessId}}});
}
export async function listPilotOrders(db:Tx,deviceId:string,mode:PilotMode){
 const now=new Date();
 return (await db.phonePilotOrder.findMany({where:{mode,deviceId},orderBy:{createdAt:"desc"},take:25})).map(row=>toOrder(row,now));
}
/** Legacy running orders without a dispatch ID belong to their original device. */
export function assignedPhone(id:string):Prisma.PhonePilotOrderWhereInput{
 return {OR:[{dispatchDeviceId:id},{dispatchDeviceId:null,deviceId:id}]};
}
async function readyPhones(tx:Tx,businessId:string,mode:PilotMode,now:Date){
 const [candidates,busy]=await Promise.all([
  tx.phonePilotDevice.findMany({where:{businessId,removedAt:null,tokenHash:{not:null},...(mode==="live"?{testPlayedAt:{not:null}}:{})}}),
  tx.phonePilotOrder.findMany({where:{...active(now),state:"running"},select:{dispatchDeviceId:true,deviceId:true}}),
 ]);
 return availablePhones(candidates,new Set(busy.map(o=>o.dispatchDeviceId??o.deviceId)),businessId,now);
}
async function areaConfigured(tx:Tx,businessId:string){
 return await tx.phonePilotDevice.count({where:{businessId,removedAt:null}})>0;
}
export async function readPilotAdvertiser(db:PrismaClient,device:Device,actorId:string,mode:PilotMode){
 return db.$transaction(async tx=>{
  const current=await tx.phonePilotDevice.findUnique({where:{id:device.id},include:{area:{select:{name:true}}}});
  if(!current||!await areaConfigured(tx,current.businessId))throw appError("PHONE_PILOT_UNAVAILABLE","Phone pilot is unavailable.",404);
  await owner(tx,current.businessId,actorId);
  const now=new Date();
  const [balance,creatives,orders,idle,queuedOrders]=await Promise.all([
   mode==="live"?availableBma(tx,actorId):Promise.resolve(null),
   tx.creative.findMany({where:approvedAsset(current.businessId),select:{id:true,title:true},orderBy:{createdAt:"desc"},take:50}),
   tx.phonePilotOrder.findMany({where:{deviceId:current.id,businessId:current.businessId,userId:actorId,mode},orderBy:{createdAt:"desc"},take:25}),
   readyPhones(tx,current.businessId,mode,now),
   tx.phonePilotOrder.count({where:{...active(now),deviceId:current.id,businessId:current.businessId,mode}}),
  ]);
  return {enabled:true,mode,businessId:current.businessId,availableBma:balance?.toString()??"0",
   priceBma:current.priceBma,areaName:current.area?.name??null,availableScreens:idle.length,queuedOrders,creatives:mode==="sandbox"?[{id:pilotSample.id,title:pilotSample.title},...creatives]:creatives,
   orders:orders.map(row=>toOrder(row,new Date()))};
 },{isolationLevel:"RepeatableRead"});
}

export async function bookPilotOrder(db:PrismaClient,{device,actorId,mode,input:booking,key}:{
 device:Device;actorId:string;mode:PilotMode;input:z.input<typeof bookingInput>;key:string|undefined;
}){
 if(!key||!/^[A-Za-z0-9][A-Za-z0-9_-]{7,127}$/.test(key))
  throw appError("IDEMPOTENCY_REQUIRED","A valid Idempotency-Key is required.",422);
 const input=bookingInput.parse(booking);
 async function book(tx:Tx){
  await lockDevice(tx,device.id);
  const current=await tx.phonePilotDevice.findUnique({where:{id:device.id}});
  if(!current||!await areaConfigured(tx,current.businessId))throw appError("PHONE_PILOT_UNAVAILABLE","Phone pilot is unavailable.",404);
  await owner(tx,current.businessId,actorId);
  const prior=await tx.phonePilotOrder.findUnique({where:{userId_requestKey:{userId:actorId,requestKey:key!}}});
  if(prior){
   if(prior.deviceId!==current.id||prior.businessId!==current.businessId||prior.mode!==mode||
     prior.creativeId!==input.creativeId||prior.amount!==input.expectedBma)
    throw appError("IDEMPOTENCY_CONFLICT","This booking key was already used for different details.");
   return {order:toOrder(prior,new Date()),replayed:true};
  }
  const now=new Date();
  if(await tx.phonePilotOrder.count({where:{deviceId:current.id,...active(now)}})>=PHONE_ORDER_QUEUE_MAX)
   throw appError("PHONE_PILOT_BUSY","The private area booking queue is full. Try again after a booking finishes.");
  if(mode==="live"&&!await tx.phonePilotDevice.count({where:{businessId:current.businessId,removedAt:null,tokenHash:{not:null},testPlayedAt:{not:null}}}))
   throw appError("PHONE_PILOT_TEST_REQUIRED","Pair this phone and complete the no-charge test clip before using real BMA.");
  if(input.expectedBma!==current.priceBma)throw appError("PHONE_PILOT_PRICE_CHANGED","The pilot price changed. Review the amount and confirm again.");
  const media=await creative(tx,current.businessId,input.creativeId,mode);
  const grants=mode==="live"?await bmaCreditGrants(tx,actorId,now):[];
  const createdAt=new Date(),minimum=createdAt.getTime()+2*leaseMs;
  const usable=grants.filter(g=>!g.expiresAt||g.expiresAt.getTime()>minimum);
  const amount=BigInt(current.priceBma);
  if(mode==="live"&&sumBmaGrants(usable)<amount)
   throw appError("INSUFFICIENT_BMA","Not enough available BMA that remains valid for the phone pilot.");
  const allocations=mode==="live"?allocateBma(usable,amount,actorId)
   .map(({sourceKind,sourceId,credits})=>({sourceKind,sourceId,credits})):[];
  const expirationByGrant=new Map(usable.map(g=>[g.sourceKind+":"+g.sourceId,g.expiresAt?.getTime()]));
  const expiresAt=new Date(allocations.reduce((max,a)=>Math.min(max,expirationByGrant.get(a.sourceKind+":"+a.sourceId)??max),
   createdAt.getTime()+maxHoldMs));
  const order=await tx.phonePilotOrder.create({data:{deviceId:current.id,businessId:current.businessId,userId:actorId,
   creativeId:media.id,title:Array.from(media.title).slice(0,160).join(""),assetSha256:media.sha256,durationMs:media.durationMs,amount:current.priceBma,mode,state:"processing",requestKey:key!,createdAt,expiresAt}});
  if(allocations.length)await tx.phonePilotAllocation.createMany({data:allocations.map(a=>({...a,orderId:order.id}))});
  await audit(tx,actorId,order,"order_booked");
  return {order:toOrder(order,createdAt),replayed:false};
 }
 try{return await serializableTransaction(db,book);}
 catch(error){
  if(!(error instanceof Prisma.PrismaClientKnownRequestError)||error.code!=="P2002")throw error;
  return serializableTransaction(db,book);
 }
}

export async function decidePilotOrder(db:PrismaClient,args:{
 device:Device;orderId:string;decision:"approve"|"cancel";actorId:string;mode:PilotMode;
}){
 return serializableTransaction(db,async tx=>{
  await lockDevice(tx,args.device.id);
  const now=new Date();
  const order=await tx.phonePilotOrder.findFirst({where:{id:args.orderId,deviceId:args.device.id,mode:args.mode}});
  if(!order)throw appError("PHONE_PILOT_ORDER_NOT_FOUND","Phone pilot order not found.",404);
  if((args.decision==="approve"&&order.state==="scheduled"&&toOrder(order,now).state!=="expired")||
     (args.decision==="cancel"&&order.state==="cancelled"))return toOrder(order,now);
  if(toOrder(order,now).state==="expired"||!activeStates.includes(order.state)||
     (args.decision==="approve"&&order.state!=="processing"))
   throw appError("PHONE_PILOT_STATE_CHANGED","This order can’t be changed in its current state.");
  if(args.decision==="approve"){
   const current=await tx.phonePilotDevice.findUnique({where:{id:args.device.id}});
   if(!current||!await areaConfigured(tx,current.businessId)||current.businessId!==order.businessId)throw appError("PHONE_PILOT_STATE_CHANGED","The pilot assignment changed.");
   await owner(tx,order.businessId,order.userId);
   await creative(tx,order.businessId,order.creativeId,args.mode,order);
  }
  const saved=await tx.phonePilotOrder.update({where:{id:order.id},data:args.decision==="approve"
   ?{state:"scheduled"}:{state:"cancelled",cancelledAt:now}});
  await audit(tx,args.actorId,saved,args.decision==="approve"?"order_approved":"order_cancelled");
  return toOrder(saved,now);
 });
}

export async function nextPilotLease(db:PrismaClient,args:{
 deviceId:string;mode:PilotMode;actorId:string;authorize:DeviceAuthorization;storage?:Pick<PrivateCreativeStorage,"signedGet">;
}){
 return serializableTransaction(db,async tx=>{
  await lockDevice(tx,args.deviceId);
  await args.authorize(tx);
  const now=new Date();
  const screen=await tx.phonePilotDevice.findUnique({where:{id:args.deviceId}});
  const area=await tx.phonePilotDevice.findUnique({where:{singleton:1}});
  if(!screen||screen.removedAt||!area||screen.businessId!==area.businessId)return null;
  const busyOrder=await tx.phonePilotOrder.findFirst({where:{AND:[active(now),assignedPhone(screen.id)],state:"running"}});
  if(busyOrder&&busyOrder.mode!==args.mode)return null; // Never replace an active lease from another mode.
  const order=busyOrder??await tx.phonePilotOrder.findFirst({where:{...active(now),state:"scheduled",
   deviceId:area.id,businessId:area.businessId,mode:args.mode},orderBy:[{createdAt:"asc"},{id:"asc"}]});
  if(!order)return null;
  if(!busyOrder&&(await readyPhones(tx,area.businessId,args.mode,now))[0]?.id!==screen.id)return null;
  await owner(tx,order.businessId,order.userId);
  const media=await creative(tx,order.businessId,order.creativeId,args.mode,order);
  const expiresAt=order.leaseExpiresAt??new Date(Math.min(order.expiresAt.getTime(),now.getTime()+leaseMs));
  if(order.state==="scheduled"&&expiresAt.getTime()-now.getTime()<media.durationMs+3_000)return null;
  const url="url" in media?media.url:await (args.storage??createCreativeStorage()).signedGet(media.key,media.version);
  if(!("url" in media)){
   const parsed=new URL(url);
   if(parsed.protocol!=="https:"||parsed.username||parsed.password)
    throw appError("PHONE_PILOT_MEDIA_UNAVAILABLE","The private playback link is unavailable.",503);
  }
  const id=order.leaseId??randomUUID();
  if(order.state==="scheduled"){
   const startedAt=new Date();
   if(expiresAt.getTime()-startedAt.getTime()<media.durationMs+3_000)return null;
   const saved=await tx.phonePilotOrder.update({where:{id:order.id},
    data:{state:"running",dispatchDeviceId:screen.id,startedAt,leaseId:id,leaseExpiresAt:expiresAt}});
   await tx.phonePilotDevice.update({where:{id:screen.id},data:{lastAssignedAt:startedAt}});
   await audit(tx,args.actorId,saved,"playback_lease_issued");
  }
  return {id,orderId:order.id,url,expiresAt:expiresAt.toISOString(),durationMs:media.durationMs};
 });
}

export async function finishPilotLease(db:PrismaClient,args:{
 deviceId:string;mode:PilotMode;actorId:string;leaseId:string;authorize:DeviceAuthorization;
}){
 return serializableTransaction(db,async tx=>{
  await lockDevice(tx,args.deviceId);
  await args.authorize(tx);
  const order=await tx.phonePilotOrder.findFirst({where:{...assignedPhone(args.deviceId),mode:args.mode,leaseId:args.leaseId}});
  if(!order)throw appError("PHONE_PILOT_LEASE_INVALID","Playback authorization is no longer valid.");
  const now=new Date();
  if(order.state==="delivered")return toOrder(order,now);
  if(order.state!=="running"||order.expiresAt<=now||!order.leaseExpiresAt||
     order.leaseExpiresAt<=now||!order.startedAt)
   throw appError("PHONE_PILOT_LEASE_INVALID","Playback authorization is no longer valid.");
  await owner(tx,order.businessId,order.userId);
  await creative(tx,order.businessId,order.creativeId,args.mode,order);
  if(now.getTime()-order.startedAt.getTime()<order.durationMs-150)
   throw appError("PHONE_PILOT_PLAYBACK_TOO_SHORT","Playback did not run for the full approved clip.");
  const saved=await tx.phonePilotOrder.update({where:{id:order.id},data:{state:"delivered",deliveredAt:now}});
  await audit(tx,args.actorId,saved,"device_reported_playback_complete");
  return toOrder(saved,now);
 });
}


/** Caller has already authenticated the paired phone and locked its row. */
export async function cancelPilotPlayback(tx:Tx,args:{deviceId:string;mode:PilotMode;actorId:string}){
 const now=new Date();
 const order=await tx.phonePilotOrder.findFirst({where:{AND:[active(now),assignedPhone(args.deviceId)],state:"running",mode:args.mode}});
 if(!order)return;
 const saved=await tx.phonePilotOrder.update({where:{id:order.id},data:{state:"cancelled",cancelledAt:now}});
 await audit(tx,args.actorId,saved,"playback_stopped");
}
