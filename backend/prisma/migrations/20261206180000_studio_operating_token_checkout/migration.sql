-- Final commercial terms are separate from the never-payable planning snapshot.
CREATE TABLE "StudioFinalQuote" (
  "quoteRequestId" UUID PRIMARY KEY REFERENCES "StudioQuoteRequest"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "createdById" UUID NOT NULL REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "totalPaise" BIGINT NOT NULL CHECK ("totalPaise" BETWEEN 1 AND 100000000000),
  "terms" VARCHAR(320) NOT NULL CHECK (char_length(btrim("terms")) >= 10),
  "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "expiresAt" TIMESTAMPTZ(6) NOT NULL CHECK ("expiresAt" > "createdAt")
);
CREATE TABLE "StudioTokenPayment" (
  "id" UUID PRIMARY KEY,
  "quoteRequestId" UUID NOT NULL UNIQUE REFERENCES "StudioFinalQuote"("quoteRequestId") ON DELETE RESTRICT ON UPDATE CASCADE,
  "actorUserId" UUID NOT NULL REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "tokens" BIGINT NOT NULL CHECK ("tokens" BETWEEN 1 AND 100000000000),
  "paisePerToken" BIGINT NOT NULL CHECK ("paisePerToken" BETWEEN 1 AND 100000000),
  "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE FUNCTION deny_studio_settlement_edit() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Final Studio quotes and payments are append-only' USING ERRCODE = '55000';
END;
$$;
CREATE TRIGGER studio_final_quote_no_edit BEFORE UPDATE OR DELETE ON "StudioFinalQuote"
  FOR EACH ROW EXECUTE FUNCTION deny_studio_settlement_edit();
CREATE TRIGGER studio_token_payment_no_edit BEFORE UPDATE OR DELETE ON "StudioTokenPayment"
  FOR EACH ROW EXECUTE FUNCTION deny_studio_settlement_edit();
