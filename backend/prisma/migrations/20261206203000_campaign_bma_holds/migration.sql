-- Reversible holds on promotional BMA. This creates no payment, reservation or delivery.
CREATE TABLE "CampaignBmaHold" (
 "id" UUID PRIMARY KEY,
 "businessId" UUID NOT NULL REFERENCES "Business"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
 "campaignId" UUID NOT NULL REFERENCES "Campaign"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
 "actorUserId" UUID NOT NULL REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
 "requestKey" VARCHAR(128) NOT NULL,
 "campaignRevision" INTEGER NOT NULL CHECK ("campaignRevision" > 0),
 "quoteDigest" CHAR(64) NOT NULL,
 "heldBma" BIGINT NOT NULL CHECK ("heldBma" > 0),
 "snapshot" JSONB NOT NULL,
 "createdAt" TIMESTAMPTZ(6) NOT NULL,
 "expiresAt" TIMESTAMPTZ(6) NOT NULL CHECK ("expiresAt" > "createdAt" AND "expiresAt" <= "createdAt" + interval '24 hour'),
 CONSTRAINT "CampaignBmaHold_actorUserId_requestKey_key" UNIQUE ("actorUserId","requestKey")
);
CREATE INDEX "CampaignBmaHold_actorUserId_expiresAt_idx" ON "CampaignBmaHold"("actorUserId","expiresAt");
CREATE INDEX "CampaignBmaHold_campaignId_createdAt_idx" ON "CampaignBmaHold"("campaignId","createdAt");
CREATE INDEX "CampaignBmaHold_createdAt_id_idx" ON "CampaignBmaHold"("createdAt","id");
CREATE TABLE "CampaignBmaHoldAllocation" (
 "holdId" UUID NOT NULL REFERENCES "CampaignBmaHold"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
 "sourceKind" VARCHAR(16) NOT NULL CHECK ("sourceKind" IN ('SIGNUP','REFERRER','RECEIVER','ADMIN')),
 "sourceId" UUID NOT NULL,
 "credits" INTEGER NOT NULL CHECK ("credits" > 0),
 CONSTRAINT "CampaignBmaHoldAllocation_pkey" PRIMARY KEY ("holdId","sourceKind","sourceId")
);
CREATE TABLE "CampaignBmaHoldDecision" (
 "id" UUID PRIMARY KEY,
 "holdId" UUID NOT NULL REFERENCES "CampaignBmaHold"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
 "actorUserId" UUID NOT NULL REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
 "requestKey" VARCHAR(128) NOT NULL,
 "kind" VARCHAR(16) NOT NULL CHECK ("kind" IN ('APPROVED','REJECTED','CANCELLED')),
 "reason" VARCHAR(240),
 "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 CONSTRAINT "CampaignBmaHoldDecision_holdId_kind_key" UNIQUE ("holdId","kind"),
 CONSTRAINT "CampaignBmaHoldDecision_actorUserId_requestKey_key" UNIQUE ("actorUserId","requestKey"),
 CHECK (("kind" = 'CANCELLED' AND "reason" IS NULL) OR
   ("kind" IN ('APPROVED','REJECTED') AND "reason" IS NOT NULL AND char_length(btrim("reason")) >= 12))
);
CREATE UNIQUE INDEX "CampaignBmaHoldDecision_one_review" ON "CampaignBmaHoldDecision"("holdId")
 WHERE "kind" IN ('APPROVED','REJECTED');

CREATE FUNCTION deny_campaign_bma_hold_edit() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 RAISE EXCEPTION 'campaign BMA hold history is append-only';
END
$$;
CREATE TRIGGER campaign_bma_hold_no_edit BEFORE UPDATE OR DELETE ON "CampaignBmaHold"
 FOR EACH ROW EXECUTE FUNCTION deny_campaign_bma_hold_edit();
CREATE TRIGGER campaign_bma_allocation_no_edit BEFORE UPDATE OR DELETE ON "CampaignBmaHoldAllocation"
 FOR EACH ROW EXECUTE FUNCTION deny_campaign_bma_hold_edit();
CREATE TRIGGER campaign_bma_hold_decision_no_edit BEFORE UPDATE OR DELETE ON "CampaignBmaHoldDecision"
 FOR EACH ROW EXECUTE FUNCTION deny_campaign_bma_hold_edit();
