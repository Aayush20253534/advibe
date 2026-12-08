ALTER TABLE "CampaignSlotPlayback" ADD COLUMN "predecessorId" uuid;
ALTER TABLE "CampaignSlotPlayback" DROP CONSTRAINT campaign_slot_playback_state;
ALTER TABLE "CampaignSlotPlayback" ADD CONSTRAINT campaign_slot_playback_state
 CHECK (state IN ('running','delivered','failed','queued'));
ALTER TABLE "CampaignSlotPlayback" ADD CONSTRAINT campaign_slot_playback_queued_parent
 CHECK (state <> 'queued' OR ("predecessorId" IS NOT NULL AND "predecessorId" <> id AND "targetPlays" IS NOT NULL AND "targetPlays" = 1 AND "confirmedPlays" = 0));
CREATE UNIQUE INDEX campaign_slot_playback_one_queued ON "CampaignSlotPlayback"("deviceId") WHERE state='queued';
