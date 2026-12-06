CREATE TABLE "AdvertiserWorkflowProgress" (
    "userId" UUID NOT NULL REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    "workflow" VARCHAR(12) NOT NULL,
    "step" VARCHAR(16) NOT NULL,
    "observedAt" TIMESTAMPTZ(6) NOT NULL,
    "issue" VARCHAR(24),
    "issueStep" VARCHAR(16),
    "issueAt" TIMESTAMPTZ(6),
    CONSTRAINT "AdvertiserWorkflowProgress_pkey" PRIMARY KEY ("userId", "workflow"),
    CONSTRAINT "AdvertiserWorkflowProgress_steps_check" CHECK (
      ("workflow" = 'onboarding'
        AND "step" IN ('profile','documents','terms','approval')
        AND ("issueStep" IS NULL OR "issueStep" IN ('profile','documents','terms','approval')))
      OR ("workflow" = 'campaign'
        AND "step" IN ('details','formats','creative','locations','schedule','review','saved')
        AND ("issueStep" IS NULL OR "issueStep" IN ('details','formats','creative','locations','schedule','review','saved')))
    ),
    CONSTRAINT "AdvertiserWorkflowProgress_issue_check" CHECK (
      ("issue" IS NULL AND "issueStep" IS NULL AND "issueAt" IS NULL)
      OR ("issue" IS NOT NULL AND "issueStep" IS NOT NULL AND "issueAt" IS NOT NULL AND
        ("issue" IN ('load_failed','upload_failed','save_failed','submit_failed','validation','quote_failed','unavailable')))
    )
);

CREATE INDEX "AdvertiserWorkflowProgress_observedAt_idx" ON "AdvertiserWorkflowProgress"("observedAt");
