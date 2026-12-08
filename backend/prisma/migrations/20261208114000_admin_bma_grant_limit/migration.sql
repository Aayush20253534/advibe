-- Raise the positive per-grant limit only. Deduction caps and append-only audit stay unchanged.
ALTER TABLE "BmaAdminAdjustment"
  DROP CONSTRAINT "BmaAdminAdjustment_delta_check",
  ADD CONSTRAINT "BmaAdminAdjustment_delta_check"
    CHECK ("delta" BETWEEN -10000 AND 1000000 AND "delta" <> 0);
