
## Distribution estimates in Billing

- Select the product and request the total quantity across up to eight distinct areas in the active pilot city. Published pilot areas are selectable; other user-entered names are requested areas only, not claims of availability.
- The built-in sample catalogue has a 1,000-unit minimum and visibly nonpayable placeholder prices. Save records the server-calculated subtotal, city, requested areas and a design label; private artwork is not transmitted. Billing lists the latest 25 requests for the selected business.
- The campaign checkout is not used for merchandise. Adding a payable order requires verified final prices, tax/distribution and supplier terms, a merchandise payment record with independent reconciliation, and test-provider acceptance. Nothing here collects payment.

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

## Quote-request and portable design workflow

The browser can explicitly download and restore a versioned design file containing the validated PNG, product, scale and placement. The browser never uploads or automatically persists artwork. Design files must be treated like original artwork; security is provided by keeping them on the user's device, not by DRM or file encryption. Restore accepts only the current business ID, the six known concepts, supported settings and a revalidated PNG.

The tenant-scoped Studio API reports an empty catalogue by default and never invents a stock item, print method, minimum quantity or price. Operator-reviewed configuration must explicitly set:
- `STUDIO_MERCHANDISE_ESTIMATES_ENABLED=true`
- `STUDIO_MERCHANDISE_CATALOGUE` to a JSON object with `version` and a nonempty `variants` array. Each variant requires a unique slug `id`, known `productId`, display `label`, integer `minQuantity` and `maxQuantity` in 1–100,000, and integer `unitPaise` in 1–100,000,000. Configuration with unknown fields, duplicate variants, inverted limits, or invalid values is rejected.
- `STUDIO_MERCHANDISE_REQUESTS_ENABLED=true` enables internal requests separately; enable it only after estimates and operators are approved.

The estimate is calculated on the server in integer paise, excludes tax and delivery, and identifies the accepted catalogue version. A tenant-bound fingerprint prevents accepting a stale estimate. Owners and managers can submit an explicit internal review request, protected by CSRF, idempotency, current membership and an active business. Only the estimate snapshot and optional non-sensitive design label are retained; no artwork, payment or supplier data is uploaded. Reviewers with a current Admin MFA session can mark a request reviewed or decline with a reason under `/0000BMA0/admin/approvals/merchandise`. A serializable conditional transition, audit record and SQL trigger preserve the original estimate and prevent repeated decisions.

**No production purchase, payment, supplier communication, artwork upload or fulfillment is implemented or activated by this release.** Closing external commerce requires approved supplier and inventory sources, verified price/tax/freight policy, secure artwork storage and scanning/retention rules, order and production authorization, and a staging end-to-end provider rehearsal. This phase's internal lifecycle is not a production quote or order.

### Verification commands

- Frontend: `node --test tests/bma-design-studio.test.mjs tests/bma-studio-draft.test.mjs`.
- Backend from `backend/`: `node --import tsx --test tests/bma-studio-catalogue.test.ts`.
- Disposable local PostgreSQL only, with migrations applied and standard `NODE_ENV=test` and `DB_TEST_ALLOWED=true` guards: `node --import tsx --test tests/bma-studio.integration.test.ts`.
- Use a synthetic catalogue for browser/staging rehearsal; do not enable real request rates by default. Verify actual tenant roles, disabled/configured states, draft restoration and review queue before live operator configuration.
