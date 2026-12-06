/** Version changes apply only to new awards. Historic entries are immutable. */
export const BMA_REFERRAL_POLICY_VERSION="2026-12-06-v1";
export function referralCredits(ordinal:number):number{
 if(!Number.isSafeInteger(ordinal)||ordinal<1)throw new RangeError("Positive referral ordinal required");
 if(ordinal<=10)return 100;
 if(ordinal<=100)return 50;
 return 10;
}
