# Driver onboarding rollout

## What the gated flow does

With `DRIVER_ONBOARDING_GATE_ENABLED=true`, driver's applications, vehicle setup,
private verification and sign-out remain accessible. Other driver pages and
their authenticated API routes require a submitted, completed, actually approved
application and a real accepted driver agreement. Internal test submissions do
not count. Existing authenticated tracking can still be stopped or revoked.

New approvals require independently scanned and manually reviewed driving
licence, vehicle registration, insurance and PAN. The licence is the identity
proof in this flow; there is no Aadhaar field, file collection, or verification
claim. A future voluntary Aadhaar option needs its own consent, configuration
and lawful identity-provider integration. Never ask drivers to email/upload
unmasked Aadhaar or type an account number into this app.

## Before turning it on

1. Publish the actual partner agreement and privacy notice, including the
   prepared purpose and retention for PAN and other driver evidence, with
   the versions and digests required by `publishedDriverAgreement`.
2. Confirm private, versioned KYC storage, provider credentials, retention,
   independent scanner webhook, and Admin MFA. Verify an authorized test
   file from upload through clean scan, admin document review and approval.
   The enabled gate requires private versioned S3 configuration; it is not
   a switch for unsigned storage or skipping scans.
3. Check existing paired drivers. Rejecting incomplete access can interrupt
   an active pilot player or upcoming playback. Complete its real application
   and Admin approval before switching, or schedule an explicit interruption.
4. Bank details must be collected by a configured verified payout provider.
   The existing API accepts provider-verified tokens, not account numbers.
   In the current production adapter, live beneficiary enrollment is not
   implemented. The verification page shows actual status; the release
   does not enable payouts, mark banks as verified or activate an Aadhaar
   flow. Integration and end-to-end proof are separate launch steps.

The flag is off by default so these prerequisites can be met without
interrupting the live pilot or asking for real KYC in the test flow.
