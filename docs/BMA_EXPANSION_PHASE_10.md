# Phase 10 — Campaign analytics, screen monitoring and playback evidence

Base: Phase 09 merged to main as `97ddfa2a36c3ef4173ae3a30cb21a21231628d3a`. This candidate neither activates delivery nor changes payment, GPS collection or reward settings.

- Advertiser campaign detail reads an organization-scoped report with a 14-day default and up to 31 service dates in IST. The table counts qualified device playbacks from the existing signed-event aggregate: no human impressions, inferred reach, invented views or live fixtures.
- Current screen monitoring counts authorized scheduled windows and distinguishes recent, older and unrecorded check-ins. A recent heartbeat is not a promise that a screen is online or currently playing this campaign. Advertisers receive counts and a minute-rounded latest timestamp, not device IDs, trip IDs, precise location or raw signed events.
- JSON and CSV use the same bounded aggregation and tenant membership checks, including archived-business rejection. CSV contains only service dates and qualified device counts.
- Uses existing database tables and settings. No new environment variables or migration required.
- Before merge: verify isolated cross-tenant and playback tests plus advertiser browser flow. Where telemetry is absent, UI must show truthful empty states. No synthetic test counts are deployment proof.
