import type {Prisma} from "@prisma/client";
import {BMA_REFERRAL_POLICY_VERSION,referralCredits} from "./referral-policy.js";
import {promotionalExpiry} from "./promo-expiry.js";

/**
 * Called within the existing serializable onboarding decision transaction.
 * Launch explicitly opts in to the qualification basis; no approval is manufactured.
 */
export async function recordQualifiedReferral(tx:Prisma.TransactionClient,referredUserId:string,actorUserId:string,
 basis:"DOCUMENT_RECEIPT"|"MANUAL_ATTESTATION",cashfree:boolean):Promise<void>{
 const awardedAt=new Date(),expiresAt=promotionalExpiry(process.env.BMA_PROMOTIONAL_EXPIRY,awardedAt);
 if(cashfree||expiresAt===undefined||process.env.BMA_REFERRAL_QUALIFICATION!==basis)return;
 const referred=await tx.user.findFirst({where:{id:referredUserId,role:"ADVERTISER",status:"ACTIVE",
  advertiserKycStatus:"APPROVED",advertiserKycApprovedAt:{not:null},advertiserApprovalBasis:basis,
  emailVerifiedAt:{not:null}},select:{id:true,bmaRequestedReferralCode:true,createdAt:true}});
 if(!referred?.bmaRequestedReferralCode)return;
 if(await tx.bmaReferralAward.findUnique({where:{referredUserId},select:{referredUserId:true}}))return;
 const referrer=await tx.user.findFirst({where:{id:{not:referredUserId},
  bmaAccountCode:referred.bmaRequestedReferralCode,role:"ADVERTISER",status:"ACTIVE",
  advertiserKycStatus:"APPROVED",advertiserKycApprovedAt:{not:null},
  emailVerifiedAt:{lte:referred.createdAt}},select:{id:true}});
 if(!referrer)return;
 // An atomic per-referrer counter avoids scan-based rank allocation under concurrency.
 const counter=await tx.bmaReferralCounter.upsert({
  where:{referrerUserId:referrer.id},
  update:{qualifiedCount:{increment:1}},
  create:{referrerUserId:referrer.id,qualifiedCount:1},
 });
 const credits=referralCredits(counter.qualifiedCount);
 await tx.bmaReferralAward.create({data:{
  referrerUserId:referrer.id,referredUserId,ordinal:counter.qualifiedCount,
  credits,policyVersion:BMA_REFERRAL_POLICY_VERSION,qualificationBasis:basis,createdAt:awardedAt,expiresAt,
 }});
 await tx.auditEvent.create({data:{actorUserId,action:"bma.qualified_referral_rewarded",
  resourceType:"user",resourceId:referredUserId,
  metadata:{referrerUserId:referrer.id,credits,ordinal:counter.qualifiedCount,policyVersion:BMA_REFERRAL_POLICY_VERSION,expiresAt:expiresAt?.toISOString()??null}}});
}
