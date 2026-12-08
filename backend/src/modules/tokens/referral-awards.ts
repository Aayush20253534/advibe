import {bmaReferralCodeVariants} from "./account-id.js";
import type {Prisma} from "@prisma/client";
import {BMA_REFERRAL_POLICY_VERSION,BMA_REFERRAL_RECEIVER_CREDITS,referralCredits} from "./referral-policy.js";
import {promotionalExpiry} from "./promo-expiry.js";
import {completedAdvertiserOnboarding,ownedOnboardingBusiness} from "./onboarding-eligibility.js";

export async function eligibleReferrer(tx:Prisma.TransactionClient,receiver:{id:string;createdAt:Date},code:string){
 const codes=bmaReferralCodeVariants(code);
 const referrer=await tx.user.findFirst({where:{...completedAdvertiserOnboarding,id:{not:receiver.id},
  OR:[{bmaAccountCode:{in:codes}},{bmaLegacyReferralCode:{in:codes}},{bmaPreviousAccountCode:{in:codes}}],
  emailVerifiedAt:{lte:receiver.createdAt}},select:{id:true,advertiserOnboardingBusinessId:true}});
 return referrer&&await ownedOnboardingBusiness(tx,referrer.id,referrer.advertiserOnboardingBusinessId)?{id:referrer.id}:null;
}

/**
 * Called within the existing serializable onboarding decision transaction.
 * Launch explicitly opts in to the qualification basis; no approval is manufactured.
 */
export async function recordQualifiedReferral(tx:Prisma.TransactionClient,referredUserId:string,actorUserId:string,
 basis:"DOCUMENT_RECEIPT"|"MANUAL_ATTESTATION",cashfree:boolean):Promise<void>{
 const awardedAt=new Date(),expiresAt=promotionalExpiry(process.env.BMA_PROMOTIONAL_EXPIRY,awardedAt);
 if(cashfree||expiresAt===undefined||process.env.BMA_REFERRAL_QUALIFICATION!==basis)return;
 const referred=await tx.user.findFirst({where:{...completedAdvertiserOnboarding,id:referredUserId,advertiserApprovalBasis:basis},
  select:{id:true,bmaRequestedReferralCode:true,createdAt:true,advertiserOnboardingBusinessId:true}});
 if(!referred?.bmaRequestedReferralCode||!await ownedOnboardingBusiness(tx,referred.id,referred.advertiserOnboardingBusinessId))return;
 if(await tx.bmaReferralAward.findUnique({where:{referredUserId},select:{referredUserId:true}}))return;
 const referrer=await eligibleReferrer(tx,referred,referred.bmaRequestedReferralCode);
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
  credits,receiverCredits:BMA_REFERRAL_RECEIVER_CREDITS,policyVersion:BMA_REFERRAL_POLICY_VERSION,qualificationBasis:basis,createdAt:awardedAt,expiresAt,
 }});
 await tx.auditEvent.create({data:{actorUserId,action:"bma.qualified_referral_rewarded",
  resourceType:"user",resourceId:referredUserId,
  metadata:{referrerUserId:referrer.id,credits,ordinal:counter.qualifiedCount,policyVersion:BMA_REFERRAL_POLICY_VERSION,expiresAt:expiresAt?.toISOString()??null}}});
}
