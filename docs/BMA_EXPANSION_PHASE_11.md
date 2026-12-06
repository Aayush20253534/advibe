# Phase 11 · Private Design Studio preview

Base: Phase 10 and the Lucknow pilot refresh, immediately before the homepage polish. This is the protected concept-preview slice, not a commercial merchandise release.

- Approved advertisers with an active business can open Design Studio from the advertiser portal.
- Server-side access to the HTML page requires an unexpired approved advertiser session and at least one non-archived business. Each protected WebP request rechecks the same backend session plus membership of the exact business in the URL. Requests fail closed if the backend cannot confirm entitlement. Files are fixed product/view allowlist entries, not client-provided paths, and are served with private no-store and noindex protections.
- Curated synthetic mockups for cups, bottles, napkins, sugar sachets, shirts and cartons stay outside `public`. The Next server traces only the needed blank and example WebPs. No public route publishes the source assets.
- The browser validates and composites local PNG artwork within the approved concept mask. It is held in browser memory only, not transmitted or retained. Preview PNG export is local; each download is labeled a concept, not a production-ready artwork proof.
- No new environment variables, dependencies, database changes or deployment settings. Uses the existing `ADVIBE_BACKEND_ORIGIN` and normal advertiser verification.
- Still required for full commerce: confirm real variants, minimum quantities, price inputs and supplier/fulfillment rules; define artwork upload scanning, secure persistence and deletion; audit immutable product/price/design-order snapshots and transaction boundaries; define explicit admin approval and staging evidence. Orders, provider uploads, payments and delivery commitments are intentionally absent.

## Verification

Local production build, lint, type-check and two focused Node tests pass. The build trace contains exactly the 12 allowlisted blank/example WebP files for the private handler. A local production-server Chromium probe uses synthetic HTTPS backend responses to verify unauthenticated, unapproved, revoked, archived, wrong-role, wrong-tenant and cross-site denial; confirms direct asset URLs are absent; then exercises authorized rendering, example switching, and local PNG export without network writes. No live account, supplier, provider or production deployment was used.
