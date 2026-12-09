import {z} from "zod";
import {HttpError} from "../../lib/http-error.js";
import {integerPaise,selectedDays} from "../pricing/money.js";
import {locationTargetInput} from "./targeting.js";
import {atUtc} from "../pricing/schemas.js";

export const usableSecondsPerScreenDay=36_000;
export const slotWindow={start:"09:00",end:"21:00",timeZone:"Asia/Kolkata"} as const;
export const slotDuration=z.literal([10,15,30]);
const slotSelectionShape=z.strictObject({areaId:z.uuid().optional(),target:locationTargetInput.optional(),mode:z.enum(["slots","daily","weekly"]),value:z.int().min(1).max(100_000_000_000)});
const oneTarget=(v:{areaId?:string;target?:unknown})=>Boolean(v.areaId)!==Boolean(v.target);
export const slotSelection=slotSelectionShape.refine(oneTarget,"Choose one location scope.");
const date=z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(day=>{
 const parsed=atUtc(day);return Number.isFinite(parsed.getTime())&&parsed.toISOString().slice(0,10)===day;
},"Choose a valid date");
export const previewInput=slotSelectionShape.extend({
 businessId:z.uuid(),durationSeconds:slotDuration,startDate:date,endDate:date,
 weekdays:z.array(z.int().min(0).max(6)).min(1).max(7).refine(days=>new Set(days).size===days.length),
}).refine(oneTarget,"Choose one location scope.");
export const slotRateInput=z.strictObject({areaId:z.uuid(),durationSeconds:slotDuration,pricePaise:z.int().min(100).max(100_000_000).multipleOf(100)});
export function estimateSlots(input:z.infer<typeof previewInput>,screenCount:number,unitPricePaise:number,availableSlotsPerDay?:number){
 const activeDays=selectedDays(input.startDate,input.endDate,input.weekdays);
 if(screenCount<1)throw new HttpError(409,"SLOT_SCREENS_UNAVAILABLE","No eligible Bike Bag screens are listed for this area yet.");
 if(!Number.isSafeInteger(unitPricePaise)||unitPricePaise<100||unitPricePaise%100!==0)
  throw new HttpError(409,"SLOT_RATE_UNAVAILABLE","An admin must set the slot price for this area and duration.");
 const maxSlotsPerScreenDay=Math.floor(usableSecondsPerScreenDay/input.durationSeconds);
 const maxSlotsPerDay=Math.min(maxSlotsPerScreenDay*screenCount,availableSlotsPerDay??Number.MAX_SAFE_INTEGER);
 const budgetPeriods=input.mode==="weekly"?7:1;
 if(input.mode!=="slots"&&input.value<25_000*budgetPeriods)
  throw new HttpError(422,"SLOT_BUDGET_MINIMUM",input.mode==="weekly"?"Enter at least ₹1,750 per week.":"Enter at least ₹250 per active day.");
 const dailyBudget=input.mode==="slots"?null:Math.floor(input.value/budgetPeriods);
 const affordableSlots=dailyBudget===null?input.value:Math.floor(dailyBudget/unitPricePaise);
 if(input.mode==="slots"&&affordableSlots>maxSlotsPerDay)
  throw new HttpError(422,"SLOT_COUNT_EXCEEDS_CAPACITY","Reduce the number of slots to fit the planning capacity for this area.");
 const slotsPerDay=Math.min(affordableSlots,maxSlotsPerDay);
 const totalSlots=slotsPerDay*activeDays;
 const dailySpend=BigInt(slotsPerDay)*BigInt(unitPricePaise);
 return {screenCount,slotDurationSeconds:input.durationSeconds,unitPricePaise,activeDays,
  maxSlotsPerScreenDay,maxSlotsPerDay,slotsPerDay,totalSlots,
  estimatedTotalPaise:integerPaise(dailySpend*BigInt(activeDays)),
  budgetRemainderPaise:dailyBudget===null?null:input.value-integerPaise(dailySpend*BigInt(budgetPeriods)),
 };
}

/** Never bill a shared-slot draft using an unrelated exclusive screen-day quote. */
export function assertExclusiveCampaign(planning:unknown){
 if(planning&&typeof planning==="object"&&("slotDurationSeconds" in planning||"slotSelection" in planning))
  throw new HttpError(409,"SHARED_SLOT_CHECKOUT_UNAVAILABLE","This slot plan cannot be booked using exclusive screen-day checkout.");
}
