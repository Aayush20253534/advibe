-- Append-only internal token grants. No cash, converted rates or existing balance backfill.
CREATE TABLE "AdvertiserTokenGrant" (
  "id" UUID NOT NULL,
  "businessId" UUID NOT NULL,
  "actorUserId" UUID NOT NULL,
  "reference" VARCHAR(96) NOT NULL,
  "reason" VARCHAR(240) NOT NULL,
  "tokens" BIGINT NOT NULL,
  "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "AdvertiserTokenGrant_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "AdvertiserTokenGrant_positive_tokens" CHECK ("tokens" BETWEEN 1 AND 1000000),
  CONSTRAINT "AdvertiserTokenGrant_businessId_fkey" FOREIGN KEY ("businessId")
    REFERENCES "Business"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "AdvertiserTokenGrant_businessId_reference_key"
  ON "AdvertiserTokenGrant"("businessId", "reference");
CREATE INDEX "AdvertiserTokenGrant_businessId_createdAt_id_idx"
  ON "AdvertiserTokenGrant"("businessId", "createdAt", "id");
CREATE FUNCTION deny_advertiser_token_grant_edit() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'Advertiser token grants are append-only' USING ERRCODE = '55000';
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER advertiser_token_grant_no_edit
  BEFORE UPDATE OR DELETE ON "AdvertiserTokenGrant"
  FOR EACH ROW EXECUTE FUNCTION deny_advertiser_token_grant_edit();

ALTER TABLE "User" ADD COLUMN "bmaAccountCode" VARCHAR(65),
 ADD COLUMN "bmaRequestedReferralCode" VARCHAR(65);
CREATE UNIQUE INDEX "User_bmaAccountCode_key" ON "User"("bmaAccountCode");
CREATE TABLE "BmaSignupCredit" (
  "userId" UUID NOT NULL,
  "credits" INTEGER NOT NULL,
  "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "BmaSignupCredit_pkey" PRIMARY KEY ("userId"),
  CONSTRAINT "BmaSignupCredit_positive" CHECK ("credits" > 0),
  CONSTRAINT "BmaSignupCredit_userId_fkey" FOREIGN KEY ("userId")
    REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE TRIGGER bma_signup_credit_no_edit
  BEFORE UPDATE OR DELETE ON "BmaSignupCredit"
  FOR EACH ROW EXECUTE FUNCTION deny_advertiser_token_grant_edit();
