import {Router,type Request,type Response,type NextFunction} from "express";
import type {Prisma} from "@prisma/client";
import {z} from "zod";
import type {AppConfig} from "../../config/env.js";
import {serializableTransaction} from "../../db/transaction.js";
import {getPilotCity} from "../../config/pilot-city.js";
import {HttpError} from "../../lib/http-error.js";
import {validateBody} from "../../middleware/validate.js";
import type {AuthDependencies} from "../auth/routes.js";
import {resolvePrincipal,requireRole,type AuthPrincipal} from "../auth/policy.js";
import {executeIdempotent} from "../drivers/idempotency.js";
import {mutation} from "../pricing/guard.js";
import {configuredStudio,estimateInput,requestInput,studioEstimate} from "./catalogue.js";

const uuid=z.string().uuid();
const review=z.strictObject({decision:z.enum(["REVIEWED","DECLINED"]),reason:z.string().trim().min(5).max(320)});
const safe=(f:(req:Request,res:Response)=>Promise<unknown>)=>(req:Request,res:Response,next:NextFunction)=>{void f(req,res).catch(next);};
const summary={id:true,businessId:true,designName:true,status:true,estimate:true,createdAt:true,reviewedAt:true} as const;
const pending=(status:string)=>status==="REQUESTED";

async function membership(db:Prisma.TransactionClient,p:AuthPrincipal,businessId:string,write=false){
 const item=await db.businessMembership.findUnique({
  where:{businessId_userId:{businessId,userId:p.userId}},
  select:{role:true,revokedAt:true,business:{select:{archivedAt:true}}},
 });
 if(!item||item.revokedAt||item.business.archivedAt!==null||(write&&item.role==="VIEWER"))
  throw new HttpError(404,"NOT_FOUND","Business not found");
 return item.role;
}

export function createStudioRouter(config:AppConfig,auth:AuthDependencies):Router{
 const router=Router(),{db,settings}=auth;
 const advertiser=async (req:Request)=>{
  const p=await resolvePrincipal(req,db,settings);requireRole(p,"ADVERTISER");return p;
 };
 const reviewer=async(req:Request)=>{
  const p=await resolvePrincipal(req,db,settings);requireRole(p,"ADMIN");
  if(!p.mfaVerifiedAt)throw new HttpError(403,"MFA_REQUIRED","Authenticator verification is required to review merchandise requests");
  return p;
 };
 const businessParam=(req:Request)=>{const value=uuid.safeParse(req.params.businessId);
  if(!value.success)throw new HttpError(404,"NOT_FOUND","Business not found");return value.data;};
 const requestParam=(req:Request)=>{const value=uuid.safeParse(req.params.requestId);
  if(!value.success)throw new HttpError(404,"NOT_FOUND","Quote request not found");return value.data;};
 const send=(res:Response,data:unknown,status=200)=>res.status(status).set("Cache-Control","private, no-store").json({data});

 router.get("/businesses/:businessId/studio/catalogue",safe(async(req,res)=>{
  const p=await advertiser(req),businessId=businessParam(req);
  const role=await membership(db,p,businessId);const configured=configuredStudio();
  const pilot=configured?await getPilotCity(db):null;
  const publishedAreas=pilot?await db.zone.findMany({where:{cityId:pilot.id,state:"PUBLISHED"},select:{name:true},orderBy:{name:"asc"},take:40}):[];
  return send(res,configured?{...configured,pilotCity:pilot?{slug:pilot.slug,name:pilot.name}:null,publishedAreas:publishedAreas.map(area=>area.name),requestsEnabled:configured.requestsEnabled&&role!=="VIEWER"}
   :{version:null,variants:[],requestsEnabled:false});
 }));
 router.post("/businesses/:businessId/studio/estimate",validateBody(estimateInput),safe(async(req,res)=>{
  const p=await advertiser(req),businessId=businessParam(req);mutation(req,config,p,settings.secret);
  await membership(db,p,businessId);
  const catalogue=configuredStudio();
  if(!catalogue)throw new HttpError(503,"STUDIO_ESTIMATES_DISABLED","Merchandise estimates are not configured");
  return send(res,studioEstimate(catalogue,estimateInput.parse(req.body),businessId,await getPilotCity(db)));
 }));
 router.get("/businesses/:businessId/studio/quote-requests",safe(async(req,res)=>{
  const p=await advertiser(req),businessId=businessParam(req);
  await membership(db,p,businessId,true);
  return send(res,await db.studioQuoteRequest.findMany({where:{businessId},orderBy:[{createdAt:"desc"},{id:"desc"}],take:25,select:summary}));
 }));
 router.post("/businesses/:businessId/studio/quote-requests",validateBody(requestInput),safe(async(req,res)=>{
  const p=await advertiser(req),businessId=businessParam(req);mutation(req,config,p,settings.secret);
  await membership(db,p,businessId,true);
  const input=requestInput.parse(req.body);
  const result=await executeIdempotent(db,p,req.get("idempotency-key"),"/businesses/"+businessId+"/studio/quote-requests","POST",input,async tx=>{
   await membership(tx,p,businessId,true);
   const catalogue=configuredStudio();
   if(!catalogue?.requestsEnabled)throw new HttpError(503,"STUDIO_REQUESTS_DISABLED","Merchandise quote requests are not enabled");
   const estimate=studioEstimate(catalogue,input,businessId,await getPilotCity(tx));
   if(input.fingerprint!==estimate.fingerprint)
    throw new HttpError(409,"STUDIO_ESTIMATE_CHANGED","Refresh the estimate before requesting a review");
   const row=await tx.studioQuoteRequest.create({data:{businessId,createdById:p.userId,
    designName:input.designName,estimate}});
   await tx.auditEvent.create({data:{actorUserId:p.userId,action:"studio.quote_requested",resourceType:"studio_quote_request",resourceId:row.id}});
   return row.id;
  });
  const row=await db.studioQuoteRequest.findFirst({where:{id:result.resourceId,businessId},select:summary});
  if(!row)throw new HttpError(404,"NOT_FOUND","Quote request not found");
  return send(res,row,result.replayed?200:201);
 }));

 router.get("/admin/studio/quote-requests",safe(async(req,res)=>{
  await reviewer(req);
  const cursor=req.query.cursor===undefined?undefined:uuid.safeParse(req.query.cursor);
  if(cursor&&!cursor.success)throw new HttpError(422,"VALIDATION_ERROR","Invalid review cursor");
  const rows=await db.studioQuoteRequest.findMany({where:{status:"REQUESTED"},
   orderBy:[{createdAt:"asc"},{id:"asc"}],take:51,
   ...(cursor?.success?{cursor:{id:cursor.data},skip:1}:{}),
   select:{...summary,business:{select:{displayName:true,archivedAt:true}}}});
  return send(res,{requests:rows.slice(0,50),nextCursor:rows.length>50?rows[49]?.id:null});
 }));
 router.post("/admin/studio/quote-requests/:requestId/review",validateBody(review),safe(async(req,res)=>{
  const p=await reviewer(req);mutation(req,config,p,settings.secret);
  const requestId=requestParam(req),input=review.parse(req.body);
  const result=await serializableTransaction(db,async tx=>{
   const row=await tx.studioQuoteRequest.findUnique({where:{id:requestId},select:{status:true,business:{select:{archivedAt:true}}}});
   if(!row)throw new HttpError(404,"NOT_FOUND","Quote request not found");
   if(!pending(row.status))throw new HttpError(409,"STUDIO_ALREADY_REVIEWED","Quote request was already reviewed");
   if(row.business.archivedAt!==null&&input.decision==="REVIEWED")
    throw new HttpError(409,"STUDIO_BUSINESS_ARCHIVED","An archived business request may only be declined");
   const updated=await tx.studioQuoteRequest.updateMany({where:{id:requestId,status:"REQUESTED"},
    data:{status:input.decision,reviewedById:p.userId,reviewedAt:new Date(),reviewReason:input.reason}});
   if(updated.count!==1)throw new HttpError(409,"STUDIO_ALREADY_REVIEWED","Quote request was already reviewed");
   await tx.auditEvent.create({data:{actorUserId:p.userId,action:"studio.quote_reviewed",resourceType:"studio_quote_request",
    resourceId:requestId,metadata:{decision:input.decision}}});
   return tx.studioQuoteRequest.findUniqueOrThrow({where:{id:requestId},select:summary});
  });
  return send(res,result);
 }));
 return router;
}
