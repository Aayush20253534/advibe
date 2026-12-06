# BlinkMyAd expansion progress

## Current checkpoint — Phase 03 (partial candidate; not accepted)
Phases 00, 01 and 02 are merged. Phase 02 final head 969458947395fd711c2cf2b563c77ff2ca4a23a8 passed all eight Actions jobs and Vercel preview, then PR #19 merged as a32647101483b3392363832a4f2198104fa5fd46. Phase 03 starts from that merge commit on `bma/phase-03-authentication-kyc`.

### Implemented candidate
- Existing email registration, verification, recovery, role gates, admin MFA and session expiry are retained.
- Additive migration adds six nullable self-declared business profile fields. Create and update use shared strict validation; no GST/PAN/Aadhaar/bank data collection or automatic approval. Broad entity choices are provisional classification only, not a verified document requirement matrix.
- Responsive profile/settings sections, company information, backend verification status and explicit gated documents/bank panels.
- Active session list and revoke-other-session endpoint, tenant-scoped team roster and owner-only non-owner removal; cookie tokens, token hashes and email addresses are not returned by roster/session responses.
- Current-password reauthentication for advertiser/driver password changes, rate limit, shared password policy, conditional hash update, revocation of all sessions and reset challenges, audit event and cookie clear. Admin password workflow remains unchanged.
- API inventory updated; new real PostgreSQL integration tests for validation, CSRF, session isolation, team removal, password changes and invalidation. New browser suite captures settings at 320,390,768,1440,1536 and checks synthetic profile updates and revoke actions. CI also builds the pinned Phase 02 baseline for comparison.
- Source checkpoint before this documentation: 746bff695cb50df3e2c03e5d1919cd021d1a19a1. No production migration executed, no real provider enabled. Fresh hosted CI and screenshots are required; do not claim them passed before actual results.

### Owner-confirmed mandatory onboarding (2026-12-06)
After signup, onboarding is compulsory, staged, and cannot be skipped. Do not grant access to any normal authenticated advertiser portal feature until all required onboarding steps are completed. The PDF p1 specifically lists advertiser profile creation (name, basic details), individual/business and business type, Aadhaar authentication and PAN, email-based OTP, optional GST document upload, banking details/PAN verification, initial terms and conditions, and account deactivation with notification to BMA instead of ordinary delete. It does not define the driver-specific identity matrix, exact verification providers, a complete field-by-field matrix, or whether submission alone unlocks the portal. Keep those distinctions explicit.

Proposed implementation sequence (UI grouping, not a verbatim PDF order):
1. Account signup and email OTP (reuse existing verified state; no redundant OTP).
2. Individual/business selection and basic profile/conditional business details.
3. Aadhaar/PAN verification using approved lawful methods; optional GST document (skip is valid).
4. Banking details and approved verification, without exposing full account data.
5. Review and versioned terms acceptance, final submission.
6. Verification status screen with action-required/rejected resubmission; conservative default is no portal access until approved, pending owner confirmation whether submission or approval is the intended unlock event.

Persist progress server-side, resume after logout or refresh, derive completion from verified authoritative state rather than a client checkbox, and enforce the gate on protected routes AND business-scoped API requests. Direct URLs, switching businesses, other tabs and crafted requests cannot bypass the gate. Allow only onboarding/status/resubmission, necessary verification/recovery, support and logout before completion; public informational pages remain public. Team invitees must not inherit unauthorized access or be forced to re-submit a business owner's documents; define individual vs business requirements and existing-account rollout before activation. Never store raw Aadhaar, bank details, or identity documents in logs/fixtures; leave unconfigured provider steps unavailable and never fake success. Development uses synthetic test fixtures only. Account deactivation is separate from mandatory signup and must notify admin; preserve applicable privacy/retention processes.

Acceptance: new signup redirects to onboarding; progress survives restart; optional GST never blocks; incomplete/pending/rejected states cannot access protected functionality; completed authorized onboarding unlocks portal according to approved policy; tests exercise direct API, deep links, cross-tenant access, error/retry, provider-off, migration compatibility and all five viewport widths. Existing sessions and verified users need an explicit migration/rollout strategy; do not silently mark unknown users verified. This requirement is mandatory for Phase 03 completion, not a Phase 04 task. No code changes or live verification activation are implied by this documentation update.

### Remaining Phase 03 scope / blockers
The owner re-uploaded Avnish Sir(1).pdf (7 pages) and the notebook photo on 2026-12-06; page 1 was visually re-read. The earlier missing-PDF blocker is superseded. A separate white paper, if any, is not assumed to have been received. Still outstanding: versioned terms acceptance; verified contact change flows; pending team invitation/acceptance and role management; security activity and supported notification preferences; dedicated deactivation request and admin tracking; advertiser KYC submission, review/decision/rejection/resubmission and notifications. Document collection, bank data, identity providers and live delivery remain gated by approved policy and secure integration. Existing support and recovery links are alternatives, not equivalent implementations. Do not label Phase 03 complete or merge this partial candidate merely because CI passes.

### Merge rule (all phases)
Each phase has its own branch/PR. Require scope completion, all applicable CI checks, preview, screenshot review and no regressions before merge. Verify main after merge before starting the next phase. Do not bypass CI, weaken tests, or conflate provider readiness with synthetic test success.

### Continuation prompt
Continue Phase 03 ONLY in https://github.com/Aayush20253534/advibe on branch bma/phase-03-authentication-kyc. Read this checkpoint, Phase 00 audit, engineering readiness and blockers. Inspect current PR/head and all CI results; resolve failures without weakening tests. Review original PDF/white paper and notebook if available; preserve existing premium BMA design. Complete the remaining items above, keeping provider-dependent and sensitive collection gated until approved; add integration/browser regressions and review screenshots at all five widths. Update checkpoint with exact evidence, migrations and decisions. Merge only after approved phase scope and every required check passes. Then create Phase 04 (advertiser dashboard) from verified main using the blue dashboard reference and Phase 00 contract; preserve actual data semantics. No fake metrics. Do not start it before Phase 03 is accepted and merged.

---

## Historical Phase 02 checkpoint (pre-merge)
## Current checkpoint — Phase 02 public homepage
Phases 00 and 01 are merged through PRs #17 and #18; verified main baseline: 47d4a15c0cbca14b7faab27111b828d4603cab18. All seven Phase 01 PR jobs and Vercel preview passed before merge. Phase 02 branch: `bma/phase-02-public-homepage`. Phase 03 has not started.

### Implementation
- `src/app/(site)/page.tsx`: preserves BMA fleet video/poster, headline, artwork and city animation; adapts blue-reference hierarchy with dual role CTAs, four value cues, profile cards, benefits, five image-led format categories, four-step process, published location panel, dashboard and Design Studio previews, pilot section and closing CTA.
- `src/components/landing/phase-two-home.css`: home-only navy/cobalt composition, responsive layout, accessible controls and reduced-motion support. Existing BMA typography and public footer remain. No new runtime dependencies.
- `src/components/layout/public-shell.tsx`: home-only reference navigation, with real routes and Design Studio anchor; retains existing mobile focus handling and other route navigation.
- `src/components/landing/homepage-locations.tsx`: uses the existing public locations endpoint for the Prayagraj pilot. Loading, empty, error/retry, selected area and pagination notice are explicit; public coverage is not live screen availability. Link to the existing coverage explorer; no changes to the API or inventory.
- Bike is the proposed pilot priority, other categories are clearly marked coming soon. Existing concept imagery reused; basket display and merchandise illustrations are SVG concepts, not product photographs or evidence of hardware. Design Studio is a non-bookable preview with real contact link. No fake counts, prices, reach, testimonials, orders or claims of operation.
- Existing campaign preview is interactive and labelled illustrative. No new auth, database, provider or commercial code. The existing cinematic Prayagraj section remains even though it is additional to the blue reference; the hero uses the existing fleet composition rather than a new motorcycle photo, per preservation requirement.
- `scripts/public-browser.mjs` expands homepage coverage to 320, 390, 768, 1440 and 1536 px without dropping existing route checks. Validates profile links, five format cards, four stages, preview, failure and real-shape synthetic catalogue data.
- `scripts/phase02-home-evidence.mjs` and CI baseline job capture the original Phase 01 homepage at the same five widths. Candidate screenshots are produced by existing cross-browser public QA. No external provider is contacted by these browser fixtures.
- Code checkpoint before this documentation: f4037dc0557952d0cc9e1819e3c9fbd78b82cd1c. Consult PR and exact head for subsequent verification/fixes.

### Evidence and limits
This session used connected GitHub source writes; no local Git checkout or browser runtime was available. No screenshots or successful test results are claimed until hosted CI actually produces them. After opening the PR, inspect all jobs and artifacts: `phase02-before-chromium` (baseline) and `browser-evidence-{chromium,firefox,webkit}` (candidate home-320/390/768/1440/1536 PNG and JSON). CI artifacts have 7-day retention. Review actual screenshots for visual fidelity and compare the original blue reference; do not equate an automated test pass with pixel matching. Do not merge until all checks pass and visual acceptance is verified. No production deployment authorization or real booking readiness implied.

### Phase 02 verification checkpoint
PR #19: https://github.com/Aayush20253534/advibe/pull/19. Original candidate 33a5a4960d03e757b4206a24e2ed91efe8279302 passed all eight GitHub Actions jobs and Vercel preview (run https://github.com/Aayush20253534/advibe/actions/runs/47557386220). Actual before/after Chromium PNGs were downloaded at all five requested widths; desktop and tablet compositions were reviewed, and mobile reduced-motion screenshots exposed a duplicate hero poster. Fixed by commit 189dcd4fdddd1dd9fdc68b0b4a2a722885c959c0 and regression-tested in 47ed8efe8531a9b0a34c5e21bdba5fccc50c43c4. Fresh checks and corrected screenshot review required before merge. Do not start Phase 03 until Phase 02 is merged. No production provider changes.

### Outstanding
Phase 00 financial, KYC, inventory, hardware and provider decisions remain unresolved. Product photography and precise hero match can be refined with owner-approved assets if the illustrations are insufficient. Live screen quantities, booking, slot capacity and merchandise ordering intentionally remain gated.

## Copyable continuation prompt — Phase 03 (only after Phase 02 acceptance and merge)
Continue BlinkMyAd in https://github.com/Aayush20253534/advibe. Read `docs/BMA_EXPANSION_PHASE_00.md` and `docs/BMA_EXPANSION_PROGRESS.md`. Check main and the latest Phase 02 PR, confirm the screenshots and all required CI checks before continuing. Implement Phase 03 only: authentication, advertiser profile and KYC, respecting the attached PDF and handwritten notes. Preserve existing auth routes, role/tenant isolation, email verification, recovery, sessions, CSRF, admin MFA and Phase 01/02 design. Inspect current schema and routes before proposing additive migrations. Support individual/business classification and conditional organization fields, secure verified contact updates, versioned terms, documented account deactivation and admin notice, and role-scoped team management. Do not collect or store raw Aadhaar/PAN unnecessarily, enable real KYC or financial provider flows without approved methods, consent, legal review and sandbox verification, or make up identity verification status. Optional GST is not a universal mandatory field. Keep unknown rules gated. Test authorization/tenant isolation, expiry/replay, verification failures, document privacy, migration safety, and responsive UI. No database reset, no fake data, no weakened tests. Update progress with exact changes, commits, tests, screenshots, blockers and Phase 04 prompt. Merge only after successful checks and acceptance. Stop after Phase 03.

---

## Phase 01 historical checkpoint (pre-merge)
## Phase 01 · Advertiser foundation

Implemented on top of [Phase 00](BMA_EXPANSION_PHASE_00.md). Phase 02 has not started. The audit came from [PR #17](https://github.com/Aayush20253534/advibe/pull/17), head 359a1c6, against main a93bf33. Its documentation is included here. Check the current PR before merging either branch.

Implementation commits are 369a42838e0b306988438929881481f20b23fde3, 880a6e63261f3e177540a6bf509b7ad89254852d and ae1e023c6a09a7bfb9b7009dbb9bbb979b05863b (final code and screenshots). The following documentation commit records this handoff.

[PR #18](https://github.com/Aayush20253534/advibe/pull/18) on `bma/phase-01-portal-foundation` is open against main. Local verification passed. Hosted checks were pending at this checkpoint. Consult the [latest checks](https://github.com/Aayush20253534/advibe/pull/18/checks) for the final result. No merge or deployment was performed.

### What changed

- `src/features/advertiser-live/advertiser-shell.tsx` keeps all 11 real destinations, the official logo, notifications, profile, sign-out and business selector. Search matches portal pages. Arrow keys navigate results, Escape dismisses and outside focus closes menus. The drawer restores focus and releases scroll on desktop resize.
- `src/features/advertiser-live/foundation.tsx` exports PageHeading, DashboardGrid (metrics, feature, records), Kpi, ImageCard, DataTable, FilterBar, WithRail and PortalState. Pass real actions and accessible region labels. Error and success reuse the existing Notice component. Loading, empty and unavailable have distinct status messages. Keep unknown values separate from zero.
- `src/features/advertiser-live/advertiser-reference.css` scopes the layout to the advertiser workspace. Use the shared cobalt signal, Manrope heading stack, system body, navy navigation, white panels and existing BMA imagery. The rail stacks at 1150 px, the navigation becomes a drawer at 960 px and KPIs switch to two columns at 850 px. Wide tables scroll within a focusable region.
- `src/features/advertiser-live/reference-pages.tsx` adopts these components in existing dashboard and campaign sections. Failed or missing data no longer implies zero campaigns or a bike placement. Removed a duplicate campaign action. The reference rail starts alongside KPIs. The campaign editor inherits the shell only.
- `src/services/use-session-expiry.ts` schedules long waits in bounded intervals against the original server deadline. This fixes premature logout from browser timer overflow while retaining expiry, role checks, CSRF, visibility revalidation and tenant boundaries.
- `package.json` and `package-lock.json` patch Next.js from 16.4.2 to 16.4.6 after a baseline build security warning. No general dependency upgrade.
- `scripts/advertiser-foundation-browser.mjs` exercises responsive layout, keyboard search, profile dismissal, filters, business isolation, loading, partial, empty and failed responses, and long session expiry. `.github/workflows/ci.yml` runs it in the browser matrix and selects PostgreSQL 16 client tools for the existing disposable PostgreSQL 16 restore drill. The earlier runner used a newer client that emitted an unsupported transaction_timeout setting. All existing checks remain enabled.

### Browser evidence

Full-page Chromium captures use intercepted synthetic responses only. Each folder contains dashboard, campaigns and create-campaign at 320, 390, 768, 1440 and 1536 px. The last matches the desktop dashboard reference dimensions of 1536 × 1024. Open [all baselines](phase-01/before) or [all results](phase-01/after).

| View | Baseline | Phase 01 |
| --- | --- | --- |
| dashboard | [1440](phase-01/before/dashboard-1440.webp) · [768](phase-01/before/dashboard-768.webp) · [390](phase-01/before/dashboard-390.webp) · [1536](phase-01/before/dashboard-1536.webp) · [320](phase-01/before/dashboard-320.webp) | [1440](phase-01/after/dashboard-1440.webp) · [768](phase-01/after/dashboard-768.webp) · [390](phase-01/after/dashboard-390.webp) · [1536](phase-01/after/dashboard-1536.webp) · [320](phase-01/after/dashboard-320.webp) |
| campaigns | [1440](phase-01/before/campaigns-1440.webp) · [768](phase-01/before/campaigns-768.webp) · [390](phase-01/before/campaigns-390.webp) · [1536](phase-01/before/campaigns-1536.webp) · [320](phase-01/before/campaigns-320.webp) | [1440](phase-01/after/campaigns-1440.webp) · [768](phase-01/after/campaigns-768.webp) · [390](phase-01/after/campaigns-390.webp) · [1536](phase-01/after/campaigns-1536.webp) · [320](phase-01/after/campaigns-320.webp) |
| create-campaign | [1440](phase-01/before/create-campaign-1440.webp) · [768](phase-01/before/create-campaign-768.webp) · [390](phase-01/before/create-campaign-390.webp) · [1536](phase-01/before/create-campaign-1536.webp) · [320](phase-01/before/create-campaign-320.webp) | [1440](phase-01/after/create-campaign-1440.webp) · [768](phase-01/after/create-campaign-768.webp) · [390](phase-01/after/create-campaign-390.webp) · [1536](phase-01/after/create-campaign-1536.webp) · [320](phase-01/after/create-campaign-320.webp) |

At 390 px the baseline exceeded the viewport by 145 px on Dashboard and 229 px on My Campaigns. The final measurements were zero on all 15 combinations. The off-screen accessible action label needed a positioned ancestor inside the scrolling table. The phone layout keeps the business selector and primary action separate, and the tablet layout gives the heading and controls independent rows.

Compared with the blue dashboard, campaigns and builder images, the foundation retains navy navigation, left search, right account controls, image panels, metric rows and desktop rails. The real business selector, logout, breadcrumbs and available routes remain. Full page matching, measured performance charts, maps, actual creative previews, commercial fields and the five-section editor belong to their respective later phases. Counts remain limited to loaded records. No invented spend, reach, badges or orders. The homepage was untouched.

### Verification and limits

- Local production run of `npm run check` passed lint (one existing dependency warning in google-coverage-map.tsx at line 89), TypeScript, 166 tests, API route inventory and production build.
- Chromium passed `npm run test:portal-shell` (18 checks including role gates, sign-out, accessibility scans and drawer behavior), `npm run test:live-browser` (3 role flows), and the new foundation suite. These are browser fixtures. No live tenant, provider, payment, production deployment or database was used locally.
- To reproduce, run `npm ci`, `npm run check`, then `npm run start -- -H 127.0.0.1 -p 3101`. With Playwright Chromium installed, run `CAPTURE_DIR=/tmp/bma node scripts/advertiser-foundation-browser.mjs`. Set PW_CHROMIUM_PATH for a system browser. For historical comparisons use the same capture script against the baseline server with BASELINE=1 to record pre-existing overflow.
- Check GitHub for the latest browser matrix, backend, restore and release jobs. Firefox and WebKit were not run locally. Phase 00 decisions and provider gates remain open. No release approval is implied.

## Copyable continuation prompt for Phase 02

> Work on Phase 02 only, the public homepage of BlinkMyAd in https://github.com/Aayush20253534/advibe. Read docs/BMA_EXPANSION_PHASE_00.md and docs/BMA_EXPANSION_PROGRESS.md. Check main, the Phase 01 PR, its latest commits and CI. Start from the verified revision containing Phase 01, using its branch if unmerged. Preserve unrelated changes. Do not repeat Phase 01 or begin Phase 03.
>
> Use the original blue AdVibe full homepage image as the composition reference. Retrieve it from the supplied project files or ask for it if unavailable. Match section order, image placement, proportions, spacing, card density, navigation and visual hierarchy as closely as possible. Retain the official BlinkMyAd logo, cobalt, Manrope, premium photography, cinematic fleet video and poster, existing motion and reduced-motion fallback. CASTADI is a functionality reference only. Resolve major hero conflicts with me before replacing the existing creative.
>
> Inspect src/app/(site)/page.tsx, public layout, navigation, footer, landing components, styles, assets, metadata, routes and browser tests. Capture the current home first. Build the branded header and image-led hero with advertiser and partner actions, four value cues, two profile choices and benefits, illustrated formats, four-step process, location picker, dashboard and Design Studio previews, closing CTA and footer. Use working routes, published data and honest empty or coming-soon states. Keep Prayagraj as the pilot. Never invent scale, availability, prices, results or endorsements. No inactive controls that look live.
>
> Preserve auth, business switching, role permissions, APIs, SEO, security and provider gates. No database resets, commercial activation, deployment or unrelated portal redesign. Check keyboard access, contrast, image loading, video performance and reduced motion. Run the app and compare real screenshots at the reference width and 1440, 768, 390 and 320 px. Fix overflow and visual discrepancies. Run npm run check, public browser tests and relevant regressions. Push a review PR, verify CI and resolve introduced failures without weakening tests. Merge only with authorization and green checks. Update this progress file with exact commits, PR, changed files, screenshots, results, deviations, blockers and a complete Phase 03 prompt. Stop after Phase 02.
