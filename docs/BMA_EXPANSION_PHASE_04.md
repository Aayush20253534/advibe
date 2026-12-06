# Phase 04 — Advertiser dashboard

Base main: 9005281. Branch bma/phase-04-dashboard. Implementation candidate only; not deployed or visually accepted. 
- Full 768×256 concept panels preserve the original framing, with no further horizontal crop. Homepage cards use a 3:1 photo region and contain; no invented scenery.
- Read-only GET /reports/dashboard requires approved advertiser session and active business membership. Repeatable-read snapshot rechecks membership, returns all-record campaign status counts and supported approved/ready creatives, a 90-day IST campaign creation series, supported format distribution by campaign count, six newest campaigns with associated creative metadata, four newest creative records and published Prayagraj location/zone counts. Campaign approval is not delivery. Location counts are not inventory, no fabricated spend/reach/CTR. No private storage URLs.
- Frontend should preserve reference hierarchy and clear stale responses on switching.
- CI and visual evidence pending. No production migration, settings or integration changes.
