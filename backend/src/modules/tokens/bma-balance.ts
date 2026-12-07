import type {Prisma} from "@prisma/client";
import {campaignBmaCommitted} from "../campaign-slots/checkout-state.js";

type Tx=Prisma.TransactionClient;
type CreditSource="SIGNUP"|"REFERRER"|"RECEIVER"|"ADMIN";
type Grant={sourceKind:CreditSource;sourceId:string;remaining:number;createdAt:Date;expiresAt:Date|null};

/** Use the same transaction for wallet reads and allocations. Spend earliest expirations first. */
export async function bmaCreditGrants(tx:Tx,userId:string,now=new Date()):Promise<Grant[]>{
 const live={OR:[{expiresAt:null},{expiresAt:{gt:now}}]};
 const [signup,awards,spends,adminGrants,deductions,held,studioSpends,phonePilotSpends]=await Promise.all([
  tx.bmaSignupCredit.findFirst({where:{userId,...live}}),
  tx.bmaReferralAward.findMany({where:{...live,AND:[{OR:[{referrerUserId:userId},{referredUserId:userId,receiverCredits:{gt:0}}]}]},
   select:{referredUserId:true,referrerUserId:true,credits:true,receiverCredits:true,createdAt:true,expiresAt:true}}),
  tx.bmaCreditSpend.groupBy({by:["sourceKind","sourceId"],where:{actorUserId:userId,redemption:{reversal:{is:null}}},_sum:{credits:true}}),
  tx.bmaAdminAdjustment.findMany({where:{targetUserId:userId,delta:{gt:0},...live},
   select:{id:true,delta:true,createdAt:true,expiresAt:true}}),
  tx.bmaAdminDeduction.groupBy({by:["sourceKind","sourceId"],
   where:{adjustment:{targetUserId:userId}},_sum:{credits:true}}),
  tx.campaignBmaHoldAllocation.groupBy({by:["sourceKind","sourceId"],where:{hold:{actorUserId:userId,
   ...campaignBmaCommitted(now)}} ,_sum:{credits:true}}),
  tx.studioBmaAllocation.groupBy({by:["sourceKind","sourceId"],where:{payment:{actorUserId:userId}},_sum:{credits:true}}),
  tx.phonePilotAllocation.groupBy({by:["sourceKind","sourceId"],where:{order:{userId,mode:"live",OR:[
   {state:"delivered"},{state:{in:["processing","scheduled","running"]},expiresAt:{gt:now},
    OR:[{leaseExpiresAt:null},{leaseExpiresAt:{gt:now}}]},
  ]}},_sum:{credits:true}}),
 ]);
 const spent=new Map(spends.map(row=>[row.sourceKind+":"+row.sourceId,row._sum.credits??0]));
 for(const row of [...deductions,...held,...studioSpends,...phonePilotSpends]){
  const key=row.sourceKind+":"+row.sourceId;
  spent.set(key,(spent.get(key)??0)+(row._sum.credits??0));
 }
 const grants:Grant[]=[];
 const add=(sourceKind:CreditSource,sourceId:string,credits:number,createdAt:Date,expiresAt:Date|null)=>{
  const remaining=credits-(spent.get(sourceKind+":"+sourceId)??0);
  if(remaining>0)grants.push({sourceKind,sourceId,remaining,createdAt,expiresAt});
 };
 if(signup)add("SIGNUP",signup.userId,signup.credits,signup.createdAt,signup.expiresAt);
 for(const award of awards){
  if(award.referrerUserId===userId)add("REFERRER",award.referredUserId,award.credits,award.createdAt,award.expiresAt);
  if(award.referredUserId===userId)add("RECEIVER",award.referredUserId,award.receiverCredits,award.createdAt,award.expiresAt);
 }
 for(const grant of adminGrants)add("ADMIN",grant.id,grant.delta,grant.createdAt,grant.expiresAt);
 return grants.sort((a,b)=>(a.expiresAt?.getTime()??Number.MAX_SAFE_INTEGER)-(b.expiresAt?.getTime()??Number.MAX_SAFE_INTEGER)
  ||a.createdAt.getTime()-b.createdAt.getTime()||a.sourceId.localeCompare(b.sourceId)||a.sourceKind.localeCompare(b.sourceKind));
}

export function sumBmaGrants(grants:readonly Grant[]):bigint{
 return grants.reduce((sum,grant)=>sum+BigInt(grant.remaining),0n);
}
export async function availableBma(tx:Tx,userId:string,now=new Date()):Promise<bigint>{
 return sumBmaGrants(await bmaCreditGrants(tx,userId,now));
}

export function allocateBma(grants:readonly Grant[],amount:bigint,actorUserId:string){
 if(amount<0n||amount>sumBmaGrants(grants))throw new RangeError("Insufficient BMA credits");
 const allocations=[];
 for(const {sourceKind,sourceId,remaining} of grants){
  if(amount===0n)break;
  const credits=amount<BigInt(remaining)?Number(amount):remaining;
  allocations.push({sourceKind,sourceId,actorUserId,credits});
  amount-=BigInt(credits);
 }
 return allocations;
}
