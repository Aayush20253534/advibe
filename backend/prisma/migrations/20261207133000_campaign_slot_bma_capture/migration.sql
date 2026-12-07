-- Historical rows remain temporary holds. New capture evidence is append-only
-- under the existing trigger and uses the same unique checkout request key.
ALTER TABLE "CampaignBmaHold" ADD COLUMN "paymentCapturedAt" TIMESTAMPTZ(6);
ALTER TABLE "CampaignBmaHold" ADD CONSTRAINT campaign_slot_payment_capture_at
 CHECK ("paymentCapturedAt" IS NULL OR "paymentCapturedAt" = "createdAt");

-- Freeze the exact asset approved for a paid campaign. Older review receipts
-- remain plan-only and are not eligible for dispatch.
ALTER TABLE "CampaignBmaHoldDecision" ADD COLUMN "playbackCreativeId" UUID;
ALTER TABLE "CampaignBmaHoldDecision" ADD COLUMN "playbackSha256" CHAR(64);
ALTER TABLE "CampaignBmaHoldDecision" ADD CONSTRAINT campaign_bma_playback_receipt
 CHECK (("playbackCreativeId" IS NULL AND "playbackSha256" IS NULL)
 OR ("playbackCreativeId" IS NOT NULL AND "playbackSha256" ~ '^[a-f0-9]{64}$' AND kind='APPROVED'));

CREATE TABLE "CampaignSlotPlayback" (
 "id" UUID PRIMARY KEY,
 "holdId" UUID NOT NULL REFERENCES "CampaignBmaHold"(id) ON DELETE RESTRICT,
 "deviceId" UUID NOT NULL REFERENCES "PhonePilotDevice"(id) ON DELETE RESTRICT,
 "istDay" VARCHAR(10) NOT NULL,
 "state" VARCHAR(12) NOT NULL,
 "startedAt" TIMESTAMPTZ(6) NOT NULL,
 "slotUntil" TIMESTAMPTZ(6) NOT NULL,
 "leaseExpiresAt" TIMESTAMPTZ(6) NOT NULL,
 "deliveredAt" TIMESTAMPTZ(6),
 CONSTRAINT campaign_slot_playback_state CHECK (state IN ('running','delivered','failed')),
 CONSTRAINT campaign_slot_playback_time CHECK ("slotUntil">"startedAt" AND "leaseExpiresAt">="slotUntil")
);
CREATE UNIQUE INDEX campaign_slot_playback_one_live ON "CampaignSlotPlayback"("deviceId") WHERE state='running';
CREATE INDEX "CampaignSlotPlayback_holdId_istDay_state_idx" ON "CampaignSlotPlayback"("holdId","istDay","state");
CREATE INDEX "CampaignSlotPlayback_deviceId_istDay_idx" ON "CampaignSlotPlayback"("deviceId","istDay");
