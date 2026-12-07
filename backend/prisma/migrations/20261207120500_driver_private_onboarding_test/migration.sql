-- Test completion is tracked separately and cannot put a driver into real review.
ALTER TABLE "DriverApplication" ADD COLUMN "internalTestSubmittedAt" TIMESTAMPTZ(6);
