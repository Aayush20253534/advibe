-- Checkout snapshots are immutable. Index the per-area allocation keys without rewriting older orders.
CREATE INDEX "CampaignBmaHold_pool_area_gin"
 ON "CampaignBmaHold" USING GIN (("snapshot"->'areaAllocations'));
CREATE INDEX "CampaignBmaHold_legacy_area_lookup"
 ON "CampaignBmaHold" (LOWER("snapshot"->>'areaId'))
 WHERE NOT ("snapshot" ? 'areaAllocations');
