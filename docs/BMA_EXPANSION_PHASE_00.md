# BlinkMyAd product expansion — Phase 00 audit and execution brief

Date: 2026-12-06. Baseline main: a93bf33e449b99ff725b033005a9f3f3bf7f3704.
Status: discovery and documentation only. No runtime code, production data, deployment, provider settings or prior migrations changed. This new product roadmap is separate from the historical engineering-readiness phases in docs/ENGINEERING_READINESS_REPORT.md.

## Authority and design constraints
- Owner explicitly requests almost-identical visual composition to the four blue AdVibe references: homepage, advertiser dashboard, My Campaigns, Create Campaign. Retain layout, image-rich cards, ordering, table structure, summary rail, navigation hierarchy and information density; use official BMA brand, assets and premium styling. Existing BMA design is the standard for other pages. Do not turn these into generic template dashboards. The owner asked to preserve existing BMA premium feel rather than rebrand it.
- Handwritten PDF (Avnish Sir.pdf, seven pages) and notebook photograph have higher authority for business rules than the CASTADI screenshots. CASTADI is a secondary functional reference only; do not copy orange/black skin, unrelated prices, metrics, sample accounts or duplication. GeM registration screenshot is a reference for entity classification, not an instruction to duplicate government onboarding rules.
- Original images/PDF are in the owner's ChatGPT conversation, not copied into this repository. Reattach the four blue reference images and handwritten documents in new visual implementation chats. Keep competitor account identifiers/IP addresses and private notes out of public artifacts. No generated visuals are proof of deployed hardware.
- Existing tokens: signal #1958F5, ink #171A20, paper #F6F7F9, white #FFFFFF, purple #5415FF; Manrope headings, system UI body; retain current logo assets, motion, BMA artwork, shared accessible components. Existing public home is cinematic with video/poster; integrate reference section composition without silently destroying premium hero. Resolve any direct layout conflict with owner review.
- Reference counts, prices, dates, geographic reach, CTR, user names, and claims such as India-wide scale are sample data only. No invented production records, unavailable actions must say so. Launch geography remains Prayagraj until approved expansion.

## Evidence inspected
- README.md, package.json, docs/README.md, docs/ENGINEERING_READINESS_REPORT.md, docs/KNOWN_BLOCKERS.md, docs/QA_RESULTS.md, docs/FEATURE_AUDIT.md; system docs 02,03,04,05,06,07,08.
- src/app/globals.css, src/app/(site)/page.tsx, src/features/advertiser-live/{portal,workflows,operations}.tsx, src/services/api-route-policy.mjs, tests/b3-advertiser-live-contract.test.mjs, scripts/{portal-shell-browser,public-browser}.mjs.
- contracts/api-routes.current.json parsed: 156 Express method/path entries across 25 router source files. This is an inventory, not complete OpenAPI. backend/prisma/schema.prisma parsed: 68 Prisma models. These counts are at baseline, not live production. Historical restore count (70 DB tables) is a different metric.
- backend/src/modules/reservations/routes.ts confirms explicit screen locks, transactional hold items, unique screen/date inventory, expiry and idempotency. Pricing route file is split into pricing/admin.ts, discounts.ts, quotes.ts per contract; no claim of exhaustive implementation review.
- Read-only connector inspection; no checkout, fresh test execution, full tree enumeration, pixel comparison or live staging validation in this phase. Historical QA reports describe passing 154 frontend and 222 backend tests/subtests and synthetic browser CI; do not treat as current execution or live provider proof. Inspect fresh CI before each merge.

## Existing architecture to retain
Next.js 16.4.2 / React 19 / TypeScript / Tailwind 4 / Motion / Recharts / Zustand; Express 5 / Prisma 6 / PostgreSQL. Same-origin relay with allowlist, cookie sessions, CSRF, backend role & business membership, admin MFA, idempotency and audit. Dedicated ADVERTISER, DRIVER, ADMIN roles; BusinessRole OWNER/MANAGER/VIEWER. Do not rename historical advibe identifiers or migrations for branding.

Public routes verified from browser script: /, /for-advertisers, /for-drivers, /ad-formats, /how-it-works, /pricing, /locations, /about, /contact, /help-center, /terms, /privacy, /login, /signup, /forgot-password, /reset-password, /verify.
Advertiser routes evidenced in portal.tsx: /advertiser, /advertiser/campaigns, /advertiser/campaigns/:id, /advertiser/create-campaign, /advertiser/creatives, /advertiser/ad-formats, /advertiser/locations, /advertiser/billing, /advertiser/reports, /advertiser/notifications, /advertiser/support, /advertiser/settings. Portal browser tests expect 11 advertiser, 14 driver and 18 admin nav links; driver and admin page inventory must be enumerated from source when their phases start. Driver /driver and /driver/earnings verified; admin route paths via src/lib/admin-paths.mjs. Do not expose sensitive operator entry points publicly. Maintain redirects/bookmarks if adding paths.

## Visual page contracts (desktop)
1. Home: navy branded header/navigation; image-led hero with prominent message and advertiser/partner CTAs; four value cues; choose profile two cards and benefits; image-rich format grid; four-step process and location picker; product dashboard preview alongside Design Studio preview; branded closing band/footer. Existing BMA cinematic fleet video, Prayagraj pilot, premium type and motion should survive adaptation. Use accurate availability and only real numbers; no "India's first" without evidence.
2. Dashboard: left sidebar and header with search/profile/notifications; greeting/date; four KPI cards; large featured format photo/banner, quick-actions panel, performance chart and top format; recent campaigns table with creative thumbnails; location map/area counts, media uploads; full-width Design Studio product strip. Data must be business scoped; useful zero states; CTR only if actual measured interaction exists.
3. My Campaigns: heading and create button; four KPI cards; right insights/quick actions/promo/help rail; search, status/format/sort filters and tabs; image-rich row table for details, format/location, dates, budget/spend, state, actions and pagination. Do not represent review-approved as live, or budget as spend.
4. Create Campaign: numbered sections (campaign details, format cards, creative upload/preview, location/screens, schedule/budget), persistent right summary with selected image, formats, location/count, dates, cost and estimated reach, save draft, help and launch/review action. Preserve review/payment gates. On mobile stack summary and sections, keep actions accessible. Existing 3-step editor needs substantive change; don't bypass approval or create fake selections.
- Design acceptance: compare actual screenshots to attached reference at 1440 desktop (also reference aspect/viewport), 768 and 390 widths; no overflow, image clipping, crowded text, invented metrics, inaccessible controls; preserve reduced motion and keyboard/focus. QA loading/error/empty/partial/populated synthetic data explicitly labeled in test fixtures only.

## Requirements and feature gap register
Status refers to evidence at baseline; not production readiness.

| Area | Existing evidence | Target and change |
| --- | --- | --- |
| Public site | Existing 17 public/auth paths, cinematic homepage; three current format cards auto/car/rear | Reorder as blue ref, profile choices, formats/coming soon, live location selector, Design Studio preview; preserve BMA assets |
| Auth | email registration/verify/login/recovery/session/logout; role gates | individual/business classification, conditional verified contact changes, terms version, deactivation & admin notice; secure session activity |
| Business/KYC | User/Business/BusinessMembership; business verification state; driver documents only in inspected schema | type + legal profile, conditional PAN/GST/Aadhaar lawful verification, advertiser document records, bank/refund beneficiary as needed; team invites + permission enforcement; optional GST per note |
| Dashboard | Dashboard() in workflows.tsx, recent campaigns, next step and hero | reference composition; authoritative aggregate API/read models for plays, spend, inventory and activity; media/studio previews |
| Campaign listing | CampaignIndex/CampaignTable/Detail, states and search | blue table, thumbnails, status/format/date filters, cost vs spend and derived delivery state, safe actions and pagination |
| Campaign builder | CampaignEditor/CampaignFlow: name+creative, schedule, review; Campaign has one required creative, dates/weekdays/start/end minutes | reference five sections, objectives/industry/audience metadata, draft-safe progressive inputs, format/location/screen selection and scheduling, quote rail; preserve immutable submission and moderation; confirm multi-creative rules |
| Media | /creatives + private asset intent/complete and review | previews/reuse, file validation, format constraints; storage+scanner remain gated |
| Locations/formats | City/Zone/Location/Screen/Vehicle, published formats; /inventory/screens, paired approved inventory; Prayagraj constraint | State/region layer (City.state currently CatalogState, not geography), area counts, real bookable capacity, recommendations, saved screen/group records; map integration optional/gated |
| Pricing/booking | RateRevision.ratePaisePerScreenDay, PriceQuote immutable snapshots, ReservationHoldItem unique hold/screen/date, InventorySlot PK(screenId, serviceDate) | slot-based shared inventory, duration and plays/day, multi-advertiser capacity, versioned policy and explicit legacy compatibility; critical architecture change |
| Quotations/payment | /pricing/quotes, /reservations/holds, /payments/orders, provider webhook, invoices/refunds, MoneyAndQuotes | quote UX, confirmed bookings and payment lifecycle, invoice export, no fake wallet; preserve immutable financial records |
| Wallet/credits/referral | DiscountPolicy, payment and driver ledger; no dedicated advertiser wallet/referral models or routes in inspected inventory | separate cash vs promotional ledger, expiry/reversal/idempotency, referral eligibility/reward snapshots; provider and legal approval before enabling |
| Analytics/monitoring | PlaybackProof/ExposureAggregate/Heartbeat/GpsSample/DeliveryPlan, reports, campaign exposures | advertiser-scoped aggregates, timeline/heatmap/maps, Proof of Play export, actual completed plays vs estimated exposures; no claimed human impressions |
| Support/settings | SupportTicket/SupportMessage/UserNotification; ticket-bound notifications; existing Profile/Settings, FAQ | separate preferences, general events, security alerts, searchable knowledge center with actual articles, support threads, verified channel delivery, avoid duplicate UI |
| Design Studio | No dedicated product/order/design models or routes in baseline inventory | product catalog/variants, design draft and preview, artwork/logo/text/QR, quote/MOQ, order and fulfilment state; new module |
| Driver | application/agreement/documents/vehicle/screen/GPS consent/earnings/settlement models and APIs | retain, align available placements, operational activity and payout UX; verify hardware and legal prerequisites |
| Admin | admin roles, decisions, reports, audit, geo, prices, finance, review | expand settings for formats, region hierarchy, capacity, credit/referral and merchandise, least privilege, audit and approval |

## Handwritten business inputs (not final rules)
PDF p1: individual/business profile, basic details, Aadhaar/PAN, email OTP, optional GST document, deactivate with notification/no ordinary deletion, banking verification and terms. Use authorized providers, consent, minimum data and applicable retention/deletion; no raw identity data in Git/browser logs.
p2: bike first, rest coming soon, signup reward appears 500 virtual credits at 1 credit = INR 1, payment options, referral tiers and code example BMA/region/PIN. Exact reward thresholds and whether signup grant is unconditional unclear.
p3: recommended locations; state > city > area and screen counts; Lucknow example not evidence of real inventory.
p4: starting budget INR 500/day; 2,400/day at 15s, 24 clients, 100 slots/client/day; 10/15/30s, per-screen/day pricing, example INR 10/slot and GST ambiguous. 2,400 x 15s = 10 hours; 24 x 100 = 2,400. Capacity is theoretical (no gaps/downtime). Do not hardcode rates.
p5: MoundWeb/sales hiring/leadgen/CRM/marketing materials appears separate; do not expand BMA scope without owner.
p6: 10am–8pm (unclear if for screens), logo upload, order quantity, cups 150/200/250/300 ml readings approximate, sample MOQ 1,000; pricing unconfirmed. p7 blank.
Notebook: QR; industry/location/business-category targeting; minimum quantity 1,000 noted; paper cup, bottle, napkin/sachet/oregano packing and T-shirt; bike rear bag/screen, bike basket screen, car behind driver's seat, auto interior back centre, vans/billboards/bus seats; advertiser/driving partner/admin. Helmet from blue ref requires approved configuration. Physical and digital formats need distinct fulfillment/booking behavior. GeM ref lists proprietorship, firm, company, trust/society/association, central/state government; individual is from PDF. Categories and documents are proposals, not legal advice.
CASTADI: explore inventory (grid/list/map), quotations, campaigns/media/previous creatives, analytics plays/success/fail/estimated views/uptime, heatmap/export, live schedule/map, proof, wallet, saved groups, KYC/bank/docs, team, verified contact changes, password/session activity, preferences, referrals, alerts and support. SMS in example is explicitly not general notification delivery; do not assume BMA integration.

## Critical slot migration design (proposed; Phase 06 approval required)
Current PK(screenId,serviceDate) enforces one exclusive hold for the whole day. Cannot simply change UI to share slots. Keep existing legacy paid entitlements exclusive and immutable. Add versioned capacity policies per screen/format/day (timezone/operating window, available seconds, planned maintenance, permitted durations), capacity allocation rows tied to hold and day, immutable quote allocation snapshots. Use integer seconds or another reviewed capacity quantum; duration x requested plays; lock per screen/day in consistent order, atomically check held+confirmed+legacy capacity, reserve/reclaim expiry, idempotency; plan and enforce actual delivery window/playlist. If precise times guaranteed, also enforce nonoverlapping timed allocations. Design scheduling/fairness and make-good/refund separately. Backfill explicit legacy mode rather than reinterpret existing payments; staged additive migrations, test DB only, rollback by flags, no reset. Quotes in INR paise with approved tax version. Test race/expiry/retry/late payment/cancellation/legacy bookings/duration mix/partial downtime. No real booking/payment enable until signoff.

## Phases and execution owner recommendation
0 audit (this doc; read-only source baseline, not exhaustive tree/runtime acceptance).
1 shared portal/design foundation (ChatGPT Work recommended for visual browser verification).
2 public home (Work; attach home ref).
3 auth/profile/KYC (Chat/Work; high security/provider dependencies).
4 dashboard (Work; attach dashboard ref).
5 marketplace/maps/saved inventory (Work for map & visuals).
6 pricing/slots (Work or coding environment with disposable DB; critical).
7 campaign builder (Work; attach create ref; after 5,6).
8 My Campaigns/media/quotes (Work; attach campaigns ref).
9 wallet/credits/referral (Work for transaction testing).
10 analytics/live monitoring/proof (Work for browser/device simulation).
11 Design Studio/merchandise (Work for canvas/product preview visuals).
12 driver (Work for device/browser testing).
13 admin (Work for operational integration testing).
14 security/QA/optimization/release (Work; approved staging/hardware/providers).
Keep phases separate; no phase implemented by this audit. Before a phase starts enumerate actual file paths/route contracts in that scope and recheck branch. Phase 1 can proceed independent of unresolved financial terms; no false enabled UI. Work is a recommendation, not a claim of asynchronous completion or entitlement.

## Proposed changes by phase — implementation acceptance
- P1: reuse advertiser-shell, portal auth, globals/shared UI, mobile navigation and card/table primitives; no role regressions; compare shell screenshots; document tokens and layout.
- P2: map HomePage sections to reference; real CTAs and truthful pilot/coming-soon; reuse videos; performance/reduced motion tests.
- P3: add reviewed identity/business profile fields, verification intent/status and account lifecycle/notification events; keep auth gates, version terms, team invite expiry; test role/tenant and provider fail-closed.
- P4: scoped aggregated metrics, chart time range and empty state; reference layout; don't fetch unbounded collections. Test two businesses and financial status separation.
- P5: geography migration, availability semantics and saved groups; only safe coordinate exposure, maps off fallback; actual availability from capacity engine when P6 ready.
- P6: migration above; pure quote/capacity tests and concurrent integration tests, old records unaffected.
- P7: reference sections and responsive sticky summary, draft saves, server quote and submit validation; approval/checkout remain separate.
- P8: reference table and quote/media operations; real filtering pagination and permissions; no bypass review.
- P9: separate cash/promotional balances; no floating point, append-only transactions, idempotency, expiry, referral abuse safeguards, webhook/reconciliation and refund tests; policy approval.
- P10: aggregate source telemetry, show last seen vs online, proof vs estimates, export and privacy; signed device events remain private.
- P11: product variant/MOQ design and order snapshots, server price quote, upload validation, preview not manufacturing guarantee; fulfill/admin gates.
- P12: preserve reviewed ledger and consent; driver trip/device/payout work depends on actual integration and approvals.
- P13: role-scoped configurable policies and review queues, no unrestricted finance overrides; audit and permission tests.
- P14: lint/type/test/build, API contract regeneration, DB migration/rollback/backup test, Chromium/Firefox/WebKit evidence, accessibility, staging provider evidence and release approvals. Never set readiness flags just to pass.

## Open decisions / production blockers
Owner to confirm: first bike placements, 10am–8pm scope, allowed durations and price units/tax/minimum, screen capacity/delivery guarantee, referral levels and code format, credit eligibility/expiry/cash distinction, driver compensation, product options/MOQ/pricing/fulfillment, KYC provider/consent/terms, real launch inventory. Existing blocker report additionally requires verified Resend, private storage/scanner, Cashfree, maps if enabled, real payout provider, certified screens, GPS privacy, staging access, legal approval, monitoring and production release approvals. Keep external integrations default-off; do not collect real documents or charge money for tests.

## Handoff and workflow
At each phase update docs/BMA_EXPANSION_PROGRESS.md: phase status, exact commit/branch/PR, changed paths, tests actually run/results, screenshots or artifacts, unresolved dependencies, next phase and copyable continuation prompt. Read this audit plus progress and actual source in new chat. Do not reimplement completed work. Owner asked for proactive handoff before context is too large; model cannot reliably detect an exact threshold, so update at each phase and provide prompt for heavy phases. Do not merge if checks fail or are unknown; merge only when authorized. Do not deploy without authorization. No asynchronous promises.
