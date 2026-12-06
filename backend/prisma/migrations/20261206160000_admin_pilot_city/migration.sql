-- Leave every city unselected, including existing data. A verified admin sets the pilot.
ALTER TABLE "City" ADD COLUMN "isPilot" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "City" ADD CONSTRAINT "City_pilot_requires_published"
  CHECK (NOT "isPilot" OR "state" = 'PUBLISHED');
CREATE UNIQUE INDEX "City_single_active_pilot_idx" ON "City" ("isPilot") WHERE "isPilot";
