import type { Prisma } from "@prisma/client";
import {campaignBmaCommitted} from "../campaign-slots/checkout-state.js";
import {screenDeliveryStage} from "../campaign-slots/screen-window.js";

function active(now:Date):Prisma.CampaignBmaHoldWhereInput{
 return campaignBmaCommitted(now);
}
export function bmaStageFilter(now:Date,stage:"submitted"|"approved"):Prisma.CampaignWhereInput{
 const review=stage==="approved"?{some:{kind:"APPROVED"}}:{none:{kind:"APPROVED"}};
 return {status:"DRAFT",campaignBmaHolds:{some:{AND:[active(now),{decisions:review}]}}};
}
export function bmaReviewSelection(now:Date){
 return {where:active(now),orderBy:[{createdAt:"desc"},{id:"desc"}],take:1,
  select:{expiresAt:true,snapshot:true,paymentCapturedAt:true,screenPlays:{where:{OR:[{state:"delivered"},{confirmedPlays:{gt:0}},{state:"running",leaseExpiresAt:{gt:now}}]},select:{id:true},take:1},decisions:{where:{kind:"APPROVED"},select:{id:true},take:1}}} satisfies Prisma.Campaign$campaignBmaHoldsArgs;
}
export function bmaReviewView(holds:Array<{expiresAt:Date;snapshot:unknown;paymentCapturedAt:Date|null;screenPlays:Array<{id:string}>;decisions:Array<{id:string}>}>){
 const hold=holds[0];
 const stage=hold?.paymentCapturedAt&&hold.decisions.length?screenDeliveryStage(hold.snapshot,hold.screenPlays.length>0,new Date()):null;
 return hold?{stage:stage??(hold.decisions.length?"approved_waiting_for_screens" as const:"processing" as const),
  expiresAt:hold.expiresAt.toISOString()}:null;
}
