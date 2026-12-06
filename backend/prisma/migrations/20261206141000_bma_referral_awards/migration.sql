CREATE TABLE "BmaReferralCounter" (
  "referrerUserId" UUID PRIMARY KEY REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "qualifiedCount" INTEGER NOT NULL CHECK ("qualifiedCount" > 0)
);
CREATE TABLE "BmaReferralAward" (
  "referredUserId" UUID PRIMARY KEY REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "referrerUserId" UUID NOT NULL REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "ordinal" INTEGER NOT NULL CHECK ("ordinal" > 0),
  "credits" INTEGER NOT NULL CHECK ("credits" > 0),
  "policyVersion" VARCHAR(32) NOT NULL,
  "qualificationBasis" VARCHAR(32) NOT NULL CHECK ("qualificationBasis" IN ('DOCUMENT_RECEIPT','MANUAL_ATTESTATION')),
  "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "BmaReferralAward_referrer_distinct" CHECK ("referredUserId" <> "referrerUserId")
);
CREATE UNIQUE INDEX "BmaReferralAward_referrerUserId_ordinal_key"
  ON "BmaReferralAward"("referrerUserId","ordinal");
CREATE TRIGGER bma_referral_award_no_edit BEFORE UPDATE OR DELETE ON "BmaReferralAward"
  FOR EACH ROW EXECUTE FUNCTION deny_advertiser_token_grant_edit();
