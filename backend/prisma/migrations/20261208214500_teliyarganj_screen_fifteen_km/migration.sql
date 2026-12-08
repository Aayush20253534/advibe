BEGIN;

ALTER TABLE "PhonePilotDevice" DROP CONSTRAINT "PhonePilotDevice_private_bounds";
ALTER TABLE "PhonePilotDevice" ADD CONSTRAINT "PhonePilotDevice_private_bounds" CHECK (
 "singleton" BETWEEN 1 AND 50 AND "latitude" BETWEEN -90 AND 90 AND "longitude" BETWEEN -180 AND 180
 AND "radiusM" BETWEEN 30 AND (CASE WHEN "areaId" IS NULL THEN 300 ELSE 15000 END)
 AND "priceBma" BETWEEN 1 AND 100
);

-- Published private pilot ranges over 5 km are enabled only for Prayagraj's Teliyarganj.
CREATE FUNCTION phone_pilot_enforce_extended_area_radius() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NEW."radiusM" > 5000 AND NOT EXISTS (
  SELECT 1 FROM "Zone" z JOIN "City" c ON c.id=z."cityId"
  WHERE z.id=NEW."areaId" AND z.slug='teliyarganj' AND z.state='PUBLISHED'
    AND c.slug='prayagraj' AND c."countryCode"='IN' AND c.state='PUBLISHED'
 ) THEN
  RAISE EXCEPTION 'Extended private screen range is not enabled for this area' USING ERRCODE='23514';
 END IF;
 RETURN NEW;
END;
$$;
CREATE TRIGGER phone_pilot_extended_area_radius
 BEFORE INSERT OR UPDATE OF "radiusM","areaId" ON "PhonePilotDevice"
 FOR EACH ROW EXECUTE FUNCTION phone_pilot_enforce_extended_area_radius();

-- Change only the private 5 km screen geometry. Preserve pairing, location center and other settings.
UPDATE "PhonePilotDevice" d
 SET "radiusM"=15000
 FROM "Zone" z JOIN "City" c ON c.id=z."cityId"
 WHERE d."areaId"=z.id AND d."removedAt" IS NULL AND d."radiusM"=5000
   AND z.slug='teliyarganj' AND z.state='PUBLISHED'
   AND c.slug='prayagraj' AND c."countryCode"='IN' AND c.state='PUBLISHED';
COMMIT;
