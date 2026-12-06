# Campaign slot planning

Bike Bag campaigns use a fixed 09:00–21:00 IST operating window. Planning assumes 36,000 ad-eligible seconds per configured screen per day (two hours of the window are not in the planning pool): 3,600 ten-second plays, 2,400 fifteen-second plays, or 1,200 thirty-second plays per screen. These are theoretical planning ceilings, not remaining inventory or promised delivery.

Add Indian state/UT metadata under **Admin → Locations and zones**. The geography picker groups published cities and areas and counts paired Bike Bag screens with active device credentials, verified vehicles, and approved driver applications. A screen is counted once through its admin-managed screen location. Production planning stays in the active pilot city; publishing a city or setting a price does not add or pair screens.

Under **Admin → Pricing → Campaign slot rates**, set separate whole-rupee per-play rates for the 10-, 15-, and 30-second options. Longer slots cannot cost more per play. Saving a rate is MFA-protected and audited. No default price is assumed. Daily budget starts at ₹250; weekly budget starts at ₹1,750 and is apportioned over seven days. Per-day whole plays are bounded by estimated area capacity, and unused budget is reported rather than charged. A published area's old estimates are not payment authorization.

Browser MP4 verification gives immediate feedback before upload; privately processed duration is rechecked on create, edit and submission. Photos must be processed and display for the selected duration. Existing slotless campaigns remain on their original rules.

**Checkout is not enabled for shared slots.** The estimate shows whole BMA credits and possible shortfall; rupee funds are disabled. The legacy exclusive-day quote and booking routes reject slotted drafts. Live BMA checkout needs a price/tax snapshot, permanent confirmed shared-slot allocations with concurrency protection, scheduler and delivery integration, and an append-only slot debit/reversal consumed by every BMA balance path. No slot estimate, draft, or review changes wallets or inventory.

The area and day availability card refreshes while the page is active. It uses `36,000 × screens` seconds, subtracts existing exclusive screen reservations and unexpired BMA holds for the date, then divides the remaining seconds by your selected duration. Planned screens are used only as a labeled fallback. This number is an estimate of area capacity, not a device or time assignment.

## Checkout before creative checks finish

A completed private upload from the same business can be selected in Create Campaign before it becomes an approved creative. No raw media is exposed by checkout. The advertiser must explicitly confirm a hold against their promotional BMA balance; uploading, saving a draft, or opening checkout doesn't change the balance.

A successful hold appears as **Processing** in My Campaigns and in the slot order review queue. Admins approve or reject the plan separately from the file. Plan approval keeps the refundable hold in place and does not create a device booking, delivery window, or playlist. The campaign isn't shown as running without verified playback. Admin rejection, owner cancellation, or expiry releases eligible promotional credits. The original version of the upload is bound to the hold. Attaching its processed creative later doesn't allow changing the schedule or replacing the upload while the hold is active.
