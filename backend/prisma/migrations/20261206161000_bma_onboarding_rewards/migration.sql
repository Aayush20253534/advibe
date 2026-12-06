-- Stable six-digit public IDs. Legacy codes remain valid aliases when an owner upgrades.
CREATE SEQUENCE "BmaPublicAccountNumber" AS INTEGER MINVALUE 0 MAXVALUE 999999 START WITH 0 NO CYCLE;
ALTER TABLE "User" ADD COLUMN "bmaAccountNumber" INTEGER CHECK ("bmaAccountNumber" BETWEEN 0 AND 999999),
  ADD COLUMN "bmaLegacyReferralCode" VARCHAR(65);
CREATE UNIQUE INDEX "User_bmaAccountNumber_key" ON "User"("bmaAccountNumber");
CREATE UNIQUE INDEX "User_bmaLegacyReferralCode_key" ON "User"("bmaLegacyReferralCode");

-- Preserve historic referrer awards. Only new qualifying referrals grant the receiver 500.
ALTER TABLE "BmaReferralAward" ADD COLUMN "receiverCredits" INTEGER NOT NULL DEFAULT 0
  CHECK ("receiverCredits" IN (0,500));

CREATE TABLE "AdvertiserAvatar" (
  "userId" UUID PRIMARY KEY REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "jpeg" BYTEA NOT NULL CHECK (octet_length("jpeg") BETWEEN 1 AND 46080)
);
