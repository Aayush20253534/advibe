-- Additive staging ledger. Legacy reservations, financial records and delivery are untouched.
CREATE TABLE "SharedSlotPolicy" (
 "id" UUID PRIMARY KEY, "screenId" UUID NOT NULL REFERENCES "Screen"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
 "serviceDate" DATE NOT NULL, "version" INTEGER NOT NULL CHECK ("version">0),
 "startMinute" INTEGER NOT NULL CHECK ("startMinute">=0),
 "endMinute" INTEGER NOT NULL CHECK ("endMinute"<=1440 AND "endMinute">"startMinute"),
 "reservedMinutes" INTEGER NOT NULL CHECK ("reservedMinutes">=0 AND "reservedMinutes"<"endMinute"-"startMinute"),
 "rate10Paise" INTEGER NOT NULL CHECK ("rate10Paise" BETWEEN 1 AND 1000000),
 "rate15Paise" INTEGER NOT NULL CHECK ("rate15Paise" BETWEEN 1 AND 1000000),
 "rate30Paise" INTEGER NOT NULL CHECK ("rate30Paise" BETWEEN 1 AND 1000000),
 "taxBps" INTEGER NOT NULL CHECK ("taxBps" BETWEEN 0 AND 10000),
 "createdByUserId" UUID NOT NULL,"createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE UNIQUE INDEX "SharedSlotPolicy_screenId_serviceDate_version_key" ON "SharedSlotPolicy"("screenId","serviceDate","version");
CREATE TABLE "SharedSlotHold" (
 "id" UUID PRIMARY KEY,"businessId" UUID NOT NULL REFERENCES "Business"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
 "campaignId" UUID NOT NULL REFERENCES "Campaign"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
 "createdByUserId" UUID NOT NULL,"durationSeconds" INTEGER NOT NULL CHECK ("durationSeconds" IN (10,15,30)),
 "playsPerDay" INTEGER NOT NULL CHECK ("playsPerDay" BETWEEN 1 AND 8640),
 "subtotalPaise" BIGINT NOT NULL CHECK ("subtotalPaise">=0),"taxPaise" BIGINT NOT NULL CHECK ("taxPaise">=0),
 "totalPaise" BIGINT NOT NULL CHECK ("totalPaise"="subtotalPaise"+"taxPaise"),
 "state" "ReservationHoldState" NOT NULL DEFAULT 'HELD' CHECK ("state"<>'CONFIRMED'),
 "expiresAt" TIMESTAMPTZ(6) NOT NULL,"releasedAt" TIMESTAMPTZ(6),
 "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 CHECK ("expiresAt">"createdAt"), CHECK (("state"='RELEASED')=("releasedAt" IS NOT NULL))
);
CREATE INDEX "SharedSlotHold_businessId_createdAt_idx" ON "SharedSlotHold"("businessId","createdAt");
CREATE INDEX "SharedSlotHold_state_expiresAt_idx" ON "SharedSlotHold"("state","expiresAt");
CREATE TABLE "SharedSlotAllocation" (
 "holdId" UUID NOT NULL REFERENCES "SharedSlotHold"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
 "policyId" UUID NOT NULL REFERENCES "SharedSlotPolicy"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
 "seconds" INTEGER NOT NULL CHECK ("seconds" BETWEEN 1 AND 86400),
 "ratePaisePerPlay" INTEGER NOT NULL CHECK ("ratePaisePerPlay" BETWEEN 1 AND 1000000),
 "taxBps" INTEGER NOT NULL CHECK ("taxBps" BETWEEN 0 AND 10000),
 "subtotalPaise" BIGINT NOT NULL CHECK ("subtotalPaise">=0),"taxPaise" BIGINT NOT NULL CHECK ("taxPaise">=0),
 PRIMARY KEY ("holdId","policyId")
);
CREATE INDEX "SharedSlotAllocation_policyId_idx" ON "SharedSlotAllocation"("policyId");
CREATE TRIGGER shared_slot_policy_immutable BEFORE UPDATE OR DELETE ON "SharedSlotPolicy"
 FOR EACH ROW EXECUTE FUNCTION b11_reject_immutable_mutations();
CREATE TRIGGER shared_slot_allocation_immutable BEFORE UPDATE OR DELETE ON "SharedSlotAllocation"
 FOR EACH ROW EXECUTE FUNCTION b11_reject_immutable_mutations();
CREATE FUNCTION shared_slot_hold_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Shared hold history cannot be deleted'; END IF;
 IF (to_jsonb(NEW)-'state'-'releasedAt') IS DISTINCT FROM (to_jsonb(OLD)-'state'-'releasedAt')
 OR OLD."state"<>'HELD' OR NEW."state" NOT IN ('RELEASED','EXPIRED') THEN
  RAISE EXCEPTION 'Shared hold snapshot is immutable';
 END IF;
 RETURN NEW;
END; $$;
CREATE TRIGGER shared_slot_hold_immutable BEFORE UPDATE OR DELETE ON "SharedSlotHold"
 FOR EACH ROW EXECUTE FUNCTION shared_slot_hold_guard();
