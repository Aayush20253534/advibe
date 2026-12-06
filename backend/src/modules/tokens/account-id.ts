import type { Prisma } from "@prisma/client";
import {z} from "zod";
import {HttpError} from "../../lib/http-error.js";

export const accountStateSchema=z.enum(["AN","AP","AR","AS","BH","CH","CG","DH","DL","GA","GJ","HR","HP","JK","JH","KA","KL","LA","LD","MP","MH","MN","ML","MZ","NL","OD","PY","PB","RJ","SK","TN","TS","TR","UP","UK","WB"]);
/** Public slug only: not authentication or evidence of residence. */
export const accountCityNameSchema=z.string().trim().min(2).max(40)
 .regex(/^[A-Za-z0-9][A-Za-z0-9 .'-]*[A-Za-z0-9]$/)
 .refine(city=>/[A-Za-z]/.test(city),"Enter your city in Latin letters");
export const accountPlaceSchema=z.strictObject({state:accountStateSchema,city:accountCityNameSchema});
const currentCode=/^BMA-[A-Z]{2}-[A-Z0-9_]{2,40}-(?:ADVERTISER|DRIVER)-[0-9]{6}$/;
const legacyCode=/^BMA-[A-Z]{2}-[A-Z][A-Z_]{0,40}[A-Z]-[0-9A-F]{16}$/;
export const referralCodeSchema=z.string().trim().max(65).toUpperCase()
 .refine(code=>currentCode.test(code)||legacyCode.test(code),"Enter a valid BlinkMyAd account ID");
export const SIGNUP_BMA_CREDITS=500;
export const BMA_PROMOTIONAL_VALUE_PAISE=100;

export function createBmaAccountId(state:string,city:string,role:"ADVERTISER"|"DRIVER",uniqueNumber:number):string{
 if(!Number.isSafeInteger(uniqueNumber)||uniqueNumber<0||uniqueNumber>999999)throw new RangeError("Invalid account number");
 const place=accountCityNameSchema.parse(city).toUpperCase().replace(/[^A-Z0-9]+/g,"_");
 return `BMA-${accountStateSchema.parse(state)}-${place}-${role}-${String(uniqueNumber).padStart(6,"0")}`;
}

export async function ensureBmaAccountId(
 tx:Prisma.TransactionClient,userId:string,role:"ADVERTISER"|"DRIVER",state:string,city:string,
):Promise<string>{
 const user=await tx.user.findUniqueOrThrow({where:{id:userId},select:{
  bmaAccountCode:true,bmaLegacyReferralCode:true,bmaAccountNumber:true,role:true,
 }});
 if(user.role!==role)throw new HttpError(403,"ROLE_FORBIDDEN","Account type does not match");
 if(user.bmaAccountNumber!==null&&user.bmaAccountCode)return user.bmaAccountCode;
 const [{number}]=await tx.$queryRaw<[{number:number}]>`SELECT nextval('"BmaPublicAccountNumber"')::int AS number`;
 const code=createBmaAccountId(state,city,role,number);
 await tx.user.update({where:{id:userId},data:{bmaAccountNumber:number,bmaAccountCode:code,
  bmaLegacyReferralCode:user.bmaLegacyReferralCode??user.bmaAccountCode}});
 return code;
}
