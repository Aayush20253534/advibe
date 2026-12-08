ALTER TABLE "CampaignSlotPlayback" ADD COLUMN "driverUserId" UUID, ADD COLUMN "legacyClipDurationMs" INTEGER;
ALTER TABLE "CampaignSlotPlayback" ADD CONSTRAINT campaign_slot_playback_legacy_duration
  CHECK ("legacyClipDurationMs" IS NULL OR ("targetPlays" IS NULL AND "legacyClipDurationMs" > 0));
CREATE INDEX "CampaignSlotPlayback_driverUserId_istDay_idx" ON "CampaignSlotPlayback"("driverUserId","istDay");

-- Legacy single-play receipts have an immutable authenticated completion event.
WITH actors AS (
 SELECT "resourceId", MIN("actorUserId"::text)::uuid AS "driverUserId"
 FROM "AuditEvent"
 WHERE action='campaign_slot.playback_completed' AND "resourceType"='campaign_slot_playback'
   AND "actorUserId" IS NOT NULL
 GROUP BY "resourceId"
 HAVING count(DISTINCT "actorUserId")=1
)
UPDATE "CampaignSlotPlayback" p SET "driverUserId"=actors."driverUserId"
 FROM actors WHERE p.id::text=actors."resourceId" AND p."driverUserId" IS NULL;

-- A repeat block has no individual completion audit in the legacy code.
-- Attribute only when setup was audited before the block and was never
-- reconfigured afterward. Otherwise leave unknown rather than giving it to
-- the screen's current owner. All new leases attach their driver directly.
UPDATE "CampaignSlotPlayback" p SET "driverUserId"=d."driverUserId"
FROM "PhonePilotDevice" d
WHERE d.id=p."deviceId" AND p."driverUserId" IS NULL AND p."targetPlays" IS NOT NULL
 AND EXISTS (SELECT 1 FROM "AuditEvent" a WHERE a."resourceType"='phone_pilot'
   AND a."resourceId"=d.id::text AND a.action='phone_pilot.configured' AND a."createdAt"<p."startedAt")
 AND NOT EXISTS (SELECT 1 FROM "AuditEvent" a WHERE a."resourceType"='phone_pilot'
   AND a."resourceId"=d.id::text AND a.action='phone_pilot.configured' AND a."createdAt">=p."startedAt");
