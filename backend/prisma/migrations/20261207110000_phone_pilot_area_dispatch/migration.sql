-- Private Prayagraj screens share the original test area (ordinal 1 remains its anchor).
ALTER TABLE "PhonePilotDevice" DROP CONSTRAINT "PhonePilotDevice_private_bounds";
ALTER TABLE "PhonePilotDevice" ADD CONSTRAINT "PhonePilotDevice_private_bounds" CHECK (
 "singleton" BETWEEN 1 AND 50 AND "latitude" BETWEEN -90 AND 90 AND "longitude" BETWEEN -180 AND 180
 AND "radiusM" BETWEEN 30 AND 1000 AND "priceBma" BETWEEN 1 AND 100
);
CREATE UNIQUE INDEX "PhonePilotDevice_active_driver" ON "PhonePilotDevice"("driverUserId") WHERE "removedAt" IS NULL;
ALTER TABLE "PhonePilotDevice" ADD COLUMN "lastAssignedAt" TIMESTAMPTZ(6);
ALTER TABLE "PhonePilotOrder" ADD COLUMN "dispatchDeviceId" UUID;

-- Do not rewrite immutable delivery evidence. Orders created before this migration
-- use their anchor as the legacy assigned screen when reading any running lease.
ALTER TABLE "PhonePilotOrder" ADD CONSTRAINT "PhonePilotOrder_dispatchDeviceId_fkey"
 FOREIGN KEY ("dispatchDeviceId") REFERENCES "PhonePilotDevice"(id) ON DELETE RESTRICT ON UPDATE CASCADE;
CREATE INDEX "PhonePilotOrder_dispatchDeviceId_state_leaseExpiresAt_idx"
 ON "PhonePilotOrder"("dispatchDeviceId","state","leaseExpiresAt");
ALTER TABLE "PhonePilotDevice" ADD COLUMN "areaId" UUID;
ALTER TABLE "PhonePilotDevice" ADD CONSTRAINT "PhonePilotDevice_areaId_fkey"
 FOREIGN KEY ("areaId") REFERENCES "Zone"(id) ON DELETE RESTRICT ON UPDATE CASCADE;
CREATE FUNCTION guard_phone_pilot_dispatch() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD."dispatchDeviceId" IS DISTINCT FROM NEW."dispatchDeviceId"
     AND (OLD."dispatchDeviceId" IS NOT NULL OR OLD.state <> 'scheduled' OR NEW.state <> 'running') THEN
    RAISE EXCEPTION 'Screen assignment is immutable once issued';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER phone_pilot_dispatch_guard BEFORE UPDATE ON "PhonePilotOrder"
 FOR EACH ROW EXECUTE FUNCTION guard_phone_pilot_dispatch();
