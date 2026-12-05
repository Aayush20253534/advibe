# BMA expansion — progress and handoff

Read [Phase 00 audit](BMA_EXPANSION_PHASE_00.md) first. This is the new product expansion roadmap, distinct from historical engineering readiness work.

## Current checkpoint
- Phase 00: source-based discovery and documentation completed; full checkout/tree and visual/runtime validation not performed. Audit baseline main a93bf33e449b99ff725b033005a9f3f3bf7f3704.
- Branch bma/phase-00-requirements-audit. Audit commit 45bc484fba53ba5d3aad483895d3d304bc0d86f6.
- Changed documentation only. No application code, database, production configuration or deployment changed; no new runtime tests executed. Verify PR/CI state in GitHub before merge.
- Phase 01 next; phases 01–14 not started. Phase 01 should not activate commercial rules or rewrite existing auth/portal logic.
- Open decisions and external blockers are in Phase 00 audit; do not treat proposed figures as approved.

## Next phase: shared design system and portal foundation
Prefer ChatGPT Work or a coding environment able to run the app and inspect real browser screenshots. Reattach blue reference homepage, dashboard, My Campaigns and Create Campaign images; PDF and notebook when business logic is needed.
1. Check latest main, audit branch/PR and CI; integrate audit docs without overwriting unrelated work; branch from current approved baseline.
2. Enumerate actual UI files and existing components; inspect src/app/globals.css, src/features/advertiser-live/advertiser-shell, portal.tsx and shared UI, and current browser tests. Capture existing 1440/768/390 screenshots (test-only synthetic API data if needed).
3. Implement reusable shared layout primitives for reference-matching advertiser portal: sidebar, top bar, search affordance, actions, grids, table/card styles, responsive right rail, accessibility and state handling. Keep BMA branding/cobalt/Manrope/premium feel. Don't redesign public hero or entire individual pages yet. Do not ship inactive decorative controls presented as working.
4. Preserve existing authenticated role gating, tenant selection, logout, accessibility, API contracts, driver/admin visual identity. New navigation only when routes are real; no fake data.
5. Run npm run check, relevant backend checks if touched, browser visual comparisons and existing role-shell tests; preserve screenshots and actual test results, fix regressions; update this file with branch/commit/PR, artifacts, decisions and next prompt. Merge only if authorized and checks pass.

## Copyable continuation prompt
Continue my Blink My Ad project in https://github.com/Aayush20253534/advibe. Read docs/BMA_EXPANSION_PHASE_00.md and docs/BMA_EXPANSION_PROGRESS.md from main or the audit branch bma/phase-00-requirements-audit if not merged. Verify actual branch and PR status. Start Phase 01 only, following the acceptance criteria. The four blue AdVibe references must be almost ditto in layout/composition for their respective pages, using existing premium BlinkMyAd branding and styling; PDF and notebook outrank orange/black CASTADI for business logic; CASTADI is functionality-only. Preserve existing code, auth, data and approved provider gates. No invented live metrics. Reuse existing assets and capture desktop/tablet/mobile visual comparisons. Do not reset DB, enable unapproved production features, or merge with failed/unverified checks. Update progress and provide next-phase handoff prompt at completion; recommend Work for complex visual or transactional phases. Do not repeat completed phases. I will attach original references.

## Ongoing checkpoint template
Phase / status:
Baseline / branch / commit / PR:
Changed paths:
Tests actually executed / evidence:
Visual screenshots / reference deviations:
Open decisions / blockers:
Next phase:
Copyable continuation prompt:
