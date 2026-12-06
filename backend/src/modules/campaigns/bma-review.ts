import type { Prisma } from "@prisma/client";

function active(now:Date):Prisma.CampaignBmaHoldWhereInput{
 return {expiresAt:{gt:now},decisions:{none:{kind:{in:["REJECTED","CANCELLED"]}}}};
}
export function bmaStageFilter(now:Date,stage:"submitted"|"approved"):Prisma.CampaignWhereInput{
 const review=stage==="approved"?{some:{kind:"APPROVED"}}:{none:{kind:"APPROVED"}};
 return {status:"DRAFT",campaignBmaHolds:{some:{AND:[active(now),{decisions:review}]}}};
}
export function bmaReviewSelection(now:Date){
 return {where:active(now),orderBy:[{createdAt:"desc"},{id:"desc"}],take:1,
  select:{expiresAt:true,decisions:{where:{kind:"APPROVED"},select:{id:true},take:1}}} satisfies Prisma.Campaign$campaignBmaHoldsArgs;
}
export function bmaReviewView(holds:Array<{expiresAt:Date;decisions:Array<{id:string}>}>){
 const hold=holds[0];
 return hold?{stage:hold.decisions.length?"approved_waiting_for_screens" as const:"processing" as const,
  expiresAt:hold.expiresAt.toISOString()}:null;
}
