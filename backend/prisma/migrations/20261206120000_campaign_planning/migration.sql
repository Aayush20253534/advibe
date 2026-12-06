-- Optional metadata, leaving existing campaigns and submissions untouched.
ALTER TABLE "Campaign" ADD COLUMN "planning" JSONB;
ALTER TABLE "Campaign" ADD CONSTRAINT "Campaign_planning_object_check" CHECK ("planning" IS NULL OR jsonb_typeof("planning")='object');
