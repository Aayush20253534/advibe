-- Persist the private player lock independently from playback state.
ALTER TABLE "PhonePilotDevice" ADD COLUMN "playerLockedAt" TIMESTAMPTZ(6);
