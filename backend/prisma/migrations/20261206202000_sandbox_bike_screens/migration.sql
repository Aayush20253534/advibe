-- Deliberately separate from physical Screen and DeviceCredential tables.
CREATE TABLE "SandboxBikeScreen" (
  "id" UUID NOT NULL,
  "areaId" UUID NOT NULL,
  "label" VARCHAR(100) NOT NULL,
  "enabled" BOOLEAN NOT NULL DEFAULT true,
  "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ(6) NOT NULL,
  CONSTRAINT "SandboxBikeScreen_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "SandboxBikeScreen_label_check" CHECK (length(trim("label")) BETWEEN 2 AND 100),
  CONSTRAINT "SandboxBikeScreen_areaId_fkey" FOREIGN KEY ("areaId") REFERENCES "Zone"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE INDEX "SandboxBikeScreen_areaId_enabled_idx" ON "SandboxBikeScreen"("areaId", "enabled");
