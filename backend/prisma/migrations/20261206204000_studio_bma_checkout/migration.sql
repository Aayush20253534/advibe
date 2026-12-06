BEGIN;
ALTER TABLE "StudioFinalQuote" ADD COLUMN "artworkHandoffConfirmed" BOOLEAN NOT NULL DEFAULT FALSE;
LOCK TABLE "StudioTokenPayment" IN SHARE ROW EXCLUSIVE MODE;

CREATE TABLE "StudioQuoteSettlement" (
  "quoteRequestId" UUID PRIMARY KEY REFERENCES "StudioFinalQuote"("quoteRequestId") ON DELETE RESTRICT ON UPDATE CASCADE,
  "tender" VARCHAR(16) NOT NULL CHECK ("tender" IN ('OPERATING_TOKEN','BMA')),
  "createdAt" TIMESTAMPTZ(6) NOT NULL
);
-- Preserve every existing token receipt without updating the original settlement records.
INSERT INTO "StudioQuoteSettlement" ("quoteRequestId","tender","createdAt")
 SELECT "quoteRequestId",'OPERATING_TOKEN',"createdAt" FROM "StudioTokenPayment";

CREATE TABLE "StudioBmaPayment" (
  "id" UUID PRIMARY KEY,
  "quoteRequestId" UUID NOT NULL UNIQUE REFERENCES "StudioFinalQuote"("quoteRequestId") ON DELETE RESTRICT ON UPDATE CASCADE,
  "actorUserId" UUID NOT NULL REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "credits" BIGINT NOT NULL CHECK ("credits" BETWEEN 1 AND 1000000000),
  "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "StudioBmaPayment_actorUserId_idx" ON "StudioBmaPayment"("actorUserId");

CREATE TABLE "StudioBmaAllocation" (
  "paymentId" UUID NOT NULL REFERENCES "StudioBmaPayment"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "sourceKind" VARCHAR(16) NOT NULL CHECK ("sourceKind" IN ('SIGNUP','REFERRER','RECEIVER','ADMIN')),
  "sourceId" UUID NOT NULL,
  "credits" INTEGER NOT NULL CHECK ("credits" > 0),
  PRIMARY KEY ("paymentId","sourceKind","sourceId")
);

CREATE FUNCTION claim_studio_settlement() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_TABLE_NAME = 'StudioBmaPayment' THEN
    IF NOT EXISTS (SELECT 1 FROM "StudioFinalQuote" q WHERE q."quoteRequestId" = NEW."quoteRequestId"
      AND q."artworkHandoffConfirmed" AND q."totalPaise" = NEW."credits"*100 AND q."expiresAt" > NEW."createdAt") THEN
      RAISE EXCEPTION 'Studio BMA payment does not match the approved final quote' USING ERRCODE = '23514';
    END IF;
    INSERT INTO "StudioQuoteSettlement" VALUES (NEW."quoteRequestId",'BMA',NEW."createdAt");
  ELSE
    IF EXISTS (SELECT 1 FROM "StudioFinalQuote" q WHERE q."quoteRequestId" = NEW."quoteRequestId"
      AND q."artworkHandoffConfirmed") THEN
      RAISE EXCEPTION 'This Studio quote can only be settled with BMA' USING ERRCODE = '23514';
    END IF;
    INSERT INTO "StudioQuoteSettlement" VALUES (NEW."quoteRequestId",'OPERATING_TOKEN',NEW."createdAt");
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER studio_bma_settlement_claim BEFORE INSERT ON "StudioBmaPayment"
  FOR EACH ROW EXECUTE FUNCTION claim_studio_settlement();
CREATE TRIGGER studio_token_settlement_claim BEFORE INSERT ON "StudioTokenPayment"
  FOR EACH ROW EXECUTE FUNCTION claim_studio_settlement();

CREATE TRIGGER studio_payment_claim_no_edit BEFORE UPDATE OR DELETE ON "StudioQuoteSettlement"
  FOR EACH ROW EXECUTE FUNCTION deny_studio_settlement_edit();
CREATE TRIGGER studio_bma_payment_no_edit BEFORE UPDATE OR DELETE ON "StudioBmaPayment"
  FOR EACH ROW EXECUTE FUNCTION deny_studio_settlement_edit();
CREATE TRIGGER studio_bma_allocation_no_edit BEFORE UPDATE OR DELETE ON "StudioBmaAllocation"
  FOR EACH ROW EXECUTE FUNCTION deny_studio_settlement_edit();

COMMIT;
