ALTER TABLE "CampaignBmaHoldDecision" ADD COLUMN "playbackSourceAssetId" UUID;
ALTER TABLE "CampaignBmaHoldDecision" ADD COLUMN "playbackSourceVersion" TEXT;
ALTER TABLE "CampaignBmaHoldDecision" ADD COLUMN "playbackDurationMs" INTEGER;
ALTER TABLE "CampaignBmaHoldDecision" DROP CONSTRAINT campaign_bma_playback_receipt;
ALTER TABLE "CampaignBmaHoldDecision" ADD CONSTRAINT campaign_bma_playback_receipt CHECK (
 ("playbackCreativeId" IS NULL AND "playbackSha256" IS NULL AND "playbackSourceAssetId" IS NULL
   AND "playbackSourceVersion" IS NULL AND "playbackDurationMs" IS NULL)
 OR (kind='APPROVED' AND "playbackSha256" IS NOT NULL AND "playbackSha256" ~ '^[a-f0-9]{64}$' AND (
  ("playbackCreativeId" IS NOT NULL AND "playbackSourceAssetId" IS NULL AND "playbackSourceVersion" IS NULL AND "playbackDurationMs" IS NULL)
  OR ("playbackCreativeId" IS NULL AND "playbackSourceAssetId" IS NOT NULL AND "playbackSourceVersion" IS NOT NULL
    AND "playbackDurationMs" IS NOT NULL AND "playbackDurationMs" BETWEEN 1 AND 29999)
 ))
);
