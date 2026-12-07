import {campaignBmaCommitted} from "../campaign-slots/checkout-state.js";
import { Prisma } from "@prisma/client";
import { validatePlanning } from "./planning.js";
import { Router,type Request,type Response,type NextFunction } from "express";
import type { AppConfig } from "../../config/env.js";
import type { AuthDependencies } from "../auth/routes.js";
import { resolvePrincipal,requireRole } from "../auth/policy.js";
import { mutation } from "../pricing/guard.js";
import { serializableTransaction } from "../../db/transaction.js";
import { HttpError } from "../../lib/http-error.js";
import { validateBody } from "../../middleware/validate.js";
import { updateCampaignInput,uuid,windowMinutes,validateSchedule,
  formatMinute,planningInput } from "./schemas.js";
import { atUtc,dateString } from "../pricing/schemas.js";
import { assertSlotCreativeDuration,enforceSlotWindow } from "./slot-creative.js";
import { assertPendingCreative,pendingReceipt } from "./pending-creative.js";
import { campaignResponse } from "./serializer.js";

const handle=(fn:(q:Request,s:Response)=>Promise<void>)=>
 (q:Request,s:Response,n:NextFunction):void=>{void fn(q,s).catch(n);};
export function createCampaignEditRouter(config:AppConfig,auth:AuthDependencies):Router{
 const {db,settings}=auth;const router=Router();
 router.patch("/campaigns/:campaignId",validateBody(updateCampaignInput),handle(async(req,res)=>{
  const p=await resolvePrincipal(req,db,settings);requireRole(p,"ADVERTISER");
  mutation(req,config,p,settings.secret);
  const id=uuid.safeParse(req.params.campaignId);
  if(!id.success)throw new HttpError(404,"NOT_FOUND","Campaign unavailable");
  const input=updateCampaignInput.parse(req.body);
  const updated=await serializableTransaction(db,async tx=>{
   const c=await tx.campaign.findUnique({where:{id:id.data}});
   if(!c)throw new HttpError(404,"NOT_FOUND","Campaign unavailable");
   const member=await tx.businessMembership.findUnique({where:{
    businessId_userId:{businessId:c.ownerBusinessId,userId:p.userId}},
    include:{business:true}});
   if(!member||member.revokedAt||!["OWNER","MANAGER"].includes(member.role)||
      member.business.archivedAt)
    throw new HttpError(404,"NOT_FOUND","Campaign unavailable");
   if(!["DRAFT","CHANGES_REQUESTED"].includes(c.status))
    throw new HttpError(409,"CAMPAIGN_LOCKED","Campaign cannot be edited in this state");
   if(c.revision!==input.expectedRevision)
    throw new HttpError(409,"STALE_CAMPAIGN_REVISION","Campaign has changed");
   const start=input.startDate??dateString(c.startDate),
    end=input.endDate??dateString(c.endDate);
   const weekdays=input.weekdays??c.weekdays;
   const previous=planningInput.safeParse(c.planning).data;
   const activeHold=previous?.slotSelection?await tx.campaignBmaHold.findFirst({where:{campaignId:c.id,...campaignBmaCommitted(new Date())},select:{snapshot:true,campaignRevision:true}}):null;
   const slotDuration=input.planning?.slotDurationSeconds??previous?.slotDurationSeconds;
   const slotSelection=input.planning?.slotSelection??previous?.slotSelection;
   if(previous?.slotSelection&&slotDuration!==previous.slotDurationSeconds&&!input.planning?.slotSelection)
    throw new HttpError(422,"SLOT_REPLAN_REQUIRED","Choose a new slot selection when changing its duration");
   const nextPlanning=input.planning&&{...input.planning,
    ...(slotDuration?{slotDurationSeconds:slotDuration}:{}),...(slotSelection?{slotSelection}:{})};
   const window=enforceSlotWindow(slotDuration,input.timeWindow)??{start:formatMinute(c.startMinute),
    end:formatMinute(c.endMinute)};
   let mins:{startMinute:number;endMinute:number};
   try{validateSchedule(start,end,weekdays);mins=windowMinutes(window);}
   catch{throw new HttpError(422,"SCHEDULE_INVALID","Invalid schedule");}
   const creativeId=input.creativeId===undefined?c.creativeId:input.creativeId;
   if(!creativeId&&c.status!=="DRAFT")
    throw new HttpError(422,"CREATIVE_REQUIRED","Keep a creative attached after the campaign enters review.");
   const creative=creativeId?await tx.creative.findFirst({where:{id:creativeId,
    ownerBusinessId:c.ownerBusinessId},include:{asset:true}}):null;
   if(creativeId&&!creative)throw new HttpError(422,"CREATIVE_NOT_OWNED","Business creative required");
   if(activeHold){
    const receipt=pendingReceipt(activeHold.snapshot);
    // While funds are held, the only permitted edit is attaching the processed
    // creative for the exact original upload; no dates, terms or rates can change.
    const unchanged=(input.title===undefined||input.title===c.title)&&start===dateString(c.startDate)&&
     end===dateString(c.endDate)&&weekdays.length===c.weekdays.length&&weekdays.every((day,i)=>day===c.weekdays[i])&&
     mins.startMinute===c.startMinute&&mins.endMinute===c.endMinute;
    if(!receipt||!creative||c.creativeId||c.revision!==activeHold.campaignRevision||input.planning||
       creative.mediaAssetId!==receipt.assetId||creative.asset.sourceVersionId!==receipt.version||
       creative.asset.sourceSha256!==receipt.sha256||creative.asset.state!=="READY"||!unchanged)
     throw new HttpError(409,"CAMPAIGN_BMA_HOLD_ACTIVE","Cancel the BMA hold before changing this plan or replacing the original upload.");
   }
   if(nextPlanning)await assertPendingCreative(tx,c.ownerBusinessId,nextPlanning.pendingMediaAssetId,!!slotSelection);
   if(creative)assertSlotCreativeDuration(slotDuration,creative);
   await validatePlanning(tx,nextPlanning??(slotDuration?previous:undefined),creative?.placement??"BIKE_REAR",config.nodeEnv==="production",
    member.business.ownerUserId===p.userId?c.ownerBusinessId:undefined);
   const changed=await tx.campaign.updateMany({where:{id:c.id,
    revision:input.expectedRevision,status:{in:["DRAFT","CHANGES_REQUESTED"]}},
    data:{title:input.title??c.title,creativeId,
     startDate:atUtc(start),endDate:atUtc(end),weekdays,
     ...mins,...(nextPlanning?{planning:nextPlanning}:!slotDuration&&creativeId!==c.creativeId?{planning:Prisma.DbNull}:{}),revision:{increment:1}}});
   if(changed.count!==1)throw new HttpError(409,"STALE_CAMPAIGN_REVISION","Concurrent update");
   await tx.auditEvent.create({data:{actorUserId:p.userId,
    action:"campaign.draft_updated",resourceType:"campaign",resourceId:c.id,
    metadata:{revision:input.expectedRevision+1}}});
   return tx.campaign.findUniqueOrThrow({where:{id:c.id}});
  });
  res.json({data:campaignResponse(updated)});
 }));
 return router;
}
