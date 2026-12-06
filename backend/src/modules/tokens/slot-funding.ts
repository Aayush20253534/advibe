import {BMA_PROMOTIONAL_VALUE_PAISE} from "./account-id.js";

const PROMOTIONAL_UNIT=BigInt(BMA_PROMOTIONAL_VALUE_PAISE);
const MAX_SAFE_PAISE=BigInt(Number.MAX_SAFE_INTEGER);

export type SlotBmaFundingPreview={
 mode:"BMA_ONLY";
 payable:false;
 bookingStatus:"SHARED_SLOT_CHECKOUT_UNAVAILABLE";
 estimatedTotalPaise:number;
 availableBma:string;
 exactEstimateBma:string|null;
 shortfallBma:string|null;
 assessment:"ESTIMATE_NOT_POSITIVE"|"NON_WHOLE_BMA_AMOUNT"|"INSUFFICIENT_BMA"|"ESTIMATE_COVERED";
};

/**
 * Informational only. A slot scenario is not a binding quote, and a sufficient
 * wallet balance does not authorize a debit or promise capacity or delivery.
 */
export function assessSlotBmaFunding(
 estimatedTotalPaise:bigint,availableBma:bigint,
):SlotBmaFundingPreview {
 if(estimatedTotalPaise<0n||estimatedTotalPaise>MAX_SAFE_PAISE||availableBma<0n)
  throw new RangeError("Invalid slot estimate or available BMA balance");
 const base={
  mode:"BMA_ONLY",payable:false,bookingStatus:"SHARED_SLOT_CHECKOUT_UNAVAILABLE",
  estimatedTotalPaise:Number(estimatedTotalPaise),availableBma:availableBma.toString(),
 } as const;
 if(estimatedTotalPaise===0n)
  return {...base,exactEstimateBma:null,shortfallBma:null,assessment:"ESTIMATE_NOT_POSITIVE"};
 if(estimatedTotalPaise%PROMOTIONAL_UNIT!==0n)
  return {...base,exactEstimateBma:null,shortfallBma:null,assessment:"NON_WHOLE_BMA_AMOUNT"};
 const wholeUnits=estimatedTotalPaise/PROMOTIONAL_UNIT;
 const shortfall=wholeUnits>availableBma?wholeUnits-availableBma:0n;
 return {...base,exactEstimateBma:wholeUnits.toString(),shortfallBma:shortfall.toString(),
  assessment:shortfall>0n?"INSUFFICIENT_BMA":"ESTIMATE_COVERED"};
}
