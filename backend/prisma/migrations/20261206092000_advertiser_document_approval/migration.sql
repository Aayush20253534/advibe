ALTER TABLE "User" ADD COLUMN "advertiserApprovalBasis" VARCHAR(32), ADD COLUMN "advertiserTermsDigest" CHAR(64), ADD COLUMN "advertiserTermsAcceptedAt" TIMESTAMPTZ(6);
CREATE TABLE "AdvertiserDocument" (
 "id" UUID NOT NULL, "userId" UUID NOT NULL, "kind" VARCHAR(16) NOT NULL, "contentType" VARCHAR(60) NOT NULL,
 "sizeBytes" INTEGER NOT NULL, "storageKey" VARCHAR(350) NOT NULL, "storageVersionId" VARCHAR(200), "sha256" CHAR(64),
 "status" "KycDocumentStatus" NOT NULL DEFAULT 'PENDING_UPLOAD', "uploadExpiresAt" TIMESTAMPTZ(6) NOT NULL,
 "retentionUntil" TIMESTAMPTZ(6) NOT NULL, "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 CONSTRAINT "AdvertiserDocument_pkey" PRIMARY KEY ("id"),
 CONSTRAINT "AdvertiserDocument_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
 CONSTRAINT "AdvertiserDocument_kind_check" CHECK ("kind" IN ('aadhaar','pan','bank','gst')),
 CONSTRAINT "AdvertiserDocument_size_check" CHECK ("sizeBytes" BETWEEN 1 AND 10485760)
);
CREATE UNIQUE INDEX "AdvertiserDocument_storageKey_key" ON "AdvertiserDocument"("storageKey");
CREATE INDEX "AdvertiserDocument_userId_kind_createdAt_idx" ON "AdvertiserDocument"("userId","kind","createdAt");
