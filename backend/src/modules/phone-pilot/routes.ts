import {savePlaybackTrailPoint} from "./playback-trail.js";
import {lockPhoneArea,LIVE_PHONE_LOCATION_TTL_MS,PHONE_LOCATION_TTL_MS} from "./dispatch.js";
import {completeCampaignPhoneLease,liveCampaignPhoneEnabled,nextCampaignPhoneLease,prepareCampaignPhoneHandoff,promoteCampaignPhoneHandoff,retainCampaignPhoneLease,stopCampaignPhonePlayback} from "../campaign-slots/phone-delivery.js";
import {createHash,randomBytes,randomUUID,timingSafeEqual} from "node:crypto";
import {Prisma,type PhonePilotDevice} from "@prisma/client";
import {Router,type Request,type Response,type NextFunction} from "express";
import {z} from "zod";
import type {AppConfig} from "../../config/env.js";
import {serializableTransaction} from "../../db/transaction.js";
import {HttpError} from "../../lib/http-error.js";
import {validateBody} from "../../middleware/validate.js";
import {requireRole,resolvePrincipal} from "../auth/policy.js";
import type {AuthDependencies} from "../auth/routes.js";
import {takeAuthRateSlot} from "../auth/throttle.js";
import {mutation} from "../pricing/guard.js";
import {assignedPhone,bookPilotOrder,cancelPilotPlayback,decidePilotOrder,finishPilotLease,listPilotOrders,nextPilotLease,readPilotAdvertiser} from "./orders.js";

const route=(handler:(req:Request,res:Response)=>Promise<void>)=>
 (req:Request,res:Response,next:NextFunction):void=>{void handler(req,res).catch(next);};
const closed=()=>new HttpError(404,"PHONE_PILOT_UNAVAILABLE","This private pilot is unavailable for this account.");
const locked=()=>new HttpError(409,"PHONE_PILOT_BUSY","Finish or cancel the active booking before changing the phone setup.");
const inactive=()=>new HttpError(409,"PHONE_PILOT_INACTIVE","Pair again using a new code from Admin.");
const badLease=()=>new HttpError(409,"PHONE_PILOT_LEASE_EXPIRED","This playback is no longer authorized.");
const screenTarget={deviceId:z.uuid().optional()};
const screenInput=z.strictObject(screenTarget);
const token=z.string().regex(/^[A-Za-z0-9_-]{43}$/);
const tokenInput=z.strictObject({token});
const PHONE_PAIR_COOKIE="advibe_phone_pair";
function browserPairSecret(req:Request){
 const entries=(req.get("cookie")??"").split(";").map(v=>v.trim()).filter(v=>v.startsWith(PHONE_PAIR_COOKIE+"="));
 if(entries.length!==1)return null;
 const parsed=token.safeParse(entries[0]?.slice(PHONE_PAIR_COOKIE.length+1));
 return parsed.success?parsed.data:null;
}
const completeInput=z.strictObject({token,leaseId:z.uuid(),completedPlays:z.number().int().min(1).max(20).optional(),endBlock:z.literal(true).optional(),completedPartial:z.literal(true).optional()});
const pairInput=z.strictObject({code:z.string().regex(/^[A-F0-9]{12}$/)});
const coords={latitude:z.number().finite().min(-90).max(90),longitude:z.number().finite().min(-180).max(180)};
const position=z.strictObject({...coords,accuracy:z.number().finite().positive().max(100_000),observedAt:z.iso.datetime()});
const locationInput=z.strictObject({token,position,repeatCapable:z.literal(true).optional(),partialCapable:z.literal(true).optional(),handoffCapable:z.literal(true).optional(),lightweightCapable:z.literal(true).optional(),currentLeaseId:z.uuid().optional(),activePlaybackId:z.uuid().optional()});
const MAX_STANDARD_AREA_RADIUS_M=5000;
const MAX_TELIYARGANJ_RADIUS_M=15000;
// Published Prayagraj areas only; callers scope the selected zone to that city.
const publishedRadiusLimit=(slug:string)=>slug==="teliyarganj"?MAX_TELIYARGANJ_RADIUS_M:MAX_STANDARD_AREA_RADIUS_M;
const MAX_MANUAL_RADIUS_M=300;
const setup=z.strictObject({...coords,...screenTarget,addScreen:z.literal(true).optional(),areaId:z.uuid().nullable().optional(),name:z.string().trim().min(3).max(80),
 driverEmail:z.email().trim().toLowerCase().max(254),businessSlug:z.string().trim().min(2).max(100).regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/),
 radiusM:z.number().int().min(30).max(MAX_TELIYARGANJ_RADIUS_M),priceBma:z.number().int().min(1).max(100)});
const testAction=z.strictObject({...screenTarget,action:z.enum(["play","stop"])});
const disconnectInput=z.strictObject({...screenTarget,action:z.enum(["unpair","remove"])});
const decision=z.strictObject({decision:z.enum(["approve","cancel"])});
const booking=z.strictObject({creativeId:z.uuid(),expectedBma:z.string().regex(/^[1-9][0-9]{0,2}$/),expectedMode:z.enum(["sandbox","live"])});
const digest=(t:string)=>createHash("sha256").update(t).digest("hex");
const matches=(stored:string|null,t:string)=>!!stored&&/^[0-9a-f]{64}$/.test(stored)&&timingSafeEqual(Buffer.from(stored,"hex"),Buffer.from(digest(t),"hex"));
const testClear={testRequestedAt:null,testLeaseId:null,testStartedAt:null,testExpiresAt:null};
const disconnect={...testClear,playerLockedAt:null,tokenHash:null,pairingHash:null,pairingExpiresAt:null,lastCheckInAt:null,locationState:null};
const write=(res:Response,data:unknown,status=200)=>void res.status(status).set("Cache-Control","private, no-store").json({data});
const TEST_DURATION_MS=4_000;
const LIVE_GPS_AGE_MS=PHONE_LOCATION_TTL_MS;

type Mode="sandbox"|"live";
const bookingEnabled=(mode:Mode)=>mode==="sandbox"||process.env.PHONE_PILOT_REAL_BMA_APPROVED==="true";
const liveTestDisabled=(mode:Mode)=>mode==="live"&&liveCampaignPhoneEnabled();
const checkoutUnavailable=()=>new HttpError(409,"PHONE_PILOT_BOOKING_DISABLED","Real-screen setup is available, but BMA checkout is off until playback is verified.");
type Tx=Prisma.TransactionClient;
type DeviceReader=Pick<Tx,"phonePilotDevice">;
function modeFromEnv():Mode {
 const mode=process.env.PHONE_PILOT_MODE;
 if(mode==="sandbox")return mode;
 if(mode==="live")return mode;
 throw closed();
}
async function area(db:DeviceReader){
 const d=await db.phonePilotDevice.findUnique({where:{singleton:1}});
 if(!d)throw closed();
 return d;
}
async function screen(db:DeviceReader,selector:{id?:string;userId?:string}={}){
 const d=await db.phonePilotDevice.findFirst({where:{removedAt:null,id:selector.id,driverUserId:selector.userId},orderBy:{singleton:"asc"}});
 if(!d)throw closed();
 return d;
}
async function lockDevice(tx:Tx,selector:{id?:string;userId?:string}={}){
 await lockPhoneArea(tx);
 return screen(tx,selector);
}
/** Store only the geofence result, never the phone's actual coordinates. */
export function phoneLocation(input:z.infer<typeof position>,d:Pick<PhonePilotDevice,"latitude"|"longitude"|"radiusM">,now:Date,maxAccuracy=70){
 const age=now.getTime()-Date.parse(input.observedAt);
 if(age>LIVE_GPS_AGE_MS||age< -3_000||input.accuracy>Math.min(maxAccuracy,d.radiusM/2))return "unavailable" as const;
 const radians=(deg:number)=>deg*Math.PI/180;
 const deltaLat=radians(input.latitude-d.latitude),deltaLng=radians(input.longitude-d.longitude);
 const a=Math.sin(deltaLat/2)**2+Math.cos(radians(input.latitude))*Math.cos(radians(d.latitude))*Math.sin(deltaLng/2)**2;
 const m=12_742_000*Math.asin(Math.min(1,Math.sqrt(a)));
 // Borderline fixes don't authorize playback.
 return m+input.accuracy<=d.radiusM?"inside" as const:m-input.accuracy>d.radiusM?"outside" as const:"unavailable" as const;
}
function deviceStatus(d:PhonePilotDevice){
 if(!d.tokenHash)return "unpaired";
 if(!d.lastCheckInAt||Date.now()-d.lastCheckInAt.getTime()>(liveCampaignPhoneEnabled()?LIVE_PHONE_LOCATION_TTL_MS:LIVE_GPS_AGE_MS))return "offline";
 return d.locationState??"unavailable";
}
function activeOrders(deviceId:string){
 const now=new Date();
 return {deviceId,expiresAt:{gt:now},OR:[{state:{in:["processing","scheduled"]}},{state:"running",leaseExpiresAt:{gt:now}}]};
}
export function createPhonePilotRouter(config:AppConfig,{db,settings}:AuthDependencies){
 const router=Router();
 async function auth(req:Request,role:"ADMIN"|"ADVERTISER"|"DRIVER"){
  const p=await resolvePrincipal(req,db,settings);requireRole(p,role);
  const mode=modeFromEnv();
  if(req.method!=="GET"){
   mutation(req,config,p,settings.secret);
   if(role==="ADMIN"&&mode==="live"&&bookingEnabled(mode)&&!p.mfaVerifiedAt)
    throw new HttpError(403,"MFA_REQUIRED","Verify your admin authenticator to change the real BMA pilot.");
  }
  return {p,mode};
 }
 const authorizeDriver=(d:PhonePilotDevice,userId:string,code:string,requireInside=false)=>{
  if(d.driverUserId!==userId||!matches(d.tokenHash,code))throw inactive();
  if(requireInside&&deviceStatus(d)!=="inside")throw badLease();
 };
 router.get("/admin/phone-pilot",route(async(req,res)=>{
  const {mode}=await auth(req,"ADMIN");
  const query=screenInput.safeParse(req.query);
  if(!query.success)throw new HttpError(422,"PHONE_PILOT_INVALID_SCREEN","Select a valid screen.");
  const [anchor,screens]=await Promise.all([
   db.phonePilotDevice.findUnique({where:{singleton:1}}),
   db.phonePilotDevice.findMany({where:{removedAt:null},orderBy:{singleton:"asc"}}),
  ]);
  const d=screens.find(item=>item.id===query.data.deviceId)??screens[0];
  const [people,business,orders,areas]=await Promise.all([
   db.user.findMany({where:{id:{in:screens.map(item=>item.driverUserId)}},select:{id:true,email:true}}),
   anchor?db.business.findUnique({where:{id:anchor.businessId},select:{slug:true}}):null,
   anchor?listPilotOrders(db,anchor.id,mode):[],
   db.zone.findMany({where:{state:"PUBLISHED",city:{state:"PUBLISHED",slug:"prayagraj",countryCode:"IN"}},orderBy:{name:"asc"},
    select:{id:true,name:true,slug:true,centerLat:true,centerLng:true,radiusMeters:true}}),
  ]);
  const email=(id:string)=>people.find(person=>person.id===id)?.email??"";
  const devices=screens.map(item=>({id:item.id,name:item.name,driverEmail:email(item.driverUserId),paired:!!item.tokenHash,status:deviceStatus(item)}));
  write(res,{enabled:true,mode,liveCampaigns:liveTestDisabled(mode),bookingEnabled:bookingEnabled(mode),areas:areas.map(x=>({id:x.id,name:x.name,latitude:x.centerLat,longitude:x.centerLng,radiusM:x.slug==="teliyarganj"?MAX_TELIYARGANJ_RADIUS_M:Math.min(x.radiusMeters,MAX_STANDARD_AREA_RADIUS_M),maxRadiusM:publishedRadiusLimit(x.slug)})),devices,device:d?{id:d.id,name:d.name,driverEmail:email(d.driverUserId),businessSlug:business?.slug??"",
   latitude:d.latitude,longitude:d.longitude,radiusM:d.radiusM,priceBma:d.priceBma,areaId:d.areaId,areaName:areas.find(x=>x.id===d.areaId)?.name??null,playerLocked:!!d.playerLockedAt,paired:!!d.tokenHash,status:deviceStatus(d),
   lastCheckInAt:d.lastCheckInAt?.toISOString()??null,testPlayedAt:d.testPlayedAt?.toISOString()??null}:null,orders});
 }));
 router.post("/admin/phone-pilot/configure",validateBody(setup),route(async(req,res)=>{
  const {p}=await auth(req,"ADMIN");
  const {driverEmail,businessSlug,deviceId,addScreen,areaId,...input}=setup.parse(req.body);
  const d=await serializableTransaction(db,async tx=>{
   await lockPhoneArea(tx);
   const [driver,business]=await Promise.all([
    tx.user.findFirst({where:{email:driverEmail,role:"DRIVER",status:"ACTIVE",emailVerifiedAt:{not:null},passwordHash:{not:null}},select:{id:true}}),
    tx.business.findUnique({where:{slug:businessSlug},select:{id:true,ownerUserId:true}}),
   ]);
   if(!driver||!business)throw new HttpError(422,"PHONE_PILOT_ACCOUNT_REQUIRED","Choose a verified driver email and an existing advertiser business slug.");
   const owner=await tx.user.findFirst({where:{id:business.ownerUserId,role:"ADVERTISER",status:"ACTIVE",
    advertiserKycStatus:"APPROVED",advertiserKycApprovedAt:{not:null},emailVerifiedAt:{not:null},passwordHash:{not:null}},select:{id:true}});
   if(!owner)throw new HttpError(422,"PHONE_PILOT_KYC_REQUIRED","The test business must have an approved advertiser owner.");
   const chosenArea=areaId?await tx.zone.findFirst({where:{id:areaId,state:"PUBLISHED",city:{state:"PUBLISHED",slug:"prayagraj",countryCode:"IN"}},select:{slug:true,centerLat:true,centerLng:true}}):null;
   if(areaId&&!chosenArea)throw new HttpError(422,"PHONE_PILOT_INVALID_AREA","Select a published Prayagraj area.");
   if(chosenArea&&input.radiusM>publishedRadiusLimit(chosenArea.slug))
    throw new HttpError(422,"PHONE_PILOT_INVALID_RADIUS","Choose a radius within this area's limit.");
   const placement=chosenArea?{...input,latitude:chosenArea.centerLat,longitude:chosenArea.centerLng}:{...input,radiusM:Math.min(input.radiusM,MAX_MANUAL_RADIUS_M)};
   const anchor=await tx.phonePilotDevice.findUnique({where:{singleton:1}});
   const existing=addScreen?null:deviceId?await screen(tx,{id:deviceId}):anchor;
   if(addScreen&&(!anchor||deviceId))throw new HttpError(409,"PHONE_PILOT_AREA_REQUIRED","Configure the first screen before adding another.");
   const activeOthers=anchor?await tx.phonePilotDevice.count({where:{removedAt:null,id:{not:anchor.id}}}):0;
   if(anchor&&(addScreen||activeOthers>0||existing?.id!==anchor.id)&&
     (anchor.businessId!==business.id||anchor.latitude!==placement.latitude||anchor.longitude!==placement.longitude||
      anchor.radiusM!==placement.radiusM||anchor.priceBma!==placement.priceBma||anchor.areaId!==(areaId??null)))
    throw new HttpError(409,"PHONE_PILOT_LOCATION_SHARED","All screens use the first screen’s private area and price.");
   if(anchor&&!addScreen&&await tx.phonePilotOrder.count({where:activeOrders(anchor.id)}))throw locked();
   const duplicate=await tx.phonePilotDevice.findFirst({where:{driverUserId:driver.id,removedAt:null,...(existing?{id:{not:existing.id}}:{})}});
   if(duplicate)throw new HttpError(409,"PHONE_PILOT_DRIVER_LINKED","This driver already has a screen linked. Unlink and remove that setup before adding a replacement.");
   const fields={...placement,areaId:areaId??null,driverUserId:driver.id,businessId:business.id,...disconnect,testPlayedAt:null,removedAt:null,lastAssignedAt:null};
   const last=addScreen?await tx.phonePilotDevice.findFirst({orderBy:{singleton:"desc"},select:{singleton:true}}):null;
   const ordinal=(last?.singleton??0)+1;
   if(ordinal>50)throw new HttpError(409,"PHONE_PILOT_AREA_LIMIT","This private area has reached its setup limit.");
   if(existing)await stopCampaignPhonePlayback(tx,existing.id);
   const made=existing?await tx.phonePilotDevice.update({where:{id:existing.id},data:fields}):
    await tx.phonePilotDevice.create({data:{...fields,singleton:ordinal}});
   await tx.auditEvent.create({data:{actorUserId:p.userId,action:"phone_pilot.configured",resourceType:"phone_pilot",resourceId:made.id}});
   return made;
  });
  write(res,{id:d.id});
 }));
 router.post("/admin/phone-pilot/disconnect",validateBody(disconnectInput),route(async(req,res)=>{
  const {p}=await auth(req,"ADMIN");const {action,deviceId}=disconnectInput.parse(req.body);
  await serializableTransaction(db,async tx=>{
   const d=await lockDevice(tx,{id:deviceId});
   const anchor=await area(tx);
   const now=new Date();
   const otherPaired=await tx.phonePilotDevice.count({where:{id:{not:d.id},removedAt:null,businessId:d.businessId,tokenHash:{not:null}}});
   const where=otherPaired?{AND:[activeOrders(anchor.id),assignedPhone(d.id)],state:"running"}:activeOrders(anchor.id);
   const orders=await tx.phonePilotOrder.findMany({where,select:{id:true,mode:true,amount:true}});
   await tx.phonePilotOrder.updateMany({where:{id:{in:orders.map(o=>o.id)}},data:{state:"cancelled",cancelledAt:now}});
   if(orders.length)await tx.auditEvent.createMany({data:orders.map(o=>({actorUserId:p.userId,action:"phone_pilot.order_cancelled",
    resourceType:"phone_pilot_order",resourceId:o.id,metadata:{mode:o.mode,amount:o.amount,origin:"admin_disconnect"}}))});
   await stopCampaignPhonePlayback(tx,d.id);
   await tx.phonePilotDevice.update({where:{id:d.id},data:{...disconnect,testPlayedAt:null,removedAt:action==="remove"?now:null}});
   await tx.auditEvent.create({data:{actorUserId:p.userId,action:action==="remove"?"phone_pilot.setup_removed":"phone_pilot.unpaired",
    resourceType:"phone_pilot",resourceId:d.id}});
  });
  write(res,{ok:true});
 }));
 router.post("/admin/phone-pilot/pairing",validateBody(screenInput),route(async(req,res)=>{
  const {p}=await auth(req,"ADMIN");const {deviceId}=screenInput.parse(req.body);
  await takeAuthRateSlot(db,settings,"phone-pilot-code-admin",p.userId,12,600);
  const code=randomBytes(6).toString("hex").toUpperCase(),expiresAt=new Date(Date.now()+300_000);
  await serializableTransaction(db,async tx=>{
   const d=await lockDevice(tx,{id:deviceId});
   if(await tx.phonePilotOrder.count({where:{AND:[activeOrders((await area(tx)).id),assignedPhone(d.id)],state:"running"}}))throw locked();
   await stopCampaignPhonePlayback(tx,d.id);
   await tx.phonePilotDevice.update({where:{id:d.id},data:{...disconnect,testPlayedAt:null,pairingHash:digest(code),pairingExpiresAt:expiresAt}});
   await tx.auditEvent.create({data:{actorUserId:p.userId,action:"phone_pilot.pairing_issued",resourceType:"phone_pilot",resourceId:d.id}});
  });
  write(res,{code,expiresAt:expiresAt.toISOString()});
 }));
 router.post("/admin/phone-pilot/unlock",validateBody(screenInput),route(async(req,res)=>{
  const {p}=await auth(req,"ADMIN");const {deviceId}=screenInput.parse(req.body);
  await serializableTransaction(db,async tx=>{
   const d=await lockDevice(tx,{id:deviceId});
   if(!d.playerLockedAt)return;
   await stopCampaignPhonePlayback(tx,d.id);
   await tx.phonePilotDevice.update({where:{id:d.id},data:{playerLockedAt:null}});
   await tx.auditEvent.create({data:{actorUserId:p.userId,action:"phone_pilot.player_unlocked",resourceType:"phone_pilot",resourceId:d.id}});
  });
  write(res,{ok:true});
 }));
 router.post("/admin/phone-pilot/test",validateBody(testAction),route(async(req,res)=>{
  const {p,mode}=await auth(req,"ADMIN");const {action,deviceId}=testAction.parse(req.body);
  if(action==="play"&&liveTestDisabled(mode))throw closed();
  await serializableTransaction(db,async tx=>{
   const d=await lockDevice(tx,{id:deviceId});
   if(action==="play"&&deviceStatus(d)!=="inside")throw new HttpError(409,"PHONE_PILOT_NOT_READY","Pair the phone and get a fresh location inside the pilot area.");
   if(action==="play"&&await tx.phonePilotOrder.count({where:{AND:[activeOrders((await area(tx)).id),assignedPhone(d.id)],state:"running"}}))throw locked();
   if(action==="stop"){await cancelPilotPlayback(tx,{deviceId:d.id,mode,actorId:p.userId});await stopCampaignPhonePlayback(tx,d.id);}
   await tx.phonePilotDevice.update({where:{id:d.id},data:{...testClear,testRequestedAt:action==="play"?new Date():null}});
   await tx.auditEvent.create({data:{actorUserId:p.userId,action:action==="play"?"phone_pilot.test_scheduled":"phone_pilot.playback_stopped",
    resourceType:"phone_pilot",resourceId:d.id}});
  });
  write(res,{ok:true});
 }));
 router.post("/admin/phone-pilot/orders/:id",validateBody(decision),route(async(req,res)=>{
  const {p,mode}=await auth(req,"ADMIN");
  const id=z.uuid().safeParse(req.params.id);if(!id.success)throw closed();
  const d=await area(db);
  const {decision:value}=decision.parse(req.body);
  if(value==="approve"&&!bookingEnabled(mode))throw checkoutUnavailable();
  write(res,await decidePilotOrder(db,{device:d,orderId:id.data,decision:value,actorId:p.userId,mode}));
 }));
 router.get("/phone-pilot/advertiser",route(async(req,res)=>{
  const {p,mode}=await auth(req,"ADVERTISER");const d=await area(db);
  write(res,{...await readPilotAdvertiser(db,d,p.userId,mode),bookingEnabled:bookingEnabled(mode),liveCampaigns:liveTestDisabled(mode)});
 }));
 router.post("/phone-pilot/advertiser/orders",validateBody(booking),route(async(req,res)=>{
  const {p,mode}=await auth(req,"ADVERTISER");const d=await area(db);
  if(!bookingEnabled(mode)||liveTestDisabled(mode))throw checkoutUnavailable();
  const {expectedMode,creativeId,expectedBma}=booking.parse(req.body);
  if(expectedMode!==mode)throw new HttpError(409,"PHONE_PILOT_MODE_CHANGED","The pilot mode changed. Review the booking again before confirming.");
  const out=await bookPilotOrder(db,{device:d,actorId:p.userId,mode,input:{creativeId,expectedBma},key:req.get("idempotency-key")});
  write(res,out.order,out.replayed?200:201);
 }));
 router.get("/phone-pilot/player",route(async(req,res)=>{
  const {p,mode}=await auth(req,"DRIVER");const d=await screen(db,{userId:p.userId});
  if(d.driverUserId!==p.userId)throw closed();
  const saved=browserPairSecret(req);
  const pairedToken=saved&&matches(d.tokenHash,saved)?saved:undefined;
  write(res,{enabled:true,mode,liveCampaigns:liveTestDisabled(mode),playbackTrailAvailable:liveTestDisabled(mode),partialPlaybackAvailable:liveTestDisabled(mode),warmHandoffAvailable:liveTestDisabled(mode),lightweightCheckInAvailable:liveTestDisabled(mode),device:{id:d.id,name:d.name,paired:!!d.tokenHash,status:deviceStatus(d),playerLocked:!!d.playerLockedAt},pairedToken});
 }));
 router.post("/phone-pilot/player/pair",validateBody(pairInput),route(async(req,res)=>{
  const {p}=await auth(req,"DRIVER");const {code}=pairInput.parse(req.body);
  await takeAuthRateSlot(db,settings,"phone-pilot-pair-driver",p.userId,8,600);
  const secret=randomBytes(32).toString("base64url");
  const id=await serializableTransaction(db,async tx=>{
   const d=await lockDevice(tx,{userId:p.userId});
   if(d.driverUserId!==p.userId||!d.pairingExpiresAt||d.pairingExpiresAt<=new Date()||!matches(d.pairingHash,code))throw inactive();
   await tx.phonePilotDevice.update({where:{id:d.id},data:{...disconnect,testPlayedAt:null,tokenHash:digest(secret)}});
   await tx.auditEvent.create({data:{actorUserId:p.userId,action:"phone_pilot.paired",resourceType:"phone_pilot",resourceId:d.id}});
   return d.id;
  });
  res.cookie(PHONE_PAIR_COOKIE,secret,{httpOnly:true,secure:settings.secureCookies,sameSite:"strict",
   path:"/api/backend/phone-pilot/player",maxAge:180*24*60*60*1000});
  write(res,{token:secret,deviceId:id},201);
 }));
 router.post("/phone-pilot/player/lock",validateBody(tokenInput),route(async(req,res)=>{
  const {p}=await auth(req,"DRIVER");const {token:secret}=tokenInput.parse(req.body);
  await serializableTransaction(db,async tx=>{
   const d=await lockDevice(tx,{userId:p.userId});
   authorizeDriver(d,p.userId,secret);
   if(d.playerLockedAt)return;
   await tx.phonePilotDevice.update({where:{id:d.id},data:{playerLockedAt:new Date()}});
   await tx.auditEvent.create({data:{actorUserId:p.userId,action:"phone_pilot.player_locked",resourceType:"phone_pilot",resourceId:d.id}});
  });
  write(res,{playerLocked:true});
 }));
 router.post("/phone-pilot/player/check-in",validateBody(locationInput),route(async(req,res)=>{
  const {p,mode}=await auth(req,"DRIVER");const input=locationInput.parse(req.body);
  const result=await serializableTransaction(db,async tx=>{
   const d=await lockDevice(tx,{userId:p.userId});
   authorizeDriver(d,p.userId,input.token);
   const now=new Date(), live=liveTestDisabled(mode);
   const location=phoneLocation(input.position,d,now,live?250:70);
   const ttl=live?LIVE_PHONE_LOCATION_TTL_MS:LIVE_GPS_AGE_MS;
   const previousValidUntil=(d.lastCheckInAt?.getTime()??0)+ttl;
   // A low-accuracy reading is not proof of leaving the area. An existing
   // lease can coast to its original freshness deadline, but no new lease
   // is offered and the previous check-in timestamp is not extended.
   if(location==="unavailable"&&d.locationState==="inside"&&previousValidUntil>now.getTime())
    return {d,location:"inside" as const,lease:null,keepCurrent:true,locationValidUntil:previousValidUntil};
   // Do not extend verification from a cached reading. Its reported accuracy
   // must fit entirely within the geofence before a new slot can start.
   const lastCheckInAt=live&&location==="inside"?new Date(Math.min(+now,Date.parse(input.position.observedAt))):now;
   await tx.phonePilotDevice.update({where:{id:d.id},data:{lastCheckInAt,locationState:location}});
   if(location!=="inside"){
    await stopCampaignPhonePlayback(tx,d.id);
    await cancelPilotPlayback(tx,{deviceId:d.id,mode,actorId:p.userId});
    await tx.phonePilotDevice.update({where:{id:d.id},data:testClear});
    return {d,location,lease:null};
   }
   if(live){
    const current={...d,locationState:location,lastCheckInAt};
    const partialCapable=input.partialCapable===true;
    const retained=input.currentLeaseId?await retainCampaignPhoneLease(tx,current,input.currentLeaseId,now,partialCapable):null;
    const lease=retained?null:await nextCampaignPhoneLease(tx,current,now,undefined,undefined,input.repeatCapable===true,partialCapable);
    const playbackId=retained?.id??lease?.id;
    // GPS heartbeats do not imply trail consent or proof that a clip was visible.
    if(playbackId&&input.activePlaybackId===playbackId&&d.playerLockedAt)
      await savePlaybackTrailPoint(tx,playbackId,input.position,new Date());
    // First delivery must not wait for two Cloudinary lookups. Prep the next
    // clip once the client has actually received its first lease.
    const warmPredecessor=retained?.id??(!input.lightweightCapable?lease?.id:undefined);
    const nextLease=input.handoffCapable&&warmPredecessor
      ? await prepareCampaignPhoneHandoff(tx,current,warmPredecessor,new Date(),partialCapable):null;
    return {d,location,lease,nextLease,retained,locationValidUntil:+lastCheckInAt+ttl};
   }
   if(d.testRequestedAt&&now.getTime()-d.testRequestedAt.getTime()<45_000){
    const lease=d.testLeaseId??randomUUID(),end=d.testExpiresAt??new Date(now.getTime()+30_000);
    if(end>now){
     if(!d.testLeaseId)await tx.phonePilotDevice.update({where:{id:d.id},data:{testLeaseId:lease,testStartedAt:now,testExpiresAt:end}});
     return {d,location,lease:{id:lease,orderId:null,url:"/phone-pilot-test.webm",expiresAt:end.toISOString(),durationMs:TEST_DURATION_MS},locationValidUntil:now.getTime()+LIVE_GPS_AGE_MS};
    }
   }
   return {d,location,lease:null,locationValidUntil:now.getTime()+LIVE_GPS_AGE_MS};
  });
  const locationResponse=()=>({location:result.location,playerLocked:!!result.d.playerLockedAt,
   ...(result.locationValidUntil?{locationValidForMs:Math.max(0,result.locationValidUntil-Date.now())}:{}),
   ...(result.keepCurrent?{keepCurrent:true}:{}),...(result.nextLease?{nextLease:result.nextLease}:{}),...(result.retained?{retained:result.retained}:{})});
  if(result.location!=="inside"||result.lease||result.keepCurrent||!bookingEnabled(mode)||liveTestDisabled(mode))return write(res,{...locationResponse(),lease:result.lease});
  const lease=await nextPilotLease(db,{deviceId:result.d.id,mode,actorId:p.userId,authorize:async tx=>{
   const d=await screen(tx,{id:result.d.id,userId:p.userId});
   authorizeDriver(d,p.userId,input.token,true);
   if(d.testRequestedAt&&Date.now()-d.testRequestedAt.getTime()<45_000)throw badLease();
  }});
  write(res,{...locationResponse(),lease});
 }));
 router.post("/phone-pilot/player/complete",validateBody(completeInput),route(async(req,res)=>{
  const {p,mode}=await auth(req,"DRIVER");const input=completeInput.parse(req.body);
  const check=await serializableTransaction(db,async tx=>{
   const d=await lockDevice(tx,{userId:p.userId});
   authorizeDriver(d,p.userId,input.token,true);
   const now=new Date();
   if(liveTestDisabled(mode)&&await completeCampaignPhoneLease(tx,d,input.leaseId,now,input.completedPlays,input.endBlock===true,input.completedPartial===true)){
    await promoteCampaignPhoneHandoff(tx,d,input.leaseId,now);
    return {id:d.id,test:true};
   }
   if(input.completedPlays!==undefined||input.endBlock||input.completedPartial)throw badLease();
   if(d.testLeaseId!==input.leaseId)return {id:d.id,test:false};
   if(!d.testStartedAt||!d.testExpiresAt||d.testExpiresAt<=now||
      now.getTime()-d.testStartedAt.getTime()<TEST_DURATION_MS-250)throw badLease();
   await tx.phonePilotDevice.update({where:{id:d.id},data:{...testClear,testPlayedAt:now}});
   await tx.auditEvent.create({data:{actorUserId:p.userId,action:"phone_pilot.test_completed",resourceType:"phone_pilot",resourceId:d.id}});
   return {id:d.id,test:true};
  });
  if(check.test)return write(res,{ok:true});
  if(!bookingEnabled(mode))throw checkoutUnavailable();
  write(res,await finishPilotLease(db,{deviceId:check.id,mode,actorId:p.userId,leaseId:input.leaseId,
   authorize:async tx=>authorizeDriver(await screen(tx,{id:check.id,userId:p.userId}),p.userId,input.token,true)}));
 }));
 router.post("/phone-pilot/player/stop",validateBody(tokenInput),route(async(req,res)=>{
  const {p,mode}=await auth(req,"DRIVER");const input=tokenInput.parse(req.body);
  await serializableTransaction(db,async tx=>{
   const d=await lockDevice(tx,{userId:p.userId});authorizeDriver(d,p.userId,input.token);
   await stopCampaignPhonePlayback(tx,d.id);
   await cancelPilotPlayback(tx,{deviceId:d.id,mode,actorId:p.userId});
   await tx.phonePilotDevice.update({where:{id:d.id},data:{...testClear,lastCheckInAt:null,locationState:null}});
  });
  write(res,{ok:true});
 }));
 return router;
}
