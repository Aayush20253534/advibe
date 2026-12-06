-- Coordinates pooled area hold writes without locking or mutating legacy devices/bookings.
CREATE TABLE "CampaignSlotCapacityKey" (
 "areaId" UUID PRIMARY KEY REFERENCES "Zone"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
 "revision" BIGINT NOT NULL DEFAULT 0
);
CREATE INDEX "campaign_bma_hold_area_expires_idx"
 ON "CampaignBmaHold" (lower("snapshot"->>'areaId'), "expiresAt");
