# Phase 12: Driver operations

The authenticated driver dashboard now reads persisted trips, device check-ins and upcoming delivery assignments. The trip view distinguishes tracked sessions from verified playback counts. Check-ins are signed device evidence, not a guarantee of online status. Assigned Ads and Campaigns show upcoming confirmed delivery windows, not proof of play. Device secrets, raw location, consent IDs, and advertiser records are not returned.

`GET /drivers/me/operations` is driver-only, owner-filtered, bounded and not cached. Existing screens, maintenance, approvals and reviewed earnings remain authoritative. Payout history stays read-only and distinguishes recorded payment from ready or in-progress entries. No GPS, pairing, payout or payment mutations are added to the browser relay or enabled by this change. No new environment variables or migration are required for Phase 12 itself.

Production readiness is separate from software verification: real devices, approved consent policies, actual assignments, provider/legal approvals and end-to-end operational evidence remain required before activating those integrations.
