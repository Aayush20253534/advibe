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
import {bookPilotOrder,cancelPilotPlayback,decidePilotOrder,finishPilotLease,listPilotOrders,nextPilotLease,readPilotAdvertiser} from "./orders.js";

const route=(handler:(req:Request,res:Response)=>Promise<void>)=>
 (req:Request,res:Response,next:NextFunction):void=>{void handler(req,res).catch(next);};
const closed=()=>new HttpError(404,"PHONE_PILOT_UNAVAILABLE","This private pilot is unavailable for this account.");
const locked=()=>new HttpError(409,"PHONE_PILOT_BUSY","Finish or cancel the active booking before changing the phone setup.");
const inactive=()=>new HttpError(409,"PHONE_PILOT_INACTIVE","Pair again using a new code from Admin.");
const badLease=()=>new HttpError(409,"PHONE_PILOT_LEASE_EXPIRED","This playback is no longer authorized.");
const empty=z.strictObject({});
const token=z.string().regex(/^[A-Za-z0-9_-]{43}$/);
const tokenInput=z.strictObject({token});
const completeInput=z.strictObject({token,leaseId:z.uuid()});
const pairInput=z.strictObject({code:z.string().regex(/^[A-F0-9]{12}$/)});
const coords={latitude:z.number().finite().min(-90).max(90),longitude:z.number().finite().min(-180).max(180)};
const position=z.strictObject({...coords,accuracy:z.number().finite().positive().max(100_000),observedAt:z.iso.datetime()});
const locationInput=z.strictObject({token,position});
const setup=z.strictObject({...coords,name:z.string().trim().min(3).max(80),
 driverEmail:z.email().trim().toLowerCase().max(254),businessSlug:z.string().trim().min(2).max(100).regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/),
 radiusM:z.number().int().min(30).max(300),priceBma:z.number().int().min(1).max(100)});
const testAction=z.strictObject({action:z.enum(["play","stop"])});
const disconnectInput=z.strictObject({action:z.enum(["unpair","remove"])});
const decision=z.strictObject({decision:z.enum(["approve","cancel"])});
const booking=z.strictObject({creativeId:z.uuid(),expectedBma:z.string().regex(/^[1-9][0-9]{0,2}$/),expectedMode:z.enum(["sandbox","live"])});
const digest=(t:string)=>createHash("sha256").update(t).digest("hex");
const matches=(stored:string|null,t:string)=>!!stored&&/^[0-9a-f]{64}$/.test(stored)&&timingSafeEqual(Buffer.from(stored,"hex"),Buffer.from(digest(t),"hex"));
const testClear={testRequestedAt:null,testLeaseId:null,testStartedAt:null,testExpiresAt:null};
const disconnect={...testClear,tokenHash:null,pairingHash:null,pairingExpiresAt:null,lastCheckInAt:null,locationState:null};
const write=(res:Response,data:unknown,status=200)=>void res.status(status).set("Cache-Control","private, no-store").json({data});
const TEST_DURATION_MS=4_000;
const LIVE_GPS_AGE_MS=15_000;

type Mode="sandbox"|"live";
type Tx=Prisma.TransactionClient;
type DeviceReader=Pick<Tx,"phonePilotDevice">;
function modeFromEnv():Mode {
 const mode=process.env.PHONE_PILOT_MODE;
 if(mode==="sandbox")return mode;
 if(mode==="live"&&process.env.PHONE_PILOT_REAL_BMA_APPROVED==="true")return mode;
 throw closed();
}
async function device(db:DeviceReader){
 const d=await db.phonePilotDevice.findUnique({where:{singleton:1}});
 if(!d||d.removedAt)throw closed();
 return d;
}
async function lockDevice(tx:Tx){
 await tx.$queryRaw`SELECT id FROM "PhonePilotDevice" WHERE singleton=1 FOR UPDATE`;
 return device(tx);
}
/** Store only the geofence result, never the phone's actual coordinates. */
export function phoneLocation(input:z.infer<typeof position>,d:Pick<PhonePilotDevice,"latitude"|"longitude"|"radiusM">,now:Date){
 const age=now.getTime()-Date.parse(input.observedAt);
 if(age>LIVE_GPS_AGE_MS||age< -3_000||input.accuracy>Math.min(70,d.radiusM/2))return "unavailable" as const;
 const radians=(deg:number)=>deg*Math.PI/180;
 const deltaLat=radians(input.latitude-d.latitude),deltaLng=radians(input.longitude-d.longitude);
 const a=Math.sin(deltaLat/2)**2+Math.cos(radians(input.latitude))*Math.cos(radians(d.latitude))*Math.sin(deltaLng/2)**2;
 const m=12_742_000*Math.asin(Math.min(1,Math.sqrt(a)));
 // Borderline fixes don't authorize playback.
 return m+input.accuracy<=d.radiusM?"inside" as const:m-input.accuracy>d.radiusM?"outside" as const:"unavailable" as const;
}
function deviceStatus(d:PhonePilotDevice){
 if(!d.tokenHash)return "unpaired";
 if(!d.lastCheckInAt||Date.now()-d.lastCheckInAt.getTime()>LIVE_GPS_AGE_MS)return "offline";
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
   if(role==="ADMIN"&&mode==="live"&&!p.mfaVerifiedAt)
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
  const d=await db.phonePilotDevice.findUnique({where:{singleton:1}});
  if(!d)return write(res,{enabled:true,mode,device:null,orders:[]});
  if(d.removedAt)return write(res,{enabled:true,mode,device:null,orders:await listPilotOrders(db,d.id,mode)});
  const [person,business,orders]=await Promise.all([
   db.user.findUnique({where:{id:d.driverUserId},select:{email:true}}),
   db.business.findUnique({where:{id:d.businessId},select:{slug:true}}),
   listPilotOrders(db,d.id,mode),
  ]);
  write(res,{enabled:true,mode,device:{id:d.id,name:d.name,driverEmail:person?.email??"",businessSlug:business?.slug??"",
   latitude:d.latitude,longitude:d.longitude,radiusM:d.radiusM,priceBma:d.priceBma,paired:!!d.tokenHash,status:deviceStatus(d),
   lastCheckInAt:d.lastCheckInAt?.toISOString()??null,testPlayedAt:d.testPlayedAt?.toISOString()??null},orders});
 }));
 router.post("/admin/phone-pilot/configure",validateBody(setup),route(async(req,res)=>{
  const {p}=await auth(req,"ADMIN");
  const {driverEmail,businessSlug,...input}=setup.parse(req.body);
  const d=await serializableTransaction(db,async tx=>{
   const [driver,business]=await Promise.all([
    tx.user.findFirst({where:{email:driverEmail,role:"DRIVER",status:"ACTIVE",emailVerifiedAt:{not:null},passwordHash:{not:null}},select:{id:true}}),
    tx.business.findUnique({where:{slug:businessSlug},select:{id:true,ownerUserId:true}}),
   ]);
   if(!driver||!business)throw new HttpError(422,"PHONE_PILOT_ACCOUNT_REQUIRED","Choose a verified driver email and an existing advertiser business slug.");
   const owner=await tx.user.findFirst({where:{id:business.ownerUserId,role:"ADVERTISER",status:"ACTIVE",
    advertiserKycStatus:"APPROVED",advertiserKycApprovedAt:{not:null},emailVerifiedAt:{not:null},passwordHash:{not:null}},select:{id:true}});
   if(!owner)throw new HttpError(422,"PHONE_PILOT_KYC_REQUIRED","The test business must have an approved advertiser owner.");
   await tx.$queryRaw`SELECT id FROM "PhonePilotDevice" WHERE singleton=1 FOR UPDATE`;
   const existing=await tx.phonePilotDevice.findUnique({where:{singleton:1}});
   if(existing&&await tx.phonePilotOrder.count({where:activeOrders(existing.id)}))throw locked();
   const fields={...input,driverUserId:driver.id,businessId:business.id,...disconnect,testPlayedAt:null,removedAt:null};
   const made=existing?await tx.phonePilotDevice.update({where:{id:existing.id},data:fields}):
    await tx.phonePilotDevice.create({data:fields});
   await tx.auditEvent.create({data:{actorUserId:p.userId,action:"phone_pilot.configured",resourceType:"phone_pilot",resourceId:made.id}});
   return made;
  });
  write(res,{id:d.id});
 }));
 router.post("/admin/phone-pilot/disconnect",validateBody(disconnectInput),route(async(req,res)=>{
  const {p}=await auth(req,"ADMIN");const {action}=disconnectInput.parse(req.body);
  await serializableTransaction(db,async tx=>{
   const d=await lockDevice(tx);
   const now=new Date();
   const orders=await tx.phonePilotOrder.findMany({where:activeOrders(d.id),select:{id:true,mode:true,amount:true}});
   await tx.phonePilotOrder.updateMany({where:{id:{in:orders.map(o=>o.id)}},data:{state:"cancelled",cancelledAt:now}});
   if(orders.length)await tx.auditEvent.createMany({data:orders.map(o=>({actorUserId:p.userId,action:"phone_pilot.order_cancelled",
    resourceType:"phone_pilot_order",resourceId:o.id,metadata:{mode:o.mode,amount:o.amount,origin:"admin_disconnect"}}))});
   await tx.phonePilotDevice.update({where:{id:d.id},data:{...disconnect,testPlayedAt:null,removedAt:action==="remove"?now:null}});
   await tx.auditEvent.create({data:{actorUserId:p.userId,action:action==="remove"?"phone_pilot.setup_removed":"phone_pilot.unpaired",
    resourceType:"phone_pilot",resourceId:d.id}});
  });
  write(res,{ok:true});
 }));
 router.post("/admin/phone-pilot/pairing",validateBody(empty),route(async(req,res)=>{
  const {p}=await auth(req,"ADMIN");
  await takeAuthRateSlot(db,settings,"phone-pilot-code-admin",p.userId,12,600);
  const code=randomBytes(6).toString("hex").toUpperCase(),expiresAt=new Date(Date.now()+300_000);
  await serializableTransaction(db,async tx=>{
   const d=await lockDevice(tx);
   if(await tx.phonePilotOrder.count({where:activeOrders(d.id)}))throw locked();
   await tx.phonePilotDevice.update({where:{id:d.id},data:{...disconnect,testPlayedAt:null,pairingHash:digest(code),pairingExpiresAt:expiresAt}});
   await tx.auditEvent.create({data:{actorUserId:p.userId,action:"phone_pilot.pairing_issued",resourceType:"phone_pilot",resourceId:d.id}});
  });
  write(res,{code,expiresAt:expiresAt.toISOString()});
 }));
 router.post("/admin/phone-pilot/test",validateBody(testAction),route(async(req,res)=>{
  const {p,mode}=await auth(req,"ADMIN");const {action}=testAction.parse(req.body);
  await serializableTransaction(db,async tx=>{
   const d=await lockDevice(tx);
   if(action==="play"&&deviceStatus(d)!=="inside")throw new HttpError(409,"PHONE_PILOT_NOT_READY","Pair the phone and get a fresh location inside the pilot area.");
   if(action==="play"&&await tx.phonePilotOrder.count({where:activeOrders(d.id)}))throw locked();
   if(action==="stop")await cancelPilotPlayback(tx,{deviceId:d.id,mode,actorId:p.userId});
   await tx.phonePilotDevice.update({where:{id:d.id},data:{...testClear,testRequestedAt:action==="play"?new Date():null}});
   await tx.auditEvent.create({data:{actorUserId:p.userId,action:action==="play"?"phone_pilot.test_scheduled":"phone_pilot.playback_stopped",
    resourceType:"phone_pilot",resourceId:d.id}});
  });
  write(res,{ok:true});
 }));
 router.post("/admin/phone-pilot/orders/:id",validateBody(decision),route(async(req,res)=>{
  const {p,mode}=await auth(req,"ADMIN");
  const id=z.uuid().safeParse(req.params.id);if(!id.success)throw closed();
  const d=await device(db);
  const {decision:value}=decision.parse(req.body);
  write(res,await decidePilotOrder(db,{device:d,orderId:id.data,decision:value,actorId:p.userId,mode}));
 }));
 router.get("/phone-pilot/advertiser",route(async(req,res)=>{
  const {p,mode}=await auth(req,"ADVERTISER");const d=await device(db);
  write(res,await readPilotAdvertiser(db,d,p.userId,mode));
 }));
 router.post("/phone-pilot/advertiser/orders",validateBody(booking),route(async(req,res)=>{
  const {p,mode}=await auth(req,"ADVERTISER");const d=await device(db);
  const {expectedMode,creativeId,expectedBma}=booking.parse(req.body);
  if(expectedMode!==mode)throw new HttpError(409,"PHONE_PILOT_MODE_CHANGED","The pilot mode changed. Review the booking again before confirming.");
  const out=await bookPilotOrder(db,{device:d,actorId:p.userId,mode,input:{creativeId,expectedBma},key:req.get("idempotency-key")});
  write(res,out.order,out.replayed?200:201);
 }));
 router.get("/phone-pilot/player",route(async(req,res)=>{
  const {p,mode}=await auth(req,"DRIVER");const d=await device(db);
  if(d.driverUserId!==p.userId)throw closed();
  write(res,{enabled:true,mode,device:{id:d.id,name:d.name,paired:!!d.tokenHash,status:deviceStatus(d)}});
 }));
 router.post("/phone-pilot/player/pair",validateBody(pairInput),route(async(req,res)=>{
  const {p}=await auth(req,"DRIVER");const {code}=pairInput.parse(req.body);
  await takeAuthRateSlot(db,settings,"phone-pilot-pair-driver",p.userId,8,600);
  const secret=randomBytes(32).toString("base64url");
  const id=await serializableTransaction(db,async tx=>{
   const d=await lockDevice(tx);
   if(d.driverUserId!==p.userId||!d.pairingExpiresAt||d.pairingExpiresAt<=new Date()||!matches(d.pairingHash,code))throw inactive();
   await tx.phonePilotDevice.update({where:{id:d.id},data:{...disconnect,testPlayedAt:null,tokenHash:digest(secret)}});
   await tx.auditEvent.create({data:{actorUserId:p.userId,action:"phone_pilot.paired",resourceType:"phone_pilot",resourceId:d.id}});
   return d.id;
  });
  write(res,{token:secret,deviceId:id},201);
 }));
 router.post("/phone-pilot/player/check-in",validateBody(locationInput),route(async(req,res)=>{
  const {p,mode}=await auth(req,"DRIVER");const input=locationInput.parse(req.body);
  const result=await serializableTransaction(db,async tx=>{
   const d=await lockDevice(tx);
   authorizeDriver(d,p.userId,input.token);
   const now=new Date(),location=phoneLocation(input.position,d,now);
   await tx.phonePilotDevice.update({where:{id:d.id},data:{lastCheckInAt:now,locationState:location}});
   if(location!=="inside"){
    await cancelPilotPlayback(tx,{deviceId:d.id,mode,actorId:p.userId});
    await tx.phonePilotDevice.update({where:{id:d.id},data:testClear});
    return {d,location,lease:null};
   }
   if(d.testRequestedAt&&now.getTime()-d.testRequestedAt.getTime()<45_000){
    const lease=d.testLeaseId??randomUUID(),end=d.testExpiresAt??new Date(now.getTime()+30_000);
    if(end>now){
     if(!d.testLeaseId)await tx.phonePilotDevice.update({where:{id:d.id},data:{testLeaseId:lease,testStartedAt:now,testExpiresAt:end}});
     return {d,location,lease:{id:lease,orderId:null,url:"/phone-pilot-test.mp4",expiresAt:end.toISOString(),durationMs:TEST_DURATION_MS}};
    }
   }
   return {d,location,lease:null};
  });
  if(result.location!=="inside"||result.lease)return write(res,{location:result.location,lease:result.lease});
  const lease=await nextPilotLease(db,{deviceId:result.d.id,mode,actorId:p.userId,authorize:async tx=>{
   const d=await device(tx);
   authorizeDriver(d,p.userId,input.token,true);
   if(d.testRequestedAt&&Date.now()-d.testRequestedAt.getTime()<45_000)throw badLease();
  }});
  write(res,{location:result.location,lease});
 }));
 router.post("/phone-pilot/player/complete",validateBody(completeInput),route(async(req,res)=>{
  const {p,mode}=await auth(req,"DRIVER");const input=completeInput.parse(req.body);
  const check=await serializableTransaction(db,async tx=>{
   const d=await lockDevice(tx);
   authorizeDriver(d,p.userId,input.token,true);
   if(d.testLeaseId!==input.leaseId)return {id:d.id,test:false};
   const now=new Date();
   if(!d.testStartedAt||!d.testExpiresAt||d.testExpiresAt<=now||
      now.getTime()-d.testStartedAt.getTime()<TEST_DURATION_MS-250)throw badLease();
   await tx.phonePilotDevice.update({where:{id:d.id},data:{...testClear,testPlayedAt:now}});
   await tx.auditEvent.create({data:{actorUserId:p.userId,action:"phone_pilot.test_completed",resourceType:"phone_pilot",resourceId:d.id}});
   return {id:d.id,test:true};
  });
  if(check.test)return write(res,{ok:true});
  write(res,await finishPilotLease(db,{deviceId:check.id,mode,actorId:p.userId,leaseId:input.leaseId,
   authorize:async tx=>authorizeDriver(await device(tx),p.userId,input.token,true)}));
 }));
 router.post("/phone-pilot/player/stop",validateBody(tokenInput),route(async(req,res)=>{
  const {p,mode}=await auth(req,"DRIVER");const input=tokenInput.parse(req.body);
  await serializableTransaction(db,async tx=>{
   const d=await lockDevice(tx);authorizeDriver(d,p.userId,input.token);
   await cancelPilotPlayback(tx,{deviceId:d.id,mode,actorId:p.userId});
   await tx.phonePilotDevice.update({where:{id:d.id},data:{...testClear,lastCheckInAt:null,locationState:null}});
  });
  write(res,{ok:true});
 }));
 return router;
}
