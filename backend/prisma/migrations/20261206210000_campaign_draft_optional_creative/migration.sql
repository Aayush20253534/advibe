BEGIN;
-- Keep the existing business-scoped foreign key; null is permitted only for drafts.
ALTER TABLE "Campaign" ALTER COLUMN "creativeId" DROP NOT NULL;
ALTER TABLE "Campaign" ADD CONSTRAINT "Campaign_creative_required_after_draft"
  CHECK ("status" = 'DRAFT' OR "creativeId" IS NOT NULL);
COMMIT;
