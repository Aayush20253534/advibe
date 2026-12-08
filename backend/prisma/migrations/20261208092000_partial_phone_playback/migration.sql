ALTER TABLE "CampaignSlotPlayback" ADD COLUMN "partialPlayMs" integer;
ALTER TABLE "CampaignSlotPlayback" ADD CONSTRAINT campaign_slot_partial_play_positive CHECK (
 "partialPlayMs" IS NULL OR
 ("clipDurationMs" IS NOT NULL AND "targetPlays" IS NOT NULL AND "targetPlays"=1 AND
  "partialPlayMs">0 AND "partialPlayMs"<"clipDurationMs" AND "confirmedPlays"=0)
);
