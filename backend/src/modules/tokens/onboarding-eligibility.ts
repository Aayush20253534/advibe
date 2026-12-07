import type {Prisma} from "@prisma/client";

type Tx=Prisma.TransactionClient;

/** Approval alone is not evidence that the advertiser finished this onboarding workflow. */
export const completedAdvertiserOnboarding={
 role:"ADVERTISER",status:"ACTIVE",emailVerifiedAt:{not:null},advertiserKycStatus:"APPROVED",
 advertiserKycApprovedAt:{not:null},advertiserApprovalBasis:{in:["DOCUMENT_RECEIPT","MANUAL_ATTESTATION"]},
 advertiserProfileSavedAt:{not:null},advertiserTermsAcceptedAt:{not:null},advertiserTermsDigest:{not:null},
 advertiserOnboardingBusinessId:{not:null},
} satisfies Prisma.UserWhereInput;

export function ownedOnboardingBusiness(tx:Tx,userId:string,businessId:string|null){
 if(!businessId)return Promise.resolve(null);
 return tx.business.findFirst({where:{id:businessId,ownerUserId:userId,archivedAt:null,
  memberships:{some:{userId,role:"OWNER",revokedAt:null}}},select:{id:true}});
}

export async function canReceiveAdvertiserBma(tx:Tx,userId:string){
 const user=await tx.user.findFirst({where:{id:userId,...completedAdvertiserOnboarding},
  select:{advertiserOnboardingBusinessId:true}});
 return !!user&&!!await ownedOnboardingBusiness(tx,userId,user.advertiserOnboardingBusinessId);
}
