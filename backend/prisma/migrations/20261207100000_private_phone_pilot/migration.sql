-- CreateTable
CREATE TABLE "PhonePilotDevice" (
    "id" UUID NOT NULL,
    "singleton" INTEGER NOT NULL DEFAULT 1,
    "driverUserId" UUID NOT NULL,
    "businessId" UUID NOT NULL,
    "name" VARCHAR(80) NOT NULL,
    "latitude" DOUBLE PRECISION NOT NULL,
    "longitude" DOUBLE PRECISION NOT NULL,
    "radiusM" INTEGER NOT NULL,
    "priceBma" INTEGER NOT NULL,
    "pairingHash" CHAR(64),
    "pairingExpiresAt" TIMESTAMPTZ(6),
    "tokenHash" CHAR(64),
    "lastCheckInAt" TIMESTAMPTZ(6),
    "locationState" VARCHAR(16),
    "testRequestedAt" TIMESTAMPTZ(6),
    "testLeaseId" UUID,
    "testStartedAt" TIMESTAMPTZ(6),
    "testExpiresAt" TIMESTAMPTZ(6),
    "testPlayedAt" TIMESTAMPTZ(6),

    CONSTRAINT "PhonePilotDevice_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PhonePilotOrder" (
    "id" UUID NOT NULL,
    "deviceId" UUID NOT NULL,
    "businessId" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "creativeId" UUID NOT NULL,
    "title" VARCHAR(160) NOT NULL,
    "amount" INTEGER NOT NULL,
    "durationMs" INTEGER NOT NULL,
    "assetSha256" CHAR(64) NOT NULL,
    "mode" VARCHAR(8) NOT NULL,
    "state" VARCHAR(16) NOT NULL,
    "requestKey" VARCHAR(128) NOT NULL,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMPTZ(6) NOT NULL,
    "startedAt" TIMESTAMPTZ(6),
    "deliveredAt" TIMESTAMPTZ(6),
    "cancelledAt" TIMESTAMPTZ(6),
    "leaseId" UUID,
    "leaseExpiresAt" TIMESTAMPTZ(6),

    CONSTRAINT "PhonePilotOrder_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PhonePilotAllocation" (
    "orderId" UUID NOT NULL,
    "sourceKind" VARCHAR(16) NOT NULL,
    "sourceId" UUID NOT NULL,
    "credits" INTEGER NOT NULL,

    CONSTRAINT "PhonePilotAllocation_pkey" PRIMARY KEY ("orderId","sourceKind","sourceId")
);

-- CreateIndex
CREATE UNIQUE INDEX "PhonePilotDevice_singleton_key" ON "PhonePilotDevice"("singleton");

-- CreateIndex
CREATE UNIQUE INDEX "PhonePilotOrder_leaseId_key" ON "PhonePilotOrder"("leaseId");

-- CreateIndex
CREATE INDEX "PhonePilotOrder_deviceId_mode_state_expiresAt_idx" ON "PhonePilotOrder"("deviceId", "mode", "state", "expiresAt");

-- CreateIndex
CREATE INDEX "PhonePilotOrder_userId_createdAt_id_idx" ON "PhonePilotOrder"("userId", "createdAt", "id");

-- CreateIndex
CREATE UNIQUE INDEX "PhonePilotOrder_userId_requestKey_key" ON "PhonePilotOrder"("userId", "requestKey");

-- AddForeignKey
ALTER TABLE "PhonePilotOrder" ADD CONSTRAINT "PhonePilotOrder_deviceId_fkey" FOREIGN KEY ("deviceId") REFERENCES "PhonePilotDevice"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PhonePilotAllocation" ADD CONSTRAINT "PhonePilotAllocation_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "PhonePilotOrder"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Guard the isolated one-device pilot and prevent invalid credit allocations.
ALTER TABLE "PhonePilotDevice" ADD CONSTRAINT "PhonePilotDevice_private_bounds" CHECK (
  "singleton"=1 AND "latitude" BETWEEN -90 AND 90 AND "longitude" BETWEEN -180 AND 180
  AND "radiusM" BETWEEN 30 AND 300 AND "priceBma" BETWEEN 1 AND 100
);
ALTER TABLE "PhonePilotOrder" ADD CONSTRAINT "PhonePilotOrder_valid" CHECK (
  "amount" BETWEEN 1 AND 100 AND "durationMs" BETWEEN 1 AND 9999
  AND "mode" IN ('sandbox','live') AND "state" IN ('processing','scheduled','running','delivered','cancelled')
  AND ("state"<>'delivered' OR "deliveredAt" IS NOT NULL)
);
ALTER TABLE "PhonePilotAllocation" ADD CONSTRAINT "PhonePilotAllocation_positive" CHECK ("credits">0);

CREATE TRIGGER phone_pilot_allocation_no_edit BEFORE UPDATE OR DELETE ON "PhonePilotAllocation"
  FOR EACH ROW EXECUTE FUNCTION deny_studio_settlement_edit();
CREATE OR REPLACE FUNCTION guard_phone_pilot_order() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'Phone pilot order audit evidence is append-only';
  END IF;
  IF OLD.state IN ('delivered','cancelled') THEN
    RAISE EXCEPTION 'Terminal phone pilot orders cannot be changed';
  END IF;
  IF (NEW.id,NEW."deviceId",NEW."businessId",NEW."userId",NEW."creativeId",NEW.title,NEW.amount,
      NEW."durationMs",NEW."assetSha256",NEW.mode,NEW."requestKey",NEW."createdAt",NEW."expiresAt")
      IS DISTINCT FROM
     (OLD.id,OLD."deviceId",OLD."businessId",OLD."userId",OLD."creativeId",OLD.title,OLD.amount,
      OLD."durationMs",OLD."assetSha256",OLD.mode,OLD."requestKey",OLD."createdAt",OLD."expiresAt") THEN
    RAISE EXCEPTION 'Phone pilot booking terms cannot be changed';
  END IF;
  IF NOT ((OLD.state='processing' AND NEW.state IN ('scheduled','cancelled'))
       OR (OLD.state='scheduled' AND NEW.state IN ('running','cancelled'))
       OR (OLD.state='running' AND NEW.state IN ('delivered','cancelled'))) THEN
    RAISE EXCEPTION 'Invalid phone pilot order transition';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER phone_pilot_order_guard BEFORE UPDATE OR DELETE ON "PhonePilotOrder"
 FOR EACH ROW EXECUTE FUNCTION guard_phone_pilot_order();
