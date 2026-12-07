# BMA account IDs, referrals and campaign credits

## Account setup
- The shareable ID is `BMA-SSS-CCC-USER_TYPE-123456`. The database issues each six-digit number at most once, independent of region or role; this public identifier is not an authentication secret. The state or territory uses a fixed three-letter prefix. The city uses its first, middle (right-middle for even lengths), and last letters after spaces, punctuation, and digits are removed. Example: `BMA-UTT-LKW-ADV-012345`. Role codes are `ADV` for advertisers and `DRI` for driving partners. Previously issued IDs remain valid for referrals, including codes using `ADVERTISER`, `DVP`, or `DRIVER`. Street addresses are never included.
- The advertiser profile dropdown covers all 28 states and 8 union territories. Advertisers get an ID when they submit onboarding. For drivers, home state/city are separate from the monitored launch city; the pilot geography is unchanged. Existing verified users can claim a current ID in their profile, and historical codes remain accepted aliases. There is no guessed-location backfill.
- Advertiser email verification only activates the account; it does not add BMA. New signup and referral awards post once when the server approves completed onboarding (owned business profile, required uploads, and legal acceptance). Positive admin grants use the same completion gate. Already posted ledger entries are not changed.
- The final advertiser onboarding page accepts one optional account ID. Referrals count on the configured advertiser approval event, not merely on email signup. Only existing approved advertisers can refer, and a verified referred advertiser is credited at most once; self-referrals are forbidden. No historic ledger records are rewritten.

| Qualified referrals from one giver | Giver (BMA per referral) | Receiver (BMA per referral) |
|---|---:|---:|
| 1 | 500 | 500 |
| 2–20 | 200 | 500 |
| 21–50 | 100 | 500 |
| 51–100 | 50 | 500 |
| 101+ | 10 | 500 |

## Billing and activation
- The header and Billing show the available campaign-credit balance after expiry and redemption. Admin-issued operating funds are separate. Advertisers must opt in at eligible internal campaign checkout: 1 BMA applies ₹1, with the remainder covered at the separately configured operating-token rate. Unused BMA stays in the wallet. No real provider charges, cashouts, transfers, or Design Studio payment changes.
- Spend allocations preserve each credit’s expiry. Funds and BMA settle atomically, with capacity, membership, price, and balance rechecked in the booking transaction. Eligible operator cancellation restores only unexpired credit availability. Delivery uses the existing verified settlement gate.
- Apply the additive schema migrations on the production API before deploying the frontend. Enable `BMA_REFERRAL_QUALIFICATION` for the production review basis (`DOCUMENT_RECEIPT` or `MANUAL_ATTESTATION`). Preserve any configured `BMA_PROMOTIONAL_EXPIRY`; a new program requires an explicit day count or `none`. The old signup bonus flag is not needed to make referral awards.
- Set `BMA_CAMPAIGN_REDEMPTION_ENABLED=true` only alongside the existing verified internal booking configuration (`ADVERTISER_TOKENS_ENABLED`, `ADVERTISER_TOKEN_BOOKING_ENABLED`, explicit `ADVERTISER_TOKEN_BOOKING_PAISE_PER_UNIT`, and production booking holds). Cashfree mode remains unchanged. Do not manufacture a pilot location, quote, booking or promotional credit to test production.
- Profile photographs are advertiser-only. Upload, replace or remove them under Profile & Settings. Only a small, decoded, normalized JPEG is stored; original metadata is stripped and the photo is returned only to its owner.

Screen Portal drivers can sign in with their public Driver ID (for example, `BMA-UTT-PRJ-DRI-012345`) and existing password. Previously issued driver IDs with `DVP` or `DRIVER` remain valid sign-in aliases. The Driver ID is public and never replaces the password.
