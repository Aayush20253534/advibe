-- Keep operating tokens and promotional credits as separate settlement components.
-- Old settlements retain their original totals, with zero promotional credits spent.
ALTER TABLE "AdvertiserTokenRedemption" ADD COLUMN "bmaCredits" BIGINT NOT NULL DEFAULT 0;
ALTER TABLE "AdvertiserTokenRedemption" DROP CONSTRAINT "token_redemption_price_check";
ALTER TABLE "AdvertiserTokenRedemption" ADD CONSTRAINT "token_redemption_price_check" CHECK (
  "quoteTotalPaise" BETWEEN 1 AND 100000000000 AND
  "quotePaisePerToken" BETWEEN 1 AND 100000000 AND
  "bmaCredits" BETWEEN 0 AND "quoteTotalPaise" / 100 AND
  "tokens" = CASE WHEN "quoteTotalPaise" = "bmaCredits" * 100 THEN 0
    ELSE 1 + ("quoteTotalPaise" - "bmaCredits" * 100 - 1) / NULLIF("quotePaisePerToken", 0) END
);

-- Each spend is tied to the original grant, so reversals never extend a grant's expiry.
CREATE TABLE "BmaCreditSpend" (
  "redemptionId" UUID NOT NULL REFERENCES "AdvertiserTokenRedemption"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "sourceKind" VARCHAR(16) NOT NULL CHECK ("sourceKind" IN ('SIGNUP', 'REFERRER', 'RECEIVER')),
  "sourceId" UUID NOT NULL,
  "actorUserId" UUID NOT NULL,
  "credits" INTEGER NOT NULL CHECK ("credits" > 0),
  CONSTRAINT "BmaCreditSpend_pkey" PRIMARY KEY ("redemptionId", "sourceKind", "sourceId")
);
CREATE INDEX "BmaCreditSpend_actorUserId_idx" ON "BmaCreditSpend"("actorUserId");
CREATE TRIGGER bma_credit_spend_no_edit BEFORE UPDATE OR DELETE ON "BmaCreditSpend"
 FOR EACH ROW EXECUTE FUNCTION deny_advertiser_token_grant_edit();
