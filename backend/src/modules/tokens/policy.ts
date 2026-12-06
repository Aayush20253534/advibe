import {z} from "zod";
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
