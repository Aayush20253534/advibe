import type { Prisma, ScreenPlacement } from "@prisma/client";
import { Router,type Request,type Response,type NextFunction } from "express";
import type { Logger } from "pino";
import type { AppConfig } from "../../config/env.js";
import type { AuthDependencies } from "../auth/routes.js";
import { resolvePrincipal,requireRole,requireBusinessMembership } from "../auth/policy.js";
import { mutation } from "../pricing/guard.js";
import { executeIdempotent } from "../drivers/idempotency.js";
import { HttpError } from "../../lib/http-error.js";
import { validateBody } from "../../middleware/validate.js";
import { createCampaignInput,windowMinutes,validateSchedule,uuid } from "./schemas.js";
import { atUtc } from "../pricing/schemas.js";
import { validatePlanning } from "./planning.js";
import { assertSlotCreativeDuration,enforceSlotWindow } from "./slot-creative.js";
import { bmaReviewSelection,bmaReviewView,bmaStageFilter,campaignDeliveryRows,campaignViewsByHold } from "./bma-review.js";
import { assertPendingCreative } from "./pending-creative.js";
import { campaignResponse } from "./serializer.js";
import { createCampaignWorkflowRouter } from "./workflow.js";
import { dashboardSummary } from "./dashboard.js";
const safe=(f:(q:Request,s:Response)=>Promise<void>)=>(q:Request,s:Response,n:NextFunction):void=>{
 void f(q,s).catch(n);};
const principal=async(q:Request,a:AuthDependencies)=>{
 const p=await resolvePrincipal(q,a.db,a.settings);requireRole(p,"ADVERTISER","ADMIN");return p;};
function id(req:Request){
 const x=uuid.safeParse(req.params.campaignId);
 if(!x.success)throw new HttpError(404,"NOT_FOUND","Campaign unavailable");
 return x.data;
}
export function safeSchedule(start:string,end:string,days:number[],time?:{start:string;end:string},
 submission=false){
 try{validateSchedule(start,end,days,submission);return windowMinutes(time);}
 catch{throw new HttpError(422,"SCHEDULE_INVALID","Invalid campaign schedule");}
}
export function createCampaignRouter(config:AppConfig,auth:AuthDependencies,logger?:Logger):Router{
 const {db,settings}=auth;const router=Router();
 router.post("/campaigns",validateBody(createCampaignInput),safe(async(req,res)=>{
  const p=await principal(req,auth);requireRole(p,"ADVERTISER");
  mutation(req,config,p,settings.secret);
  const input=createCampaignInput.parse(req.body);
  const minutes=safeSchedule(input.startDate,input.endDate,input.weekdays,enforceSlotWindow(input.planning?.slotDurationSeconds,input.timeWindow));
  await requireBusinessMembership(db,p,input.businessId,["OWNER","MANAGER"]);
  const created=await executeIdempotent(db,p,req.get("idempotency-key"),
   "/api/v1/campaigns","POST",input,async tx=>{
    const member=await tx.businessMembership.findUnique({where:{
     businessId_userId:{businessId:input.businessId,userId:p.userId}},
     include:{business:true}});
    if(!member||member.revokedAt||!["OWNER","MANAGER"].includes(member.role)||
      member.business.archivedAt)
     throw new HttpError(404,"NOT_FOUND","Business unavailable");
    const creative=input.creativeId?await tx.creative.findFirst({where:{id:input.creativeId,
     ownerBusinessId:input.businessId},include:{asset:true}}):null;
    if(input.creativeId&&!creative)throw new HttpError(422,"CREATIVE_NOT_OWNED","Business creative required");
    if(creative)assertSlotCreativeDuration(input.planning?.slotDurationSeconds,creative);
    await validatePlanning(tx,input.planning,creative?.placement??"BIKE_REAR",config.nodeEnv==="production",
     member.business.ownerUserId===p.userId?input.businessId:undefined);
    await assertPendingCreative(tx,input.businessId,input.planning?.pendingMediaAssetId,!!input.planning?.slotSelection);
    const c=await tx.campaign.create({data:{ownerBusinessId:input.businessId,
     createdByUserId:p.userId,title:input.title,creativeId:creative?.id??null,
     startDate:atUtc(input.startDate),endDate:atUtc(input.endDate),
     weekdays:input.weekdays,...minutes,...(input.planning?{planning:input.planning}:{})}});
    await tx.auditEvent.create({data:{actorUserId:p.userId,action:"campaign.created",
     resourceType:"campaign",resourceId:c.id}});
    return c.id;
   });
  const c=await db.campaign.findUniqueOrThrow({where:{id:created.resourceId}});
  res.status(201).json({data:campaignResponse(c)});
 }));
 router.get("/campaigns",safe(async(req,res)=>{
  const p=await principal(req,auth);
  const allowed=new Set(["limit","cursor","businessId","status","q","placement","sort"]);
  if(Object.keys(req.query).some(k=>!allowed.has(k)))
   throw new HttpError(422,"VALIDATION_ERROR","Unsupported filter");
  const limit=req.query.limit===undefined?20:Number(req.query.limit);
  if(typeof req.query.limit==="object"||!Number.isInteger(limit)||limit<1||limit>100)
   throw new HttpError(422,"VALIDATION_ERROR","Invalid limit");
  const businessId=req.query.businessId,cursor=req.query.cursor,status=req.query.status;
  if(businessId!==undefined&&(typeof businessId!=="string"||!uuid.safeParse(businessId).success))
   throw new HttpError(422,"VALIDATION_ERROR","Invalid business");
  if(cursor!==undefined&&(typeof cursor!=="string"||!uuid.safeParse(cursor).success))
   throw new HttpError(422,"VALIDATION_ERROR","Invalid cursor");
  const states=["draft","submitted","changes_requested","approved","rejected","cancelled"];
  if(status!==undefined&&(typeof status!=="string"||!states.includes(status)))
   throw new HttpError(422,"VALIDATION_ERROR","Invalid status");
  if(p.role==="ADVERTISER"&&businessId)
   await requireBusinessMembership(db,p,businessId as string);
  const q=req.query.q,placement=req.query.placement,sort=req.query.sort;
  if(q!==undefined&&(typeof q!=="string"||q.trim().length>100)||placement!==undefined&&(typeof placement!=="string"||!["bike_rear","car_interior","auto_rear","auto_side","car_rear","helmet"].includes(placement))||sort!==undefined&&(typeof sort!=="string"||!["newest","oldest"].includes(sort)))throw new HttpError(422,"VALIDATION_ERROR","Invalid campaign filters");
  const needle=typeof q==="string"?q.trim().replace(/[\\%_]/g,ch=>"\\"+ch):"";
  const now=new Date();
  const legacyStatus=status?{status:(String(status).toUpperCase() as "DRAFT"|"SUBMITTED"|"CHANGES_REQUESTED"|"APPROVED"|"REJECTED"|"CANCELLED")}:null;
  const state:Prisma.CampaignWhereInput=status==="draft"?{AND:[{status:"DRAFT"},{NOT:{OR:[bmaStageFilter(now,"submitted"),bmaStageFilter(now,"approved")]}}]}:
   (status==="submitted"||status==="approved")?{OR:[legacyStatus!,bmaStageFilter(now,status)]}:legacyStatus??{};
  const where:Prisma.CampaignWhereInput={
   ...state,
   ...(businessId?{ownerBusinessId:businessId as string}:{}),
   ...(needle?{title:{contains:needle,mode:"insensitive"}}:{}),
   ...(placement?{creative:{placement:String(placement).toUpperCase() as ScreenPlacement}}:{}),
   ...(p.role==="ADVERTISER"?{business:{archivedAt:null,
    memberships:{some:{userId:p.userId,revokedAt:null}}}}:{}),
  };
  if(cursor){
   const anchor=await db.campaign.findFirst({where:{AND:[where,{id:cursor as string}]},select:{id:true,createdAt:true}});
   if(!anchor)throw new HttpError(422,"VALIDATION_ERROR","Invalid campaign cursor");
   const cmp=sort==="newest"?"lt":"gt";
   where.AND=[...(Array.isArray(where.AND)?where.AND:[]),...(sort?[{OR:[{createdAt:{[cmp]:anchor.createdAt}},{createdAt:anchor.createdAt,id:{[cmp]:anchor.id}}]}]:[{id:{gt:anchor.id}}])];
  }
  const orderBy:Prisma.CampaignOrderByWithRelationInput[]=sort?[{createdAt:sort==="newest"?"desc":"asc"},{id:sort==="newest"?"desc":"asc"}]:[{id:"asc"}];
  const list=await db.campaign.findMany({where,orderBy,take:limit+1,include:{creative:{select:{id:true,title:true,placement:true,approval:true,ownerBusinessId:true,mediaAssetId:true,reviewReason:true,createdAt:true}},campaignBmaHolds:bmaReviewSelection(now)}});
  const page=list.slice(0,limit);
  const holds=page.flatMap(c=>c.campaignBmaHolds);
  const delivery=await campaignDeliveryRows(db,holds);
  const views=await campaignViewsByHold(db,holds,delivery).catch(()=>null);
  const deliveryFor=(id:string)=>{const row=delivery.get(id);return row?{...row,viewRange:views?.get(id)??null}:null;};
  res.set("Cache-Control","private, no-store").json({data:page.map(c=>({...campaignResponse(c),bmaReview:bmaReviewView(c.campaignBmaHolds),delivery:deliveryFor(c.campaignBmaHolds[0]?.id??""),creative:c.creative?.ownerBusinessId===c.ownerBusinessId?{...c.creative,placement:c.creative.placement.toLowerCase(),approval:c.creative.approval.toLowerCase(),createdAt:c.creative.createdAt.toISOString()}:null})),meta:{limit,
   nextCursor:list.length>limit?page[page.length-1]?.id??null:null}});
 }));
 // My Campaigns counts must not depend on Dashboard's finance, inventory or coverage queries.
 router.get("/reports/campaign-summary",safe(async(req,res)=>{
  const p=await principal(req,auth);requireRole(p,"ADVERTISER");
  const businessId=req.query.businessId;
  if(Object.keys(req.query).some(k=>k!=="businessId")||typeof businessId!=="string"||!uuid.safeParse(businessId).success)
   throw new HttpError(422,"VALIDATION_ERROR","A valid business is required");
  await requireBusinessMembership(db,p,businessId);
  const scope={ownerBusinessId:businessId,business:{archivedAt:null,memberships:{some:{userId:p.userId,revokedAt:null}}}};
  const now=new Date();
  const [states,processing,approved]=await db.$transaction(async tx=>Promise.all([
   tx.campaign.groupBy({by:["status"],where:scope,_count:{_all:true}}),
   tx.campaign.count({where:{AND:[scope,bmaStageFilter(now,"submitted")]}}),
   tx.campaign.count({where:{AND:[scope,bmaStageFilter(now,"approved")]}}),
  ]),{isolationLevel:"RepeatableRead"});
  const statusCounts:Record<string,number>=Object.fromEntries(states.map(row=>[row.status.toLowerCase(),row._count._all]));
  if(processing||approved)statusCounts.draft=Math.max(0,(statusCounts.draft??0)-processing-approved);
  if(processing)statusCounts.submitted=(statusCounts.submitted??0)+processing;
  if(approved)statusCounts.approved=(statusCounts.approved??0)+approved;
  res.set("Cache-Control","private, no-store").json({data:{
   businessId,total:states.reduce((sum,row)=>sum+row._count._all,0),statusCounts,
  }});
 }));
 router.get("/reports/dashboard",safe(async(req,res)=>{
  const p=await principal(req,auth);requireRole(p,"ADVERTISER");
  const businessId=req.query.businessId;
  if(Object.keys(req.query).some(k=>k!=="businessId")||typeof businessId!=="string"||!uuid.safeParse(businessId).success)
   throw new HttpError(422,"VALIDATION_ERROR","A valid business is required");
  await requireBusinessMembership(db,p,businessId);
  const data=await dashboardSummary(db,p.userId,businessId,(section,code)=>
   logger?.warn({requestId:res.locals.requestId,section,code},"dashboard subsection unavailable"));
  res.set("Cache-Control","private, no-store").json({data});
 }));
 router.get("/campaigns/:campaignId",safe(async(req,res)=>{
  const p=await principal(req,auth);
  const c=await db.campaign.findUnique({where:{id:id(req)},include:{campaignBmaHolds:bmaReviewSelection(new Date())}});
  if(!c)throw new HttpError(404,"NOT_FOUND","Campaign unavailable");
  if(p.role==="ADVERTISER")await requireBusinessMembership(db,p,c.ownerBusinessId);
  res.set("Cache-Control","private, no-store").json({data:{...campaignResponse(c),bmaReview:bmaReviewView(c.campaignBmaHolds)}});
 }));
 router.use(createCampaignWorkflowRouter(config,auth));
 return router;
}
