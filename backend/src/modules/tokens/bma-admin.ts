import {canReceiveAdvertiserBma} from "./onboarding-eligibility.js";
import {Prisma} from "@prisma/client";
import {Router,type Request,type Response,type NextFunction} from "express";
import {z} from "zod";
import type {AppConfig} from "../../config/env.js";
import {serializableTransaction} from "../../db/transaction.js";
import {HttpError} from "../../lib/http-error.js";
import {validateBody} from "../../middleware/validate.js";
import {requireAdminToolMfa} from "../auth/policy.js";
import type {AuthDependencies} from "../auth/routes.js";
import {takeAuthRateSlot} from "../auth/throttle.js";
import {admin,mutation} from "../pricing/guard.js";
import {bmaReferralCodeVariants,referralCodeSchema,shortBmaAccountId} from "./account-id.js";
import {allocateBma,bmaCreditGrants,sumBmaGrants} from "./bma-balance.js";
import {promotionalExpiry} from "./promo-expiry.js";

const safe=(f:(q:Request,s:Response)=>Promise<void>)=>
 (q:Request,s:Response,n:NextFunction):void=>{void f(q,s).catch(n);};
const uuid=z.uuid();
const adminGrantExpiry=(now:Date)=>promotionalExpiry(
 process.env.BMA_ADMIN_GRANT_EXPIRY??process.env.BMA_PROMOTIONAL_EXPIRY,now,
);
const lookup=z.strictObject({account:z.string().trim().min(1).max(65)});
const adjustmentLimits={grant:1_000_000,deduct:10_000} as const;
const adjustmentInput=z.strictObject({
 delta:z.number().int().min(-adjustmentLimits.deduct).max(adjustmentLimits.grant).refine(x=>x!==0,"Enter a nonzero change"),
 reason:z.string().trim().min(12).max(240).regex(/^[^\u0000-\u001f\u007f]+$/,"Enter a single-line audit reason"),
});
const adminEntry={
 id:true,delta:true,reason:true,createdAt:true,expiresAt:true,adminUserId:true,
} satisfies Prisma.BmaAdminAdjustmentSelect;
const adjustmentView=(x:{id:string;delta:number;reason:string;createdAt:Date;expiresAt:Date|null;adminUserId:string})=>({
 id:x.id,delta:x.delta,reason:x.reason,createdAt:x.createdAt.toISOString(),
 expiresAt:x.expiresAt?.toISOString()??null,adminUserId:x.adminUserId,
});

function accountFilter(account:string):Prisma.UserWhereInput{
 const id=uuid.safeParse(account),code=referralCodeSchema.safeParse(account);
 if(id.success)return {id:id.data};
 if(code.success){
  const candidates=bmaReferralCodeVariants(code.data);
  return {OR:[{bmaAccountCode:{in:candidates}},{bmaLegacyReferralCode:{in:candidates}},{bmaPreviousAccountCode:{in:candidates}}]};
 }
 throw new HttpError(422,"VALIDATION_ERROR","Enter an advertiser account ID or user UUID");
}

export function createBmaAdminRouter(config:AppConfig,{db,settings}:AuthDependencies):Router {
 const router=Router();
 router.get("/admin/bma",safe(async(req,res)=>{
  requireAdminToolMfa(await admin(req,db,settings),settings,"bma-read");
  const parsed=lookup.safeParse(req.query);
  if(!parsed.success)throw new HttpError(422,"VALIDATION_ERROR","Enter an advertiser account ID or user UUID");
  const where=accountFilter(parsed.data.account);
  const data=await db.$transaction(async tx=>{
   const matches=await tx.user.findMany({where:{...where,role:"ADVERTISER"},take:2,
    select:{id:true,displayName:true,bmaAccountCode:true,status:true}});
   if(matches.length>1)throw new HttpError(409,"ACCOUNT_AMBIGUOUS","Use this advertiser's unique user UUID instead");
   const account=matches[0];
   if(!account)throw new HttpError(404,"NOT_FOUND","Advertiser account not found");
   const now=new Date();
   const [grants,adjustments,canGrant]=await Promise.all([
    bmaCreditGrants(tx,account.id,now),
    tx.bmaAdminAdjustment.findMany({where:{targetUserId:account.id},select:adminEntry,
     orderBy:[{createdAt:"desc"},{id:"desc"}],take:51}),
    canReceiveAdvertiserBma(tx,account.id),
   ]);
   const totals={signup:0n,referral:0n,admin:0n};
   for(const x of grants)totals[x.sourceKind==="ADMIN"?"admin":x.sourceKind==="SIGNUP"?"signup":"referral"]+=BigInt(x.remaining);
   return {account:{
     id:account.id,displayName:account.displayName,accountCode:account.bmaAccountCode?shortBmaAccountId(account.bmaAccountCode):null,
     status:account.status.toLowerCase(),canGrant,
    },
    balance:sumBmaGrants(grants).toString(),asOf:now.toISOString(),nextExpiry:grants[0]?.expiresAt?.toISOString()??null,
    availableBySource:{signup:totals.signup.toString(),referral:totals.referral.toString(),admin:totals.admin.toString()},
    adjustments:adjustments.slice(0,50).map(adjustmentView),olderAdjustments:adjustments.length>50,
    grantPolicyReady:adminGrantExpiry(now)!==undefined,adjustmentLimits,
   };
  },{isolationLevel:"RepeatableRead"});
  res.set("Cache-Control","private, no-store").json({data});
 }));
 router.post("/admin/bma/:userId/adjustments",validateBody(adjustmentInput),safe(async(req,res)=>{
  const p=await admin(req,db,settings);
  const {delta,reason}=adjustmentInput.parse(req.body);
  requireAdminToolMfa(p,settings,delta>0?"bma-grant":"bma-deduct");
  mutation(req,config,p,settings.secret);
  const id=uuid.safeParse(req.params.userId);
  if(!id.success)throw new HttpError(404,"NOT_FOUND","Advertiser account not found");
  const targetUserId=id.data;
  const requestKey=req.get("idempotency-key");
  if(!requestKey||!/^[A-Za-z0-9][A-Za-z0-9_-]{7,127}$/.test(requestKey))
   throw new HttpError(422,"IDEMPOTENCY_REQUIRED","Valid Idempotency-Key required (8-128 characters)");
  await takeAuthRateSlot(db,settings,"admin-bma-adjustment",p.userId,30,300);
  const where={adminUserId_requestKey:{adminUserId:p.userId,requestKey}};
  // Idempotency lives with the adjustment and cannot expire or be replayed against a different wallet.
  function checkReplay<T extends {targetUserId:string;delta:number;reason:string}>(entry:T){
   if(entry.delta!==delta||entry.reason!==reason||entry.targetUserId!==targetUserId)
    throw new HttpError(409,"IDEMPOTENCY_CONFLICT","Idempotency-Key cannot be reused for different input");
   return {entry,replayed:true};
  }
  const result=await serializableTransaction(db,async tx=>{
   const prior=await tx.bmaAdminAdjustment.findUnique({where});
   if(prior)return checkReplay(prior);
   const target=await tx.user.findFirst({where:{id:targetUserId,role:"ADVERTISER"},
    select:{id:true}});
   if(!target)throw new HttpError(404,"NOT_FOUND","Advertiser account not found");
   if(delta>0&&!await canReceiveAdvertiserBma(tx,targetUserId))
    throw new HttpError(409,"INELIGIBLE_FOR_BMA_GRANT","Advertiser onboarding must be fully completed and approved before BMA can be added.");
   const now=new Date(),expiresAt=delta>0?adminGrantExpiry(now):null;
   if(expiresAt===undefined)
    throw new HttpError(503,"BMA_EXPIRY_POLICY_REQUIRED","Configure the promotional expiry policy before adding credits");
   const grants=await bmaCreditGrants(tx,targetUserId,now);
   const before=sumBmaGrants(grants);
   if(before+BigInt(delta)<0n)
    throw new HttpError(409,"INSUFFICIENT_BMA","Deduction exceeds the available BMA balance");
   const deductions=delta<0?allocateBma(grants,BigInt(-delta),targetUserId)
    .map(({sourceKind,sourceId,credits})=>({sourceKind,sourceId,credits})):[];
   const entry=await tx.bmaAdminAdjustment.create({data:{
    targetUserId,adminUserId:p.userId,requestKey,delta,reason,createdAt:now,expiresAt,
   }});
   // Keep this insert a single Prisma operation so PostgreSQL write conflicts
   // retain their retryable error code instead of a nested mutation error.
   if(deductions.length)await tx.bmaAdminDeduction.createMany({data:deductions.map(deduction=>({...deduction,adjustmentId:entry.id}))});
   await tx.auditEvent.create({data:{actorUserId:p.userId,action:"admin.bma_adjusted",
    resourceType:"bma_admin_adjustment",resourceId:entry.id,metadata:{
     targetUserId,delta,adminVerification:p.mfaVerifiedAt?"mfa":"pilot_password",balanceBefore:before.toString(),balanceAfter:(before+BigInt(delta)).toString(),
     expiresAt:expiresAt?.toISOString()??null,
    },
   }});
   return {entry,replayed:false};
  }).catch(async(error:unknown)=>{
   if(!(error instanceof Prisma.PrismaClientKnownRequestError)||error.code!=="P2002")throw error;
   const prior=await db.bmaAdminAdjustment.findUnique({where});
   if(!prior)throw error;
   return checkReplay(prior);
  });
  res.set("Cache-Control","private, no-store").status(result.replayed?200:201).json({data:adjustmentView(result.entry)});
 }));
 return router;
}
