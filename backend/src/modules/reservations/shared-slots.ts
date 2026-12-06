import { Prisma,type SharedSlotHold,type SharedSlotAllocation,type SharedSlotPolicy } from "@prisma/client";
import { z } from "zod";
import type { AppConfig } from "../../config/env.js";
import { HttpError } from "../../lib/http-error.js";
import { atUtc,dateString,uuid } from "../pricing/schemas.js";
import { bpsAmount,integerPaise } from "../pricing/money.js";
import { selectedServiceDates } from "./schemas.js";
import { lockScreens,HOLD_TTL_MS } from "./core.js";
type Tx=Prisma.TransactionClient;
const date=z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(s=>{const d=atUtc(s);return Number.isFinite(d.getTime())&&dateString(d)===s;});
const rate=z.int().min(1).max(1000000);
export const sharedPolicyInput=z.strictObject({screenId:uuid,serviceDate:date,expectedVersion:z.int().min(0).max(1000000),
 startMinute:z.int().min(0).max(1439),endMinute:z.int().min(1).max(1440),reservedMinutes:z.int().min(0).max(1439),
 rate10Paise:rate,rate15Paise:rate,rate30Paise:rate,taxBps:z.int().min(0).max(10000),
}).refine(x=>x.endMinute>x.startMinute+x.reservedMinutes,{message:"Operating window must have positive capacity"});
export const sharedHoldInput=z.strictObject({businessId:uuid,campaignId:uuid,
 screenIds:z.array(uuid).min(1).max(25).refine(a=>new Set(a).size===a.length),
 durationSeconds:z.union([z.literal(10),z.literal(15),z.literal(30)]),playsPerDay:z.int().min(1).max(8640)});
export function assertSharedStaging(config:AppConfig){
 if(config.nodeEnv==="production"||process.env.SHARED_SLOT_STAGING_ENABLED!=="true")
  throw new HttpError(503,"SHARED_SLOTS_DISABLED","Shared-slot booking is not enabled. Planning estimates are available.");
}
async function member(tx:Tx,businessId:string,userId:string){
 const m=await tx.businessMembership.findUnique({where:{businessId_userId:{businessId,userId}},include:{business:true}});
 if(!m||m.revokedAt||m.business.archivedAt||!["OWNER","MANAGER"].includes(m.role))throw new HttpError(404,"NOT_FOUND","Active business unavailable");
}
async function eligible(tx:Tx,ids:string[]){
 const rows=await tx.screen.findMany({where:{id:{in:ids},placement:{in:["BIKE_REAR","CAR_INTERIOR"]},state:"PAIRED",
 credential:{is:{revokedAt:null}},vehicle:{verification:"APPROVED",applications:{some:{state:"APPROVED"}}},
 location:{state:"PUBLISHED",zone:{state:"PUBLISHED",city:{state:"PUBLISHED"}}}},select:{id:true,placement:true}});
 if(rows.length!==ids.length)throw new HttpError(422,"SCREEN_UNAVAILABLE","Verified paired screens required");
 return rows;
}
const dateRange=(d:Date,now:Date)=>{
 const today=atUtc(new Date(now.getTime()+330*60000).toISOString().slice(0,10));
 const diff=(d.getTime()-today.getTime())/86400000;
 if(diff<0||diff>240)throw new HttpError(422,"CAMPAIGN_DATE_RANGE","Service date outside planning horizon");
};
async function activeShared(tx:Tx,screenId:string,serviceDate:Date,now:Date){
 return tx.sharedSlotAllocation.aggregate({where:{policy:{screenId,serviceDate},hold:{state:"HELD",expiresAt:{gt:now}}},_sum:{seconds:true}});
}
async function exclusive(tx:Tx,screenId:string,serviceDate:Date,now:Date){
 return tx.inventorySlot.count({where:{screenId,serviceDate,hold:{OR:[{state:"CONFIRMED"},{state:"HELD",expiresAt:{gt:now}}]}}});
}
export async function createSharedPolicy(tx:Tx,input:z.infer<typeof sharedPolicyInput>,userId:string){
 const serviceDate=atUtc(input.serviceDate),now=new Date();dateRange(serviceDate,now);
 await lockScreens(tx,[input.screenId]);await eligible(tx,[input.screenId]);
 const latest=await tx.sharedSlotPolicy.findFirst({where:{screenId:input.screenId,serviceDate},orderBy:{version:"desc"}});
 if((latest?.version??0)!==input.expectedVersion)throw new HttpError(409,"STALE_POLICY","Policy version changed");
 if((await activeShared(tx,input.screenId,serviceDate,now))._sum.seconds||await exclusive(tx,input.screenId,serviceDate,now))
  throw new HttpError(409,"CAPACITY_COMMITTED","Cannot revise capacity with active allocations");
 const {expectedVersion,...policy}=input;
 const row=await tx.sharedSlotPolicy.create({data:{...policy,serviceDate,version:expectedVersion+1,createdByUserId:userId}});
 await tx.auditEvent.create({data:{actorUserId:userId,action:"inventory.shared_policy_staged",resourceType:"shared_slot_policy",resourceId:row.id}});
 return row.id;
}
export async function createSharedHold(tx:Tx,input:z.infer<typeof sharedHoldInput>,userId:string){
 await lockScreens(tx,input.screenIds);await member(tx,input.businessId,userId);
 const now=new Date();
 const c=await tx.campaign.findFirst({where:{id:input.campaignId,ownerBusinessId:input.businessId},include:{creative:{include:{asset:true}}}});
 if(!c)throw new HttpError(404,"NOT_FOUND","Campaign unavailable");
 if(c.status!=="APPROVED"||!c.reviewedAt||!c.creative||c.creative.approval!=="APPROVED"||c.creative.asset.state!=="READY"||!c.creative.asset.processedSha256)
  throw new HttpError(409,"CAMPAIGN_NOT_APPROVED","Approved campaign and processed creative required");
 const review=await tx.campaignReview.findUnique({where:{campaignId_submissionNumber:{campaignId:c.id,submissionNumber:c.submissionNumber}}});
 if(review?.decision!=="APPROVED")throw new HttpError(409,"CAMPAIGN_EVIDENCE_MISSING","Campaign approval evidence required");
 if(c.creative.asset.durationMs!==null&&c.creative.asset.durationMs>input.durationSeconds*1000)
  throw new HttpError(422,"CREATIVE_DURATION_INVALID","Creative exceeds slot duration");
 const screens=await eligible(tx,input.screenIds);
 const placement=c.creative.placement;
 if(screens.some(s=>s.placement!==placement))throw new HttpError(422,"PLACEMENT_MISMATCH","Creative must match the chosen screen placement");
 const dates=selectedServiceDates(c.startDate,c.endDate,c.weekdays);
 dateRange(dates[0]!,now);dateRange(dates[dates.length-1]!,now);
 if(screens.length*dates.length>300)throw new HttpError(422,"ALLOCATION_LIMIT","Use at most 300 screen-days per staging hold");
 const seconds=input.durationSeconds*input.playsPerDay;
 const allocations:Array<{policyId:string;seconds:number;ratePaisePerPlay:number;taxBps:number;subtotalPaise:bigint;taxPaise:bigint}>=[];
 for(const screenId of [...input.screenIds].sort())for(const serviceDate of dates){
  const policy=await tx.sharedSlotPolicy.findFirst({where:{screenId,serviceDate},orderBy:{version:"desc"}});
  if(!policy)throw new HttpError(409,"SHARED_POLICY_MISSING","No staged policy for a selected screen-day");
  if(c.startMinute>policy.startMinute||c.endMinute<policy.endMinute)
   throw new HttpError(422,"SCHEDULE_MISMATCH","Campaign window must cover the staged operating window");
  if(await exclusive(tx,screenId,serviceDate,now))throw new HttpError(409,"SCREEN_CAPACITY_CONFLICT","Exclusive reservation has priority");
  const used=(await activeShared(tx,screenId,serviceDate,now))._sum.seconds??0;
  if(used+seconds>(policy.endMinute-policy.startMinute-policy.reservedMinutes)*60)
   throw new HttpError(409,"SCREEN_CAPACITY_CONFLICT","Requested rotation exceeds remaining daily capacity");
  const ratePaisePerPlay=input.durationSeconds===10?policy.rate10Paise:input.durationSeconds===15?policy.rate15Paise:policy.rate30Paise;
  const subtotalPaise=BigInt(input.playsPerDay)*BigInt(ratePaisePerPlay);
  allocations.push({policyId:policy.id,seconds,ratePaisePerPlay,taxBps:policy.taxBps,subtotalPaise,taxPaise:bpsAmount(subtotalPaise,policy.taxBps)});
 }
 const subtotalPaise=allocations.reduce((s,a)=>s+a.subtotalPaise,0n),taxPaise=allocations.reduce((s,a)=>s+a.taxPaise,0n),totalPaise=subtotalPaise+taxPaise;
 integerPaise(totalPaise);
 const hold=await tx.sharedSlotHold.create({data:{businessId:input.businessId,campaignId:c.id,createdByUserId:userId,durationSeconds:input.durationSeconds,playsPerDay:input.playsPerDay,subtotalPaise,taxPaise,totalPaise,expiresAt:new Date(now.getTime()+HOLD_TTL_MS),allocations:{createMany:{data:allocations}}}});
 await tx.auditEvent.create({data:{actorUserId:userId,action:"inventory.shared_hold_staged",resourceType:"shared_slot_hold",resourceId:hold.id}});
 return hold.id;
}
export async function releaseSharedHold(tx:Tx,id:string,userId:string,screenIds:string[]){
 await lockScreens(tx,screenIds);
 const hold=await tx.sharedSlotHold.findUniqueOrThrow({where:{id}});await member(tx,hold.businessId,userId);
 if(hold.state==="HELD"){
  const now=new Date(),expired=hold.expiresAt<=now;
  await tx.sharedSlotHold.update({where:{id},data:expired?{state:"EXPIRED"}:{state:"RELEASED",releasedAt:now}});
  await tx.auditEvent.create({data:{actorUserId:userId,action:expired?"inventory.shared_hold_expired":"inventory.shared_hold_released",resourceType:"shared_slot_hold",resourceId:id}});
 }
 return tx.sharedSlotHold.findUniqueOrThrow({where:{id},include:{allocations:{include:{policy:true}}}});
}
export function sharedHoldView(h:SharedSlotHold&{allocations:(SharedSlotAllocation&{policy:SharedSlotPolicy})[]}){
 return {id:h.id,businessId:h.businessId,campaignId:h.campaignId,payable:false,allocationPolicy:"SHARED_STAGING_ONLY",currency:"INR",
 state:(h.state==="HELD"&&h.expiresAt<=new Date()?"expired":h.state.toLowerCase()),expiresAt:h.expiresAt.toISOString(),
 durationSeconds:h.durationSeconds,playsPerDay:h.playsPerDay,subtotalPaise:integerPaise(h.subtotalPaise),taxPaise:integerPaise(h.taxPaise),totalPaise:integerPaise(h.totalPaise),
 allocations:h.allocations.map(a=>({screenId:a.policy.screenId,serviceDate:dateString(a.policy.serviceDate),policyVersion:a.policy.version,seconds:a.seconds,ratePaisePerPlay:a.ratePaisePerPlay,taxBps:a.taxBps,subtotalPaise:integerPaise(a.subtotalPaise),taxPaise:integerPaise(a.taxPaise)}))};
}
