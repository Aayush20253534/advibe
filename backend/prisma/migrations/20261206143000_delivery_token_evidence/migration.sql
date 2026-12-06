-- Preserve provider evidence and add distinct noncash evidence. Existing delivery plans remain valid.
ALTER TABLE "DeliveryPlan" ALTER COLUMN "paymentOrderId" DROP NOT NULL,
 ADD COLUMN "tokenRedemptionId" UUID,
 ADD CONSTRAINT "DeliveryPlan_token_evidence_check"
 CHECK (("paymentOrderId" IS NOT NULL) <> ("tokenRedemptionId" IS NOT NULL)),
 ADD CONSTRAINT "DeliveryPlan_tokenRedemptionId_fkey" FOREIGN KEY ("tokenRedemptionId")
 REFERENCES "AdvertiserTokenRedemption"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
CREATE UNIQUE INDEX "DeliveryPlan_tokenRedemptionId_key" ON "DeliveryPlan"("tokenRedemptionId");

CREATE OR REPLACE FUNCTION b15_validate_plan() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NEW."tokenRedemptionId" IS NOT NULL THEN
  IF NEW."paymentOrderId" IS NOT NULL OR NOT EXISTS (
   SELECT 1 FROM "AdvertiserTokenRedemption" t
   JOIN "ReservationHold" h ON h."id"=t."holdId"
   JOIN "PriceQuote" q ON q."id"=h."quoteId"
   JOIN "Campaign" c ON c."id"=h."campaignId"
   WHERE t."id"=NEW."tokenRedemptionId" AND h."id"=NEW."reservationHoldId"
    AND h."state"='CONFIRMED' AND h."confirmedAt" IS NOT NULL
    AND t."businessId"=NEW."businessId" AND h."businessId"=t."businessId"
    AND q."businessId"=t."businessId" AND c."ownerBusinessId"=t."businessId"
    AND h."campaignId"=NEW."campaignId" AND q."campaignId"=c."id"
    AND c."status"='APPROVED' AND q."currency"='INR' AND t."quoteTotalPaise"=q."totalPaise"
    AND NOT EXISTS (SELECT 1 FROM "PaymentOrder" o WHERE o."reservationHoldId"=h."id")
  ) THEN RAISE EXCEPTION 'Verified token-funded booking is required'; END IF;
  RETURN NEW;
 END IF;
 IF NOT EXISTS (
  SELECT 1 FROM "ReservationHold" h
  JOIN "PaymentOrder" o ON o."reservationHoldId"=h."id"
  JOIN "PriceQuote" q ON q."id"=h."quoteId"
  JOIN "Campaign" c ON c."id"=h."campaignId"
  WHERE h."id"=NEW."reservationHoldId" AND h."state"='CONFIRMED'
    AND h."businessId"=NEW."businessId" AND h."campaignId"=NEW."campaignId"
    AND o."id"=NEW."paymentOrderId" AND o."state"='PAID' AND NOT o."requiresResolution"
    AND o."paidAt" IS NOT NULL AND o."quoteId"=q."id"
    AND o."businessId"=h."businessId" AND o."campaignId"=c."id"
    AND o."currency"='INR' AND o."amountPaise"=q."totalPaise"
    AND c."status"='APPROVED'
    AND EXISTS (SELECT 1 FROM "PaymentAttempt" a
      WHERE a."paymentOrderId"=o."id" AND a."status"='SUCCESS'
        AND a."amountPaise"=o."amountPaise" AND a."currency"='INR')
 ) THEN RAISE EXCEPTION 'B15 verified paid booking is required'; END IF;
 RETURN NEW;
END; $$;
CREATE TRIGGER bma_delivery_funding_recheck BEFORE UPDATE OF
 "reservationHoldId", "paymentOrderId", "tokenRedemptionId", "campaignId", "businessId"
 ON "DeliveryPlan" FOR EACH ROW EXECUTE FUNCTION b15_validate_plan();
