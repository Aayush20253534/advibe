# Phase 14 · Security, quality and release review

This checklist distinguishes **software CI**, **hosted acceptance**, and **production sign-off**. Passing one does not imply either of the others. Preview builds must not enable real charging, payouts, device collection, automatic email or document processing.

## 1. Software evidence on the exact reviewed commit

Use the final pull request head, not a different branch or an earlier green run.
The read-only validator checks a run and its latest-attempt jobs exported by a repository operator. It rejects failed, skipped or missing required jobs, partial pagination, and mismatched run IDs, attempts and commit SHAs. It does not authenticate a locally edited export.

```sh
repo=Aayush20253534/advibe
run_id='<verified-action-run-id>'
reviewed_sha='<exact-40-digit-commit-sha>'
gh api "repos/$repo/actions/runs/$run_id" > /tmp/bma-run.json
attempt="$(node -p 'require("/tmp/bma-run.json").run_attempt')"
gh api --paginate --slurp "repos/$repo/actions/runs/$run_id/attempts/$attempt/jobs?per_page=100" > /tmp/bma-jobs.json
node scripts/bma-phase14-software-evidence.mjs "$reviewed_sha" /tmp/bma-run.json /tmp/bma-jobs.json
```

This covers lint, TypeScript, API contract and build, the disposable PostgreSQL migration/backend suite, encrypted backup and isolated restore, Chromium/Firefox/WebKit, and the fail-closed release gate. Save the run link and the three evidence artifacts. Verify Vercel **on the same SHA**; a passed preview is not necessarily a new production build. A merge commit needs an independent verification after integration.

## 2. Hosted acceptance

- On authorized staging, run the existing read-only B23 probe against the reviewed frontend and backend origins.
- With disposable staging accounts and test providers, verify signup → single email OTP → onboarding, ordinary sign-in without another OTP, and admin MFA plus reviewer role boundaries.
- Review advertiser tenant isolation, Design Studio quote-request lifecycle and nonbinding totals; try denied/disabled driver controls and admin queue actions with test records.
- Run targeted clipboard/upload/keyboard/screen-reader checks, 200% zoom, mobile layout checks and Lighthouse against the reviewed build. Review the actual measurements, not just the presence of artifacts.
- Confirm migrations from the prior schema in a disposable database. Review recovery owner, rollback order and fresh restore evidence before running migrations on owned environments.

## 3. External gates remain owner-controlled

Keep checkout/fulfillment, GPS collection, payouts, verification providers and other external integrations disabled until individually approved. Required evidence comes from the authorized staging workspace, approved provider policies, legal/privacy review, real operating inventory and a tested recovery plan. Use the existing [B23 release evidence template](../ops/b23-release-evidence.template.json) and [known blockers](KNOWN_BLOCKERS.md). This checklist is not a sales launch, provider activation or deployment approval.
