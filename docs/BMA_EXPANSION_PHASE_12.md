# Phase 12: Driver operations and privacy controls

The authenticated driver dashboard reads persisted trips, signed device check-ins and confirmed delivery windows. Check-ins are not a guarantee a screen is online; windows are not proof of play. Trips show corroborated playback counts, not human views. Payout history remains read-only. Amounts marked paid reflect existing reconciled records; this change does not release funds.

On the Trips page, eligible driver-owned vehicles show purpose-specific consent and trip controls. Reviewing the page does not start a trip, request phone location, or collect GPS. The driver must explicitly accept the versioned purpose for the vehicle and separately request a start. Existing backend policy and paired-screen, credential, ownership and approval checks remain authoritative; only a signed paired device can supply samples during the eligible trip. Consent expires after 24 hours. Stop and withdrawal use the existing driver-only, owner-scoped, CSRF-protected endpoints. Withdrawal stops open trips and purges fine-grained samples under withdrawn grants; anonymous aggregates remain. A policy version change stops ingestion against old consent. The snapshot is owner-filtered and bounded, with no coordinates, secrets or consent grant IDs.

## Deployment boundary

- New browser consent and starts are default-off. To exercise them in an isolated, explicitly approved staging environment, set the server-side frontend variable `ADVIBE_DRIVER_GPS_CONTROLS=true` and use only a staging backend with its existing approved GPS policy configured. In production mode the backend independently requires the purpose version, enabled collection, approval and reviewed retention settings. Do not set any of those in production for this code change.
- Browser stop and withdrawal remain available for existing records even when new tracking is off. The relay accepts only the exact POST shapes with UUID IDs. It still disallows device provisioning, pairing, direct device telemetry, and provider endpoints.
- No database migration, payout initiation, production flag change, hardware pairing, provider credential creation, new data collection during browsing, or real payment is part of this change.

## Verification

Use disposable PostgreSQL and synthetic roles, trip/device events and GPS evidence (never real coordinates from a driver). Backend coverage verifies ownership, lack of implicit starts, stop/withdraw operations, raw-sample purge, policy rotation and response redaction. Browser tests verify that a visit makes no mutation and that explicit stop and withdrawal stay available when starts are disabled. Relay tests cover strict method/path allowlisting and the off-by-default starts.

Real device certification and approved pairing procedures, reviewed consent and retention text, rollout and zone eligibility, real provider readiness and reconciled payout proof are separate operational gates. Do not describe this code as production activation of tracking or payouts.
