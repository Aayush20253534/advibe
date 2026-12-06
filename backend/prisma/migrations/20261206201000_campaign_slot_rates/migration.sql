ALTER TABLE "City" ADD COLUMN "regionCode" VARCHAR(2);
ALTER TABLE "City" ADD CONSTRAINT "City_region_code_format" CHECK ("regionCode" IS NULL OR ("countryCode"='IN' AND "regionCode" ~ '^[A-Z]{2}$'));
UPDATE "City" SET "regionCode" = 'UP' WHERE "countryCode"='IN' AND "slug" IN ('lucknow','prayagraj');
CREATE TABLE "CampaignSlotRate" (
 "areaId" UUID NOT NULL REFERENCES "Zone"("id") ON DELETE RESTRICT,
 "durationSeconds" INTEGER NOT NULL CHECK ("durationSeconds" IN (10,15,30)),
 "pricePaise" INTEGER NOT NULL CHECK ("pricePaise" BETWEEN 100 AND 100000000 AND "pricePaise" % 100=0),
 "updatedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 PRIMARY KEY ("areaId","durationSeconds")
);
