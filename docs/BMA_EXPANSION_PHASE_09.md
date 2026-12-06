# Phase 09 — internal tokens, BMA credits and referrals

**Partial candidate only. Do not merge as complete or activate live providers.**
Baseline: PR #28 merged at `3ebf5ffdd0fa9cf7913f5d2ebdd8d5e6867fc39a`. This branch makes no production configuration changes and sends no real payment, rewards or external communications.

## Owner's December 6 decisions
- Keep the online payment gateway disabled initially. Staff grant operating tokens via Admin; operating tokens are a separate unit from promotional BMA credit, never a cash balance.
- First verified signup receives 500 promotional BMA credits. 1 BMA has a nominal value of 100 INR paise; this is not cash or a withdrawal right.
- Public account ID doubles as the referral code: BMA-state-city-random alphanumeric suffix (examples UP and BH). Keep internal UUID and authorization unchanged. The header identifies a self-declared place, not evidence of residence. Do not infer legacy users' places.
- Handwritten brief p. 2 shows first 10 referrals at 100 BMA, a middle line seemingly 20–100 at 50 BMA, and another 10 BMA amount without an explicit range. Referral awards remain unimplemented until the missing tier boundaries and qualifying event are confirmed; don't treat unverified registrations as eligible.

## Candidate implementation
- Additive business-scoped append-only grant records with bounded integer units, unique business/reference, admin MFA, CSRF, existing request idempotency and audit, and owner/manager-only balance read. Admin UI requires target review and confirmation. Gateway-on and unset token mode fail closed. No spend, reversal or booking integration yet.
- Opt-in signup credits grant atomically on the first OTP activation; no grant for a pending/duplicate OTP. With verified input, random 64-bit suffix and unique constraint create the public account code; authenticated session presents its own code and starting credits. New BMA fields are optional with rewards disabled to preserve compatibility. Signup records a referral string only; it does not create a reward or automatically attribute a referrer.
- Flags require review before applying to a shared environment: ADVERTISER_TOKENS_ENABLED and BMA_SIGNUP_CREDITS_ENABLED are off unless explicitly set to true. Cashfree is unchanged. Database and web checkout are not modified to settle with tokens yet.

## Finish before merge
- Confirm exact referral tiers, qualification, any expiry and reversal rules, operating token booking price/conversion, and whether promotional credits can offset booking tokens. Make referral attribution unique on the qualifying event, reject self-referrals, and handle abuse and concurrent retries.
- Complete a reviewed legacy account/geography rollout and provider-off staging check. Design token reservations, debit, release and reversal atomically alongside existing inventory and immutable quotes. Do not fake a provider-paid order. Add isolated DB integrations, browser screenshots and green hosted checks; then obtain any required policy/activation approvals.
- After verified merge, continue Phase 10 analytics, 11 Design Studio, 12 driver, 13 admin and 14 QA/release from latest main, preserving launch gates. Report after each merge as requested.
