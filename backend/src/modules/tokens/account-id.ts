import {randomInt} from "node:crypto";
import type { Prisma } from "@prisma/client";
import {z} from "zod";
import {indiaCityCodes} from "./india-city-codes.js";
import {HttpError} from "../../lib/http-error.js";

export const accountStateSchema=z.enum(["AN","AP","AR","AS","BH","CH","CG","DH","DL","GA","GJ","HR","HP","JK","JH","KA","KL","LA","LD","MP","MH","MN","ML","MZ","NL","OD","PY","PB","RJ","SK","TN","TS","TR","UP","UK","WB"]);
// ISO 3166-2:IN public prefixes; preserve the separately stored onboarding codes.
export const accountRegionPrefixes={
 AN:"AN",AP:"AP",AR:"AR",AS:"AS",BH:"BR",CH:"CH",CG:"CT",DH:"DH",DL:"DL",
 GA:"GA",GJ:"GJ",HR:"HR",HP:"HP",JK:"JK",JH:"JH",KA:"KA",KL:"KL",LA:"LA",
 LD:"LD",MP:"MP",MH:"MH",MN:"MN",ML:"ML",MZ:"MZ",NL:"NL",OD:"OR",PY:"PY",
 PB:"PB",RJ:"RJ",SK:"SK",TN:"TN",TS:"TG",TR:"TR",UP:"UP",UK:"UT",WB:"WB",
} as const satisfies Record<z.infer<typeof accountStateSchema>,string>;
/** Public slug only: not authentication or evidence of residence. */
export const accountCityNameSchema=z.string().trim().min(2).max(40)
 .regex(/^[A-Za-z0-9][A-Za-z0-9 .'-]*[A-Za-z0-9]$/)
 .refine(city=>/[A-Za-z]/.test(city),"Enter your city in Latin letters");
export const accountPlaceSchema=z.strictObject({state:accountStateSchema,city:accountCityNameSchema});
const currentCode=/^BMA-[A-Z]{3}-[A-Z]{3}-(?:ADV|DRI|DVP|ADVERTISER|DRIVER)-[0-9]{6}$/;
const fullCityCode=/^BMA-[A-Z]{2}-[A-Z0-9_]{2,40}-(?:ADV|DRI|DVP|ADVERTISER|DRIVER)-[0-9]{6}$/;
const legacyCode=/^BMA-[A-Z]{2}-[A-Z][A-Z_]{0,40}[A-Z]-[0-9A-F]{16}$/;
export const referralCodeSchema=z.string().trim().max(65).toUpperCase()
 .refine(code=>currentCode.test(code)||fullCityCode.test(code)||legacyCode.test(code),"Enter a valid BlinkMyAd account ID");
const roleSuffix=/-(ADV|DRI|DVP|ADVERTISER|DRIVER)-([0-9]{6})$/;
const bmaRoleCode={ADVERTISER:"ADV",DRIVER:"DRI"} as const;

/** Use short display roles without invalidating already-issued referral codes. */
export function shortBmaAccountId(code:string):string{
 return code.replace(roleSuffix,(_,role:string,number:string)=>
  `-${role==="ADV"||role==="ADVERTISER"?"ADV":"DRI"}-${number}`);
}
export function bmaReferralCodeVariants(code:string):string[]{
 const short=shortBmaAccountId(code);
 const long=short.replace(roleSuffix,(_,role:string,number:string)=>
  `-${role==="ADV"?"ADVERTISER":"DRIVER"}-${number}`);
 const former=short.replace(/-DRI-([0-9]{6})$/, "-DVP-$1");
 return Array.from(new Set([code,short,long,former]));
}

/** Legacy driver role suffixes are equivalent; never match an advertiser or only the numeric part. */
export function driverAccountLookup(code:string):{canonical:string;variants:string[]}|null{
 if(!(currentCode.test(code)||fullCityCode.test(code))||!/-(?:DRI|DVP|DRIVER)-[0-9]{6}$/.test(code))return null;
 return {canonical:shortBmaAccountId(code),variants:bmaReferralCodeVariants(code)};
}

export const SIGNUP_BMA_CREDITS=500;
export const BMA_PROMOTIONAL_VALUE_PAISE=100;

export function createBmaAccountId(state:string,city:string,role:"ADVERTISER"|"DRIVER",uniqueNumber:number):string{
 if(!Number.isSafeInteger(uniqueNumber)||uniqueNumber<0||uniqueNumber>999999)throw new RangeError("Invalid account number");
 const region=accountRegionPrefixes[accountStateSchema.parse(state)];
 // Use the documented city code when there is a single matching location.
 // A full city name is not an invented abbreviation and keeps other cities eligible.
 const cityKey=accountCityNameSchema.parse(city).toUpperCase().replace(/[^A-Z0-9]+/g,"_");
 const place=indiaCityCodes[`${region}:${cityKey}`]??cityKey;
 return `BMA-${region}-${place}-${bmaRoleCode[role]}-${String(uniqueNumber).padStart(6,"0")}`;
}

export async function ensureBmaAccountId(
 tx:Prisma.TransactionClient,userId:string,role:"ADVERTISER"|"DRIVER",state:string,city:string,
):Promise<string>{
 const user=await tx.user.findUniqueOrThrow({where:{id:userId},select:{
  bmaAccountCode:true,bmaLegacyReferralCode:true,bmaAccountNumber:true,role:true,
 }});
 if(user.role!==role)throw new HttpError(403,"ROLE_FORBIDDEN","Account type does not match");
 if(user.bmaAccountNumber!==null&&user.bmaAccountCode)return shortBmaAccountId(user.bmaAccountCode);
 let number: number|undefined;
 for(let attempt=0;attempt<24&&number===undefined;attempt++){
  const candidate=randomInt(1_000_000);
  const reservation=await tx.bmaIssuedAccountNumber.createMany({
   data:[{number:candidate,userId}],skipDuplicates:true,
  });
  if(reservation.count===1)number=candidate;
 }
 if(number===undefined)throw new HttpError(503,"BMA_ID_UNAVAILABLE","Could not allocate a unique account ID; try again.");
 const code=createBmaAccountId(state,city,role,number);
 await tx.user.update({where:{id:userId},data:{bmaAccountNumber:number,bmaAccountCode:code,
  bmaLegacyReferralCode:user.bmaLegacyReferralCode??user.bmaAccountCode}});
 return code;
}
