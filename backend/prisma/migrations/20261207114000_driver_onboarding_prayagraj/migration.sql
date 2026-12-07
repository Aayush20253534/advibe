-- Extra driver application cities are separate from the public pilot.
ALTER TABLE "City" ADD COLUMN "driverOnboardingEnabled" BOOLEAN NOT NULL DEFAULT false;

-- The existing Prayagraj catalog and all of its areas remain unchanged.
UPDATE "City"
SET "driverOnboardingEnabled" = true
WHERE "slug" = 'prayagraj' AND "countryCode" = 'IN' AND "state" = 'PUBLISHED';
