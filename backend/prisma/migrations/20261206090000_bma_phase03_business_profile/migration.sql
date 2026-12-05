-- Additive; existing business identities and verification decisions remain unchanged.
ALTER TABLE "Business"
  ADD COLUMN "organizationType" VARCHAR(32),
  ADD COLUMN "industry" VARCHAR(100),
  ADD COLUMN "website" VARCHAR(255),
  ADD COLUMN "addressLine" VARCHAR(250),
  ADD COLUMN "billingState" VARCHAR(100),
  ADD COLUMN "postalCode" VARCHAR(6);
