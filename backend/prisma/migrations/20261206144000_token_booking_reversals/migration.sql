CREATE TABLE "AdvertiserTokenReversal" (
 "id" UUID PRIMARY KEY,
 "redemptionId" UUID NOT NULL REFERENCES "AdvertiserTokenRedemption"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
 "actorUserId" UUID NOT NULL,
 "reason" VARCHAR(240) NOT NULL CHECK (length(trim("reason"))>=10),
 "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE UNIQUE INDEX "AdvertiserTokenReversal_redemptionId_key" ON "AdvertiserTokenReversal"("redemptionId");
CREATE TRIGGER advertiser_token_reversal_no_edit BEFORE UPDATE OR DELETE
 ON "AdvertiserTokenReversal" FOR EACH ROW EXECUTE FUNCTION deny_advertiser_token_grant_edit();

-- Enforce that a reversed noncash booking cannot be scheduled, including direct DB writes.
CREATE FUNCTION bma_reject_reversed_delivery() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF EXISTS (SELECT 1 FROM "AdvertiserTokenReversal" r WHERE r."redemptionId"=NEW."tokenRedemptionId")
 THEN RAISE EXCEPTION 'Reversed token booking is not deliverable'; END IF;
 RETURN NEW;
END; $$;
CREATE TRIGGER bma_delivery_not_reversed BEFORE INSERT OR UPDATE OF "tokenRedemptionId"
 ON "DeliveryPlan" FOR EACH ROW EXECUTE FUNCTION bma_reject_reversed_delivery();

CREATE FUNCTION bma_validate_token_reversal() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE booking_id UUID;
BEGIN
 SELECT h."id" INTO booking_id FROM "ReservationHold" h
 JOIN "AdvertiserTokenRedemption" t ON t."holdId"=h."id"
 WHERE t."id"=NEW."redemptionId" AND t."businessId"=h."businessId"
 AND h."state"='CONFIRMED' FOR UPDATE OF h;
 IF booking_id IS NULL OR EXISTS (SELECT 1 FROM "DeliveryPlan" p WHERE p."reservationHoldId"=booking_id)
 THEN RAISE EXCEPTION 'Only pre-delivery token bookings may be reversed'; END IF;
 RETURN NEW;
END; $$;
CREATE TRIGGER bma_token_reversal_eligibility BEFORE INSERT ON "AdvertiserTokenReversal"
 FOR EACH ROW EXECUTE FUNCTION bma_validate_token_reversal();
