# Private Prayagraj phone pilot

This stationary pilot is separate from the public Bike Bag inventory. It neither changes the active public city nor trusts or counts a mock or road-vehicle screen. The phone reports playback; this is not hardware attestation or proof of human impressions.

## Release and environment

1. Apply the versioned migrations using the normal backend release process. Do not enable the pilot on an older backend.
2. In the first rollout set only `PHONE_PILOT_MODE=sandbox` on the backend. Leave `PHONE_PILOT_REAL_BMA_APPROVED` unset. Sandbox orders show the flow but never debit credits, even if the advertiser already has a real BMA wallet. When unset, pilot endpoints are unavailable and panels stay hidden.
3. Keep the scope to one stationary phone and one consented location. Do not use a home address in logs or chat. Admin sets the geofence center and radius privately. The last location state is saved; raw phone GPS coordinates are not retained. Public booking never sees this setup.
4. Before enabling any wallet movement, complete pairing, indoor playback, loss-of-focus, stale-fix, stop, cancellation and expired-lease tests on the actual phone. Use the separate live settings only after approval: `PHONE_PILOT_MODE=live` plus `PHONE_PILOT_REAL_BMA_APPROVED=true`. Verify an enrolled Admin authenticator is usable, private creative storage and processing work, and the advertiser owner explicitly consents to the quoted amount. The built-in sandbox clip cannot be purchased in live mode. New pairing clears test completion, so re-run the clip after pairing or moving the pin.

## Run on Android and a laptop

1. **Laptop → Admin → Screens and devices → Private Prayagraj phone pilot.** Enter the signed-in, verified driving partner account email, approved advertiser owner's business slug, a label, a private pin, radius (30–300 metres), and a small price (1–100 BMA). This does not create public inventory or publish a location.
2. Generate a short-lived pairing code in Admin. On Android Chrome, open the separate **Screen Portal** at `/screen` (also linked from **Driver Portal → Delivery/Screens**). Sign in with the assigned Driver account if asked, then enter the pairing code in the Screen Portal. Keep that page open on Wi-Fi and allow precise foreground location. The player token stays in memory, so reloading requires a new code. The pairing code expires after five minutes and is one-use.
3. When Admin shows the phone inside the configured area, choose **Play test clip**. Confirm it plays on the phone, completes, and Admin shows the last sandbox test. Confirm Admin Stop blanks the player. If GPS is inaccurate, try a clearer indoor fix or a window; do not dilute the test by spoofing coordinates.
4. **Advertiser → Create Campaign → Private phone checkout.** In sandbox, choose the built-in test clip. A real creative must be an approved and processed Bike Bag MP4 shorter than 10 seconds in private storage; an unprocessed upload does not qualify. In either mode checkout creates one private order for one play, not a public slot booking.
5. **Admin → Screens and devices → Private Prayagraj phone pilot.** Review and approve the exact order. Processing becomes Scheduled; the phone receives a short lease only when its current foreground fix is inside; a qualified completion changes it to Delivered. Check the receipt under **Billing & Payments** and the completed play under **Reports**. Live mode holds credits at checkout and settles the same hold once on a qualified completion; offline/expired/cancelled orders do not settle.
6. Bring up the same test with Wi-Fi off, permission denied, a stale or outside fix, page hidden, and explicit Stop. The phone blanks if it can no longer authorize playback. An offline client cannot receive instant remote stop; the short lease bounds its ability to play. Only the current assigned Driver may report a playback and only the assigned Advertiser owns its private order. Browser claims are not suitable as paid delivery evidence at public scale; build stronger fleet controls before broader launch.

To withdraw screen access, use **Admin → Screens and devices → Private Prayagraj phone pilot → Unlink phone**. Unlink invalidates the code and phone session, releases unsettled orders, and leaves configuration and history in place. **Remove screen setup** additionally archives the configuration so Admin can start a new setup. Delivered orders and settled receipts remain in history.

Never enable recurring public sales, switch the Lucknow pilot, or change mock inventory to complete this runbook.
