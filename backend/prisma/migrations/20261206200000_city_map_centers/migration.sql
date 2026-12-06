-- The published City catalogue owns map centers; existing inventory and bookings are not moved.
ALTER TABLE "City" ADD COLUMN "centerLat" DOUBLE PRECISION, ADD COLUMN "centerLng" DOUBLE PRECISION;
ALTER TABLE "City" ADD CONSTRAINT "City_map_center_check" CHECK (
  ("centerLat" IS NULL AND "centerLng" IS NULL) OR
  ("centerLat" IS NOT NULL AND "centerLng" IS NOT NULL AND "centerLat" BETWEEN -90 AND 90 AND "centerLng" BETWEEN -180 AND 180)
);
UPDATE "City" SET "centerLat"=26.8467,"centerLng"=80.9462
WHERE "slug"='lucknow' AND "countryCode"='IN' AND "centerLat" IS NULL AND "centerLng" IS NULL;

-- Existing inventory geography does not automatically become merchandise coverage.
ALTER TABLE "Zone" ADD COLUMN "studioEnabled" BOOLEAN NOT NULL DEFAULT false;
