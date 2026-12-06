CREATE TABLE "SupportScreenshot" (
  "id" UUID NOT NULL,
  "uploadedByUserId" UUID NOT NULL,
  "businessId" UUID NOT NULL,
  "ticketId" UUID UNIQUE,
  "storageKey" VARCHAR(350) NOT NULL UNIQUE,
  "contentType" VARCHAR(32) NOT NULL CHECK ("contentType" IN ('image/png','image/jpeg','image/webp')),
  "sizeBytes" INTEGER NOT NULL CHECK ("sizeBytes" BETWEEN 16 AND 20971520),
  "storageVersionId" VARCHAR(512),
  "verifiedAt" TIMESTAMPTZ(6),
  "expiresAt" TIMESTAMPTZ(6) NOT NULL,
  "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "SupportScreenshot_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "SupportScreenshot_upload_fkey" FOREIGN KEY ("uploadedByUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "SupportScreenshot_business_fkey" FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "SupportScreenshot_ticketId_fkey" FOREIGN KEY ("ticketId") REFERENCES "SupportTicket"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "SupportScreenshot_verified" CHECK (
    ("verifiedAt" IS NULL AND "storageVersionId" IS NULL AND "ticketId" IS NULL) OR
    ("verifiedAt" IS NOT NULL AND "storageVersionId" IS NOT NULL)
  )
);
CREATE INDEX "SupportScreenshot_businessId_uploadedByUserId_expiresAt_idx" ON "SupportScreenshot"("businessId","uploadedByUserId","expiresAt");
