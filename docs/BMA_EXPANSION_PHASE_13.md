# Phase 13: Admin operations

This slice adds a bounded admin review workspace; it does not activate any provider, publish policy or execute a financial action.

## Review workload and queue filters

- The Approvals screen reads `GET /admin/review-queue-summary` using the shared admin session and role policy. It returns only counts and a timestamp, is private/no-store and rejects unexpected query parameters. Four bounded queries use a read snapshot and select only internal primary keys; no keys, personal details or financial fields appear in the response. More than 100 actionable records is displayed as `100+`, not an exact count.
- Campaign review remains submitted-first. Creative moderation, driver applications and advertiser KYC now default to their actionable queue; operators can opt out to see historical records. Creative pagination is retained. Driver and KYC waiting filters apply on the server before paging. A driver cursor from outside the requested queue is rejected.
- Existing per-entity permissions, independent verification, explicit reason, confirmation where already required, CSRF, idempotency, revision checks and audit writes remain in place. The workload overview cannot submit or bulk-approve anything. No new Provider, wallet, payment or payout capability is exposed.
- Settings includes a navigation-only policy console leading to the guarded geography/pilot city, formats, pricing/tax and audit/review screens already shipped. Moves to live integrations, refunds, payouts, or financial overrides still require the established routes, explicit configuration and approvals.
- Prior audit filters still use the same applied selection for the table and CSV; review keyboard shortcuts remain confined to the focused table.

## Verification

The admin database test asserts anonymous/MFA/non-admin rejection, server-side filtering, cursor isolation, no-store, bounded response and no record identifiers. The browser suite checks capped display, navigation, no review submission from shortcuts and no write from policy navigation. The API inventory includes the additional read endpoint. These checks use test data and do not establish that production providers or policies are ready.

Any later merchandise operations are separately scoped to Phase 11; final full-platform release sign-off remains Phase 14.
