-- Existing immutable awards are not rewritten. New award expiry is chosen at award time.
ALTER TABLE "BmaSignupCredit" ADD COLUMN "expiresAt" TIMESTAMPTZ(6),
 ADD CONSTRAINT "BmaSignupCredit_expiry_after_award" CHECK ("expiresAt" IS NULL OR "expiresAt">"createdAt");
ALTER TABLE "BmaReferralAward" ADD COLUMN "expiresAt" TIMESTAMPTZ(6),
 ADD CONSTRAINT "BmaReferralAward_expiry_after_award" CHECK ("expiresAt" IS NULL OR "expiresAt">"createdAt");
CREATE INDEX "BmaReferralAward_referrerUserId_expiresAt_idx" ON "BmaReferralAward"("referrerUserId","expiresAt");
