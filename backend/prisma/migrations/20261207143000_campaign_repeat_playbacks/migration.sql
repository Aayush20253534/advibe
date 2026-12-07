ALTER TABLE "CampaignSlotPlayback"
 ADD COLUMN "clipDurationMs" integer,
 ADD COLUMN "targetPlays" integer,
 ADD COLUMN "confirmedPlays" integer NOT NULL DEFAULT 0;
ALTER TABLE "CampaignSlotPlayback"
 ADD CONSTRAINT campaign_slot_playback_repeat_progress CHECK (
  ("clipDurationMs" IS NULL AND "targetPlays" IS NULL AND "confirmedPlays"=0)
  OR ("clipDurationMs" IS NOT NULL AND "clipDurationMs" BETWEEN 500 AND 30000
      AND "targetPlays" IS NOT NULL AND "targetPlays" BETWEEN 1 AND 20
      AND "confirmedPlays" BETWEEN 0 AND "targetPlays")
 );
