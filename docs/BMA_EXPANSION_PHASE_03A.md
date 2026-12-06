# Phase 03A · Visual audit and handoff

## Final correction candidate — validation pending

Recovered the original 1536×1024 eight-panel generated concept master (`assets/placement-concepts/blue-wave-grid.png`, Git blob 65816e15a76b1a70d867454ecf875da9c38c0817). `npm run assets:placements` deterministically crops the seven approved panels to 512×256 WebP files using the existing Next.js sharp dependency. Build, development and frontend test scripts run generation automatically. These are illustrative source-resolution crops, not installation photography. The eighth panel is not an additional format. Bike bag and car interior retain their operational IDs; bike basket, auto interior, LED van, billboard and bus seat-back remain non-bookable concepts. Helmet, auto exterior and car rear-window keys are preserved for historical records only; new API actions reject them. The previous CI revision dc317de passed backend, restore and Vercel but failed an obsolete frontend format-count assertion, now replaced with an exact allowed-ID test. Verify final CI and responsive screenshots before merge. No production activation or migrations.

## Owner correction — incomplete, do not merge yet

Only seven placement concepts are approved: bike bag, bike basket, car driver-seat back, auto passenger-facing interior, LED van, billboard and bus seat-back. Helmet, car rear-window and auto exterior offerings are excluded. This checkpoint removes incorrect public catalogue entries, updates public concept images and the sample preview using the existing interior/basket assets, and keeps future concepts explicitly unavailable. This is not the final asset replacement. Verify and integrate the seven corrected master images, audit all portal and backend creation/provisioning/pricing/availability paths, preserve historical keys, and repeat responsive visual review and CI before merging. No production settings or historical records changed.

Baseline `e51f3672f2ef78d66d9c13de9cec2f1d4d81dc11`. GitHub confirmed merges [18](https://github.com/Aayush20253534/advibe/pull/18), [19](https://github.com/Aayush20253534/advibe/pull/19) and [20](https://github.com/Aayush20253534/advibe/pull/20). Reviewed the blue reference screens, notebook and seven-page brief alongside the route tree, image consumers, CSS, videos/posters and original stills. Earlier Phase 00 helmet proposals and Phase 02 public Studio are superseded permanently. Preserve historical records. Studio belongs behind advertiser authentication and approval in Phase 11.

## Decisions

Paths below are relative to public/images/blinkmyad unless specified. The generated inventory gives exact dimensions and consumers. Use natural daylight, warm stone, navy hardware and one cobalt ribbon graphic with no simulated customer copy. All new scenes are synthetic concepts, including people. They establish neither deployment nor endorsement.

|Surface and component|Original and issue|Decision and target|
|---|---|---|
|Home opening, city, shared campaign preview|homepage/01 and 05 video pairs, interactive sample UI|Keep native poster ratios, motion fallback and labelled sample controls|
|Home profiles, benefits, steps, discovery, closing|Role glyphs lack context, basket SVG lacks mounting detail|Use portraits and real-material concepts in existing cards, retain functional icons, location states and CTA contrast|
|Catalogue, About, contact, driver tabs, advertiser marketing, how it works|ad-formats and root vehicle stills alternate studio and generic streets|Use centered square masters for landscape crops. Keep distinct side placement, never substitute interior for exterior|
|Pricing, help, locations, legal, secondary pages|Fleet, city and text-led pages|Retain clear hero compositions and operational copy|
|Shared FormatPreviewArt and legacy wizard|Redundant line drawings and retired choices|Use concept photos, suppress retired options and keep neutral history labels|
|Advertiser overview, marketplace, campaigns, builder|Repeated product tiles and retired thumbnails|Share placement imagery across cards, summaries and small row thumbnails, separate examples from customer creatives|
|Onboarding, KYC, settings, team, support, billing|Mostly forms, states and icons|Keep task focus, document controls and empty/loading states. No decorative table imagery|
|Authentication, driver and admin|Cinematic auth/driver art, operational controls and Lucide icons|Keep approved opening art and accessible controls. No new authority or inventory|
|Private merchandise|No editable library|Prepare neutral studio masters, alternatives, editable print regions and illustrative examples outside public|

## Implementation and evidence

- [Asset inventory, dimensions, routes and removals](phase-03a/inventory.md)
- [Visual comparison and responsive checks](phase-03a/comparison.md)
- [Private product pack and editing instructions](../assets/advertiser-studio/README.md)

Thirteen generated public WebPs cover two roles, daytime and evening bike rear, basket, car interior and rear, auto interior, side and rear, van, billboard and bus. The first cabin draft showed the passenger seat. The replacement aligns with the right-hand steering wheel. The new side image matches the other street scenes. The dashboard and builder use only supported placement IDs. Future concepts have no booking actions. Historical records retain their original keys. The homepage video, matching fallbacks, official mark, Manrope, city motion and form controls remain intact. About no longer positions a second logo over unrelated pixels.

Studio has six transparent neutral masters, six alternate views, seven example images, seven SVG masks, seven linked templates and eighteen presentation derivatives. A second sugar packet cutout eliminated a background halo. Product masters are optimized WebPs. No Studio files are served by the app. Keep all commercial rules provisional until approved.

## Release record

[PR 21](https://github.com/Aayush20253534/advibe/pull/21) is the authoritative merge record, including the final SHA and checks. This pre-merge checkpoint records audit 38e99af, integration 75157cc, responsive fixes fac1d56 and private assets ae113e1. Use the PR merge event to verify completion. Local checks included ESLint (existing GoogleCoverageMap dependency warning), TypeScript, 166 frontend tests, Express contract parity, production build, synthetic advertiser checks and public Chromium. Require successful final Actions including backend integration, PostgreSQL migrations and restore, browser matrix and release validation, plus Vercel. The two historical phase baseline jobs are conditional. No production release approval is implied.

Keep ADVERTISER_KYC_VERIFICATION_ENABLED=false for launch. Signup email OTP, onboarding evidence, authorization, scanner and tenant checks remain mandatory. No credentials, provider activation, production migration or booking logic changes. Verified hardware and installation photography, approved commercial terms, actual inventory, storage/scanner readiness, rollout decisions and provider approvals remain external dependencies.

## Phase 04 continuation prompt

Implement Phase 04 only, the advertiser dashboard, in Aayush20253534/advibe. Verify merged PR 21 and current main before branching. Read Phase 00, progress, this audit, the blue dashboard reference and existing blockers. Capture the current dashboard first. Inspect reference-pages.tsx, foundation, portal shell, data hooks and server authorization. Preserve Manrope, cobalt/navy, responsive navigation and the reviewed image family.

Match the reference hierarchy for greeting and date, four KPI cards, featured placement, quick actions, performance chart, top format, recent campaigns, location coverage and media. Establish each metric's definition, period, timezone, currency and authorized source. Use business-scoped aggregates across all pages where supported. Never turn a partial list into a total. Show unavailable when data is missing, zero only for a measured zero, and CTR only when both real interactions and a valid denominator exist. Keep concept art separate from uploaded creatives. Handle switching businesses, stale responses, loading, empty, partial, denied, error and retry states. Link only to implemented destinations.

Enforce approved advertiser access, ownership, team permissions and cross-tenant isolation on server reads and deep links. Preserve OTP, uploads, session and payment safeguards. Keep independent verification configured false. Exclude retired placements and defer all Studio UI to Phase 11. Avoid unrelated campaign builder, checkout or admin changes. No production migrations, credentials or service activation.

Test aggregate correctness, pagination, switching and isolation with synthetic data. Check keyboard, contrast, reduced motion and all five widths. Review before and after screenshots. Run repository checks, browser matrix, database and release gates. Update progress and a Phase 04 document with evidence, dependencies and Phase 05 handoff. Open a separate PR and merge only after final green Actions, Vercel and visual review. Stop there.
