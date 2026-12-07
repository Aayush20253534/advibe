# BlinkMyAd production roadmap

This document tracks the commercial launch work, separate from the earlier BMA UI expansion phases. The target is initially 1,000 customers and 100 active screens. This batch changes the application only; Vercel, Render, Neon, Upstash and media storage remain in place. It neither turns on a paid provider nor approves commercial production.

## Phase 00 — Current baseline (2026-12-07)

Reviewed `main` at [6706c39](https://github.com/Aayush20253534/advibe/commit/6706c3949d04cfbc7a62fecc7908715f8c56d324). This is a code baseline, not an independent security audit or a claim that every provider feature is live.

| Layer | What is in the repository |
| --- | --- |
| Web | Next.js App Router, React, TypeScript and separate advertiser, driver, admin and standalone screen portals. Authenticated browser API calls use the same-origin, allowlisted Next relay. |
| API/data | Express and Node, Prisma 6 and PostgreSQL/Neon, plus Upstash for the public location catalogue. The [schema](../backend/prisma/schema.prisma) has 104 models and 61 versioned migration directories at baseline. Tenant access, rate limits, CSRF, body size limits and route-specific Admin step-up are enforced by the backend. |
| Identity, media and providers | Session cookies, Resend email, Admin authenticator, and private signed storage adapters. Commercial payment/payout, shared device playback and media worker controls are separately gated. Private BMA pilot code does not establish commercial readiness. See [deployment settings](DEPLOYMENT_AND_ENVIRONMENT.md) and [B23 release controls](PART_23_RELEASE.md). |
| API inventory | [Frontend relay policy](../src/services/api-route-policy.mjs), [current route inventory](../contracts/api-routes.current.json) and [backend router registration](../backend/src/app.ts). |
| Delivery | Area-matched phone pilot supports rotation at full-clip boundaries and fractional slots based on confirmed airtime. Campaign budgeting, general fleet fairness and physical-screen proof still need independent acceptance. |
| CI | [Main workflow](../.github/workflows/ci.yml) runs lint, types, frontend checks/build, isolated PostgreSQL migration/integrations and Chromium/Firefox/WebKit smoke, plus baseline evidence, restore and release gates. [Baseline hosted run](https://github.com/Aayush20253534/advibe/actions/runs/47794328316) is not evidence for later commits. |
| Performance | Prior single cloud probe reported ~6.1 s homepage TTFB, ~6.7 s public pilot-city response through the relay, and ~3.0 s direct Render response. Older Lighthouse lab runs reported ~4.2 s homepage LCP and 0.255 login CLS. These observations are not India field metrics, and should be remeasured cold and warm on the same network before claiming improvements. |

## Phase 01 — Initial release and cache boundary hardening

- Commercial B23 release refuses to start with Admin MFA explicitly disabled. Private staging behavior stays unchanged; existing key and auth validation still runs separately.
- When running on Render, the commercial gate checks its [provider-reported deployed Git SHA](https://render.com/docs/environment-variables) against the reviewed SHA. This supplements, not replaces, the existing release signoffs. Other runtime environments still require separate artifact verification by the release owner.
- The browser API relay consistently marks forwarded responses and local rejections as private/no-store, without changing their status, error envelope or allowed route surface.
- **Local evidence (2026-12-07):** 3/3 B23 release-gate tests and 9/9 relay/runtime-contract tests passed. ESLint passed for the changed relay and runtime test. Hosted results must be recorded against the exact rollout commit.
- **Dependency scan:** `npm audit --omit=dev` returned 0 frontend findings and 7 backend findings (4 high, 3 critical), grouped around the current Prisma/Argon2 and their transitive dependencies. npm did not offer an automatic fix for the flagged paths. Triage applicability and patched upgrade paths before commercial launch. This is separate from whether GitHub CI passes.
- **Still open:** Independently review strict CSP in report-only mode against real providers, distributed rate-limit coverage and proxy assumptions, secure media-processing acceptance, branch/required-check protection consistent with the release workflow, and ongoing dependency/secret scanning. Do not disable the current controls to get a launch green light.
- **Rollback:** Redeploy or revert the application commit for the affected service and verify prior checks; no schema, secrets, provider flags or account data changed in this hardening batch. For a commercial admission failure, correct review/deploy provenance rather than disabling MFA or bypassing approval.

## Phase 05 — First frontend performance rollout

- TanStack Query keeps Dashboard summary, My Campaigns counters and filtered/paginated campaign results in memory, scoped to the verified session and business. Dashboard and campaign pages reuse matching reads rather than restarting them at every mount.
- Data stays fresh for 10 seconds; unused queries are collected after 60 seconds. Matching successful writes invalidate affected reads, and session boundaries clear the cache. This does not change the HTTP relay's no-store policy, cache balances or payment actions, or persist account data between sessions.
- The campaign delivery map module loads only when opened. The homepage uses the poster first, defers decorative video until after page load/idle, and skips the video when the browser reports reduced motion or data saver.
- **Rollback:** Revert the frontend changes and redeploy the previous web build. No database migration or cache service changes are required.

## Stage A — Codebase before migration

| Phase | Status / remaining evidence |
| --- | --- |
| 00 Baseline | Initial code/CI/performance baseline recorded above. |
| 01 Critical security | First code-only controls above; remaining acceptance is open. |
| 02 Advertising engine | Private rotation and fractional airtime already exist. Validate overlapping bookings, concurrency, capacity, duplicate receipts and real-screen operation. |
| 03 Financial integrity | Review wallet atomicity and invariants for double debits/credits, reversal, refund, referrals and underdelivery; add reconciliation evidence. |
| 04 API and database security | Expand tenant-boundary, document authorization and retention tests, review GPS minimization and least-privilege database credentials. |
| 05 Frontend performance | First slice above; measure cold/warm authenticated route loads, media transfers and interaction timings before expanding. |
| 06 Backend performance | Measure hot queries and contention before indexes or aggregation; keep balances, session decisions, reservations and private telemetry out of shared caches. |
| 07 End-to-end testing | Run cross-role/browser, checkout, wallet, reporting and physical screen acceptance on isolated data; record exact run and deployment SHAs. |

Stage A exit: critical software defects resolved, financial invariants and isolated end-to-end flows tested, exact checks green, and remaining launch blockers named.

## Deferred stages

- **08–16: AWS migration.** Account/IAM/VPC, containers/CI, ECS backend, RDS, Valkey, storage/CDN, workers/queues, frontend, monitoring/security. No cloud services or migrations in Stage A.
- **17–24: Commercial screen platform.** Device provisioning/IoT, dedicated Android player, fleet scheduler, GPS, verified proof-of-play, analytics, driver operations and financial provider integration.
- **25–30: Acceptance and launch.** Defensive security assessment, isolated load tests, recovery drills, controlled hardware pilot, production launch and optimization.

Before rollout, run frontend lint/types/runtime and contract tests/build, backend checks against isolated PostgreSQL when touched, and applicable browser checks. A temporary `release-verify/**` branch runs the same read-only synthetic CI jobs on the exact candidate SHA before a direct fast-forward to `main`; it neither creates a PR nor grants production release approval. Publish exact evidence, outstanding blockers, and the last known-good deploy before changing production. Paid services and commercial providers require separate authorization.
