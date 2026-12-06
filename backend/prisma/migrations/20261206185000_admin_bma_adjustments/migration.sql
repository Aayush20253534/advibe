-- Admin-issued promotional credits are separate from the operating token ledger.
ALTER TABLE "BmaCreditSpend" DROP CONSTRAINT "BmaCreditSpend_sourceKind_check";
ALTER TABLE "BmaCreditSpend" ADD CONSTRAINT "BmaCreditSpend_sourceKind_check"
  CHECK ("sourceKind" IN ('SIGNUP', 'REFERRER', 'RECEIVER', 'ADMIN'));

CREATE TABLE "BmaAdminAdjustment" (
  "id" UUID PRIMARY KEY,
  "targetUserId" UUID NOT NULL REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "adminUserId" UUID NOT NULL REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "requestKey" VARCHAR(128) NOT NULL,
  "delta" INTEGER NOT NULL CHECK ("delta" BETWEEN -10000 AND 10000 AND "delta" <> 0),
  "reason" VARCHAR(240) NOT NULL CHECK (char_length(btrim("reason")) >= 12),
  "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "expiresAt" TIMESTAMPTZ(6),
  CONSTRAINT "BmaAdminAdjustment_adminUserId_requestKey_key" UNIQUE ("adminUserId", "requestKey"),
  CHECK ("expiresAt" IS NULL OR ("delta" > 0 AND "expiresAt" > "createdAt"))
);
CREATE INDEX "BmaAdminAdjustment_targetUserId_createdAt_id_idx" ON "BmaAdminAdjustment"("targetUserId", "createdAt", "id");

-- Negative adjustments debit specific live grants, not future credits or cash.
CREATE TABLE "BmaAdminDeduction" (
  "adjustmentId" UUID NOT NULL REFERENCES "BmaAdminAdjustment"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "sourceKind" VARCHAR(16) NOT NULL CHECK ("sourceKind" IN ('SIGNUP', 'REFERRER', 'RECEIVER', 'ADMIN')),
  "sourceId" UUID NOT NULL,
  "credits" INTEGER NOT NULL CHECK ("credits" > 0),
  CONSTRAINT "BmaAdminDeduction_pkey" PRIMARY KEY ("adjustmentId", "sourceKind", "sourceId")
);
CREATE TRIGGER bma_admin_adjustment_no_edit BEFORE UPDATE OR DELETE ON "BmaAdminAdjustment"
 FOR EACH ROW EXECUTE FUNCTION deny_advertiser_token_grant_edit();
CREATE TRIGGER bma_admin_deduction_no_edit BEFORE UPDATE OR DELETE ON "BmaAdminDeduction"
 FOR EACH ROW EXECUTE FUNCTION deny_advertiser_token_grant_edit();
