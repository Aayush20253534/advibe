import {randomBytes} from "node:crypto";
import {z} from "zod";

export const accountStateSchema=z.enum(["AN","AP","AR","AS","BH","CH","CG","DH","DL","GA","GJ","HR","HP","JK","JH","KA","KL","LA","LD","MP","MH","MN","ML","MZ","NL","OD","PY","PB","RJ","SK","TN","TS","TR","UP","UK","WB"]);
/** Only a display slug. A published account ID is never proof of residence. */
export const accountCitySchema=z.string().trim().min(2).max(42)
 .regex(/^[A-Za-z][A-Za-z .'-]*[A-Za-z]$/)
 .transform(city=>city.toUpperCase().replace(/[^A-Z]+/g,"_"));
export const referralCodeSchema=z.string().trim().max(65)
 .transform(code=>code.toUpperCase())
 .pipe(z.string().regex(/^BMA-[A-Z]{2}-[A-Z][A-Z_]{0,40}[A-Z]-[0-9A-F]{16}$/));
export const SIGNUP_BMA_CREDITS=500;
export const BMA_PROMOTIONAL_VALUE_PAISE=100;

/** A stable public identifier, never an authentication key or database primary key. */
export function createBmaAccountId(state:string,city:string):string{
 const normalized=city.replaceAll("_"," ");
 const place=accountCitySchema.parse(normalized);
 return `BMA-${accountStateSchema.parse(state)}-${place}-${randomBytes(8).toString("hex").toUpperCase()}`;
}
