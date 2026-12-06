import {z} from "zod";
import {BMA_PROMOTIONAL_VALUE_PAISE} from "./account-id.js";
import {HttpError} from "../../lib/http-error.js";

export const grantInput = z.strictObject({
 businessId:z.uuid(),
 tokens:z.int().min(1).max(1_000_000),
 reference:z.string().trim().min(6).max(96).regex(/^[a-zA-Z0-9][a-zA-Z0-9._:-]+$/)
  .transform(value=>value.toUpperCase()),
 reason:z.string().trim().min(10).max(240),
});

export function requireTokenMode(configured:string|undefined, cashfree:boolean):void {
 if(configured!=="true"||cashfree) {
  throw new HttpError(503,"TOKENS_DISABLED","Internal tokens are not available");
 }
}

/** No implied rate, no withdrawal rights, and no use of promotional BMA. */
export function bookingTokenRate(configured: string | undefined): bigint {
 if (!configured || !/^[1-9][0-9]{0,8}$/.test(configured) || BigInt(configured)>100000000n)
  throw new HttpError(503,"TOKEN_BOOKING_RATE_UNAVAILABLE","Token booking price is not configured");
 return BigInt(configured);
}

export function quoteBookingTokens(totalPaise:bigint,paisePerToken:bigint):bigint {
 if(totalPaise<1n||totalPaise>100000000000n||paisePerToken<1n||paisePerToken>100000000n)
  throw new HttpError(422,"TOKEN_QUOTE_UNAVAILABLE","Quote cannot be priced in tokens");
 return 1n+(totalPaise-1n)/paisePerToken;
}

/** Credits are whole INR units; operating token rounding applies only to the remainder. */
export function quoteBmaBooking(totalPaise:bigint,rate:bigint,availableCredits:bigint){
 const fullTokenPrice=quoteBookingTokens(totalPaise,rate);
 const unit=BigInt(BMA_PROMOTIONAL_VALUE_PAISE);
 const maxBma=totalPaise/unit;
 const bmaCredits=availableCredits<maxBma?availableCredits:maxBma;
 if(bmaCredits<=0n)return {tokens:fullTokenPrice,bmaCredits:0n};
 const remainder=totalPaise-bmaCredits*unit;
 return {tokens:remainder===0n?0n:quoteBookingTokens(remainder,rate),bmaCredits};
}
