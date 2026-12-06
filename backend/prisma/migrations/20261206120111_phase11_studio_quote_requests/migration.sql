CREATE TABLE "StudioQuoteRequest" (
    "id" UUID NOT NULL,
    "businessId" UUID NOT NULL,
    "createdById" UUID NOT NULL,
    "designName" VARCHAR(80),
    "estimate" JSONB NOT NULL,
    "status" VARCHAR(16) NOT NULL DEFAULT 'REQUESTED',
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "reviewedById" UUID,
    "reviewedAt" TIMESTAMPTZ(6),
    "reviewReason" VARCHAR(320),
    CONSTRAINT "StudioQuoteRequest_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "StudioQuoteRequest_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "StudioQuoteRequest_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "StudioQuoteRequest_reviewedById_fkey" FOREIGN KEY ("reviewedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "StudioQuoteRequest_review_state" CHECK (
      ("status" = 'REQUESTED' AND "reviewedById" IS NULL AND "reviewedAt" IS NULL AND "reviewReason" IS NULL) OR
      ("status" IN ('REVIEWED','DECLINED') AND "reviewedById" IS NOT NULL AND "reviewedAt" >= "createdAt"
        AND "reviewedAt" IS NOT NULL AND "reviewReason" IS NOT NULL AND char_length(btrim("reviewReason")) >= 5)
    ),
    CONSTRAINT "StudioQuoteRequest_estimate_is_object" CHECK (jsonb_typeof("estimate") = 'object')
);

CREATE INDEX "StudioQuoteRequest_business_created_idx" ON "StudioQuoteRequest"("businessId","createdAt","id");
CREATE INDEX "StudioQuoteRequest_status_created_idx" ON "StudioQuoteRequest"("status","createdAt","id");

CREATE FUNCTION studio_quote_request_preserve_snapshot() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF OLD."status" <> 'REQUESTED' OR NEW."status" NOT IN ('REVIEWED', 'DECLINED')
     OR (NEW."id",NEW."businessId",NEW."createdById",NEW."designName",NEW."estimate",NEW."createdAt")
        IS DISTINCT FROM
        (OLD."id",OLD."businessId",OLD."createdById",OLD."designName",OLD."estimate",OLD."createdAt")
  THEN
    RAISE EXCEPTION 'Studio quote request snapshot and completed reviews cannot be changed';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER "StudioQuoteRequest_preserve_snapshot"
BEFORE UPDATE ON "StudioQuoteRequest" FOR EACH ROW EXECUTE FUNCTION studio_quote_request_preserve_snapshot();
