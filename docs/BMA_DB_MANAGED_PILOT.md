# Admin-managed pilot coverage

1. Deploy the backend and apply its additive database migration before deploying the matching frontend. No new environment variable is required.
2. As an MFA-verified admin, publish the real pilot city under Admin → Locations and select it in Active Pilot. Lucknow is the planned launch city, not a code default.
3. Add and publish only verified zones and inventory for that city. Verify public coverage and booking before inviting advertisers.

Without a published active pilot the public experience shows no active coverage and new production inventory and booking paths fail closed. Switching the pilot does not relabel or delete historical cities or bookings. This change does not activate Cashfree, change operating-token rates or release any payout.

## Additional cities for driver applications

Driver Onboarding lists the published active pilot plus published cities with `driverOnboardingEnabled`. Prayagraj is enabled for applications without changing Lucknow’s pilot status or opening public screen inventory. A city’s saved areas are unchanged.
