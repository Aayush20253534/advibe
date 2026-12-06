-- Booking redemptions are separate from provider orders and promo entitlements.
CREATE TABLE "AdvertiserTokenRedemption" (
  "id" UUID NOT NULL PRIMARY KEY,
  "businessId" UUID NOT NULL REFERENCES "Business"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "holdId" UUID NOT NULL REFERENCES "ReservationHold"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "actorUserId" UUID NOT NULL,
  "tokens" BIGINT NOT NULL,
  "quoteTotalPaise" BIGINT NOT NULL,
  "quotePaisePerToken" BIGINT NOT NULL,
  "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "token_redemption_price_check" CHECK (
    "quoteTotalPaise" BETWEEN 1 AND 100000000000 AND
    "quotePaisePerToken" BETWEEN 1 AND 100000000 AND
    "tokens" = 1 + ("quoteTotalPaise" - 1) / NULLIF("quotePaisePerToken",0)
  )
);
CREATE UNIQUE INDEX "AdvertiserTokenRedemption_holdId_key" ON "AdvertiserTokenRedemption"("holdId");
CREATE INDEX "AdvertiserTokenRedemption_businessId_createdAt_id_idx"
 ON "AdvertiserTokenRedemption"("businessId", "createdAt", "id");
CREATE TRIGGER advertiser_token_redemption_no_edit
 BEFORE UPDATE OR DELETE ON "AdvertiserTokenRedemption"
 FOR EACH ROW EXECUTE FUNCTION deny_advertiser_token_grant_edit();
