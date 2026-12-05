# BlinkMyAd expansion progress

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
