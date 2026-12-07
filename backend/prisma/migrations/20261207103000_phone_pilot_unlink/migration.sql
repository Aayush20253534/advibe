-- Keep immutable order history after Admin removes a stationary screen setup.
ALTER TABLE "PhonePilotDevice" ADD COLUMN "removedAt" TIMESTAMPTZ(6);
