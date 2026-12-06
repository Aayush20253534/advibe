CREATE TABLE "CreativeThumbnail" (
    "assetId" UUID NOT NULL,
    "png" BYTEA NOT NULL,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "CreativeThumbnail_pkey" PRIMARY KEY ("assetId"),
    CONSTRAINT "CreativeThumbnail_assetId_fkey" FOREIGN KEY ("assetId") REFERENCES "MediaAsset"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "CreativeThumbnail_png_size" CHECK (octet_length("png") BETWEEN 1 AND 22000)
);
