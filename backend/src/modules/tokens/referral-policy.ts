/** Policy changes apply only to new awards. Historic entries are immutable. */
export const BMA_REFERRAL_POLICY_VERSION="2026-12-06-v2";
export const BMA_REFERRAL_RECEIVER_CREDITS=500;
export function referralCredits(ordinal:number):number{
 if(!Number.isSafeInteger(ordinal)||ordinal<1)throw new RangeError("Positive referral ordinal required");
 if(ordinal===1)return 500;
 if(ordinal<=20)return 200;
 if(ordinal<=50)return 100;
 if(ordinal<=100)return 50;
 return 10;
}
