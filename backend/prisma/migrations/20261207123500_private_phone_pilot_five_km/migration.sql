-- Allow a larger radius for published private pilot areas, not ad-hoc pins.
ALTER TABLE "PhonePilotDevice" DROP CONSTRAINT "PhonePilotDevice_private_bounds";
ALTER TABLE "PhonePilotDevice" ADD CONSTRAINT "PhonePilotDevice_private_bounds" CHECK (
 "singleton" BETWEEN 1 AND 50 AND "latitude" BETWEEN -90 AND 90 AND "longitude" BETWEEN -180 AND 180
 AND "radiusM" BETWEEN 30 AND (CASE WHEN "areaId" IS NULL THEN 300 ELSE 5000 END)
 AND "priceBma" BETWEEN 1 AND 100
);
