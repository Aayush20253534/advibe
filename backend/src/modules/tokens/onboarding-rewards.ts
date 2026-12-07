import type {Prisma} from "@prisma/client";
import {SIGNUP_BMA_CREDITS} from "./account-id.js";
import {canReceiveAdvertiserBma} from "./onboarding-eligibility.js";
import {promotionalExpiry} from "./promo-expiry.js";
import {recordQualifiedReferral} from "./referral-awards.js";

/** Apply new advertiser awards only in the successful onboarding approval transaction. */
export async function recordAdvertiserOnboardingRewards(tx:Prisma.TransactionClient,
 userId:string,actorUserId:string,basis:"DOCUMENT_RECEIPT"|"MANUAL_ATTESTATION",cashfree:boolean){
 if(cashfree)return;
 const awardedAt=new Date(),expiresAt=promotionalExpiry(process.env.BMA_PROMOTIONAL_EXPIRY,awardedAt);
 if(expiresAt===undefined||!await canReceiveAdvertiserBma(tx,userId))return;
 if(process.env.BMA_SIGNUP_CREDITS_ENABLED==="true"){
  const account=await tx.user.findFirst({where:{id:userId,advertiserApprovalBasis:basis,bmaAccountCode:{not:null}},
   select:{id:true}});
  if(account){
   const inserted=await tx.bmaSignupCredit.createMany({
    data:[{userId,credits:SIGNUP_BMA_CREDITS,createdAt:awardedAt,expiresAt}],skipDuplicates:true,
   });
   if(inserted.count)await tx.auditEvent.create({data:{actorUserId,action:"bma.signup_credits_awarded",
    resourceType:"user",resourceId:userId,metadata:{credits:SIGNUP_BMA_CREDITS,approvalBasis:basis,expiresAt:expiresAt?.toISOString()??null}}});
  }
 }
 await recordQualifiedReferral(tx,userId,actorUserId,basis,cashfree);
}
