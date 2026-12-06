# Phase 09 — internal tokens, BMA credits and referrals

> The current BMA account-ID and referral policy supersedes the earlier rules below. See [BMA referrals and campaign credits](BMA_REFERRALS_AND_CAMPAIGN_CREDITS.md).

**Release candidate. Merge only after CI and preview verification. Feature activation is separate and disabled by default.**
Baseline: PR #28 merged at `3ebf5ffdd0fa9cf7913f5d2ebdd8d5e6867fc39a`. This branch makes no production configuration changes and sends no real payment, rewards or external communications.

## Owner's December 6 decisions
- Keep the online payment gateway disabled initially. Staff grant operating tokens via Admin; operating tokens are a separate unit from promotional BMA credit, never a cash balance.
- First verified signup receives 500 promotional BMA credits. 1 BMA has a nominal value of 100 INR paise; this is not cash or a withdrawal right.
- Public account ID doubles as the referral code: BMA-state-city-random alphanumeric suffix (examples UP and BH). Keep internal UUID and authorization unchanged. The header identifies a self-declared place, not evidence of residence. Do not infer legacy users' places.
- Owner confirmed the tier boundaries on the follow-up call: approved referrals #1–10 earn 100 BMA each, #11–100 earn 50 each, and #101 onward earn 10 each. The written note’s gap is superseded. Awards are append-only, once per referred account, and carry the tier version and qualification basis.

## Candidate implementation
- Additive business-scoped append-only grant records with bounded integer units, unique business/reference, admin MFA, CSRF, existing request idempotency and audit, and owner/manager-only balance read. Admin UI requires target review and confirmation. Gateway-on and unset token mode fail closed. Token-funded booking below is gated independently.
- Opt-in signup credits grant atomically on the first OTP activation; no grant for a pending/duplicate OTP. With verified input, random 64-bit suffix and unique constraint create the public account code; authenticated session presents its own code and starting credits. New BMA fields are optional with rewards disabled to preserve compatibility. Signup records the optional referral code. Referral awards are disabled unless BMA_REFERRAL_QUALIFICATION explicitly selects a reviewed onboarding-approval basis. The initial recommendation is to count approved advertiser onboarding, never raw signups.
- Flags require review before applying to a shared environment: ADVERTISER_TOKENS_ENABLED and BMA_SIGNUP_CREDITS_ENABLED are off unless explicitly set to true. Cashfree is unchanged. See the token-funded booking implementation below; none of its flags is enabled.

## Scope and activation gates
- Signup rewards apply only on first verified signup. There is no retroactive award or guessed location for pre-existing accounts. Signup ID allocation uses the supplied state/city; ownership and authentication remain tied to the private user record.
- Referral eligibility requires the explicitly chosen and verified onboarding approval basis and a distinct active, pre-existing eligible referrer. Serialized counters and database uniqueness prevent rank duplication and multiple rewards for one new account.
- Promotion expiry must be explicitly configured before any new award, as a reviewed integer day count or `none`. The expiry is recorded at grant time; later config changes do not rewrite past awards. Expired entries are not included in displayed balances.
- Promotional BMA is not operating tokens: no mixed checkout, conversion, cash withdrawal or referral repayment. The operational checkout requires its own explicitly approved quote rate. Confirm support and cancellation rules before enabling reversals.
- Required at code merge: no production environment changes. For a later approved rollout, use the backend-only variables below, preserve `CASHFREE_ENABLED=false` and keep real activation separate from a green synthetic integration run.
- After verified merge, continue Phase 10 analytics, 11 Design Studio, 12 driver, 13 admin and 14 QA/release from latest main, preserving launch gates. Report after each merge as requested.

## Token booking backend candidate
- Adds a separate, append-only operating-token debit for exclusive holds, not a Cashfree payment. Quote, approved campaign, screen readiness, allocation, available balance and hold confirmation are checked in the same serializable transaction. The API requires the token amount previewed by the advertiser and returns the existing receipt on retry.
- This candidate remains disabled by default. Real deployment requires a separate `ADVERTISER_TOKEN_BOOKING_ENABLED=true` flag and explicit `ADVERTISER_TOKEN_BOOKING_PAISE_PER_UNIT` policy, with Cashfree off and existing live booking approval intact. No rate is assumed; the synthetic CI rate is not a production price.
- The quote screen can review token price and available balance, reserve capacity and ask for explicit confirmation. It can recover a pending token booking from the quote. Admin delivery activation accepts either a verified provider payment or an immutable token redemption, never both. The independently gated admin reversal restores exactly the original operating tokens and releases reserved capacity once, only before any delivery activation. It never refunds cash or adjusts signup/referral BMA. The release gate verifies end-to-end PostgreSQL and browser flows. The deployed code does not turn the feature on.

The admin reversal flag is `ADVERTISER_TOKEN_REVERSALS_ENABLED` (backend, false by default). No production variables are required merely to deploy these disabled code paths.


| Backend variable | When to set |
|---|---|
| `ADVERTISER_TOKENS_ENABLED` | Set true only to enable the approved internal token-wallet pilot. |
| `ADVERTISER_TOKEN_BOOKING_ENABLED`, `ADVERTISER_TOKEN_BOOKING_PAISE_PER_UNIT` | Only when token checkout and the specific integer quote rate are approved. Existing live booking gates still apply. |
| `ADVERTISER_TOKEN_REVERSALS_ENABLED` | Optional; only after approval of the operator reversal process. |
| `BMA_SIGNUP_CREDITS_ENABLED` | Only when first verified signup awards are approved for the environment. |
| `BMA_REFERRAL_QUALIFICATION` | Only for referrals, after choosing `DOCUMENT_RECEIPT` or `MANUAL_ATTESTATION`. |
| `BMA_PROMOTIONAL_EXPIRY` | Required for new signup or referral awards; use the approved day count (1–3650) or explicit `none`. Unset means no new awards. |
