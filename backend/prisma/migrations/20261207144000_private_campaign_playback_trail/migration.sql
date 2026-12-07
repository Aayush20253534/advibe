CREATE TABLE "CampaignPlaybackTrailPoint" (
 "playbackId" uuid NOT NULL REFERENCES "CampaignSlotPlayback"("id") ON DELETE CASCADE ON UPDATE CASCADE,
 "bucketAt" timestamptz(6) NOT NULL,
 "latCell" integer NOT NULL CHECK ("latCell" BETWEEN -90000 AND 90000),
 "lngCell" integer NOT NULL CHECK ("lngCell" BETWEEN -180000 AND 180000),
 PRIMARY KEY ("playbackId","bucketAt")
);
CREATE INDEX "CampaignPlaybackTrailPoint_bucketAt_idx" ON "CampaignPlaybackTrailPoint"("bucketAt");
