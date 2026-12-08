-- Legacy dimensions were derived from the input stream before normalization.
-- Leave existing delivery evidence untouched; only a new normalized output sets this flag.
ALTER TABLE "MediaAsset" ADD COLUMN "displayAspectVerified" BOOLEAN NOT NULL DEFAULT false;
