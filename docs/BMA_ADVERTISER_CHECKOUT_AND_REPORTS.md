# Advertiser checkout and Reports

- **Create Campaign / My Campaigns:** save and submit the draft, then open the approved campaign to select eligible screens, request a current quote and confirm its booking. Approval, availability, idempotency and business membership checks are unchanged. BMA applies only to eligible campaign bookings.
- **Design Studio:** save an estimate and wait for an admin to issue a final INR quote with the service terms. An estimate cannot be paid. An owner or manager can review and explicitly confirm a current final quote with admin-issued operating tokens in Studio. Payment and approved quote terms are stored as immutable records; payment is not proof of production or distribution. A new request is needed if the quote expires.
- **Billing & Payments:** review online payment records, confirmed/reversed internal campaign bookings, Studio history and balances. There are no checkout controls in Billing.
- **Reports:** shows the selected business's actual saved activity, campaign status and payment records. Campaign approval is not delivery evidence; verified audience impressions are not inferred.
- **Locations:** the standalone advertiser directory is removed. Existing bookmarks return to the advertiser dashboard. Public and admin locations, pilot coverage and campaign targeting remain available.
- **BMA IDs:** role suffixes are `ADV` and `DVP`, e.g. `BMA-UTT-LKW-ADV-012345`. Authentication and older referral codes still work.

Apply the additive Studio migration before using checkout. Studio uses the existing internal wallet feature settings and token rate; it does not switch on Cashfree, turn on payment providers, or use promotional BMA. Release verification should use disposable test accounts and data, not real payments.
