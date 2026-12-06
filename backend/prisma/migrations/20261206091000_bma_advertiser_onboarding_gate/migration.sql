-- No existing account is silently marked approved. Existing advertisers require reviewed rollout.
ALTER TABLE "User"
  ADD COLUMN "advertiserKycStatus" "BusinessVerificationStatus" NOT NULL DEFAULT 'PENDING',
  ADD COLUMN "advertiserKycApprovedAt" TIMESTAMPTZ(6),
  ADD COLUMN "advertiserProfileSavedAt" TIMESTAMPTZ(6),
  ADD COLUMN "advertiserOnboardingBusinessId" UUID;
ALTER TABLE "User" ADD CONSTRAINT "User_advertiser_kyc_approval_consistency"
  CHECK (("advertiserKycStatus" = 'APPROVED') = ("advertiserKycApprovedAt" IS NOT NULL));
