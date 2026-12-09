import type {Prisma} from "@prisma/client";
import type {z} from "zod";
import {HttpError} from "../../lib/http-error.js";
import {integerPaise} from "../pricing/money.js";
import {atUtc,dateString} from "../pricing/schemas.js";
import {selectedServiceDates} from "../reservations/schemas.js";
import {availabilityForDates,publicPoolCapacity,serializePooledAreaCapacity,slotScreenWhere} from "./availability.js";
import {previewInput,usableSecondsPerScreenDay} from "./estimate.js";
import {liveCampaignPhoneEnabled} from "./phone-delivery.js";
import {readVisitBenchmark} from "../geo/schemas.js";
import {modeledViews} from "./potential-reach.js";
import {resolveTarget,targetLabel} from "./targeting.js";

type Preview=z.infer<typeof previewInput>;
type Tx=Prisma.TransactionClient;
export type AreaAllocation={areaName:string;cityName:string;slotsPerDay:number;unitPricePaise:number};
type PoolArea={id:string;remaining:number;price:number};

export function allocatePooledSlots(areas:PoolArea[],requested:number|null,budget:number|null){
 const allocations=new Map(areas.map(a=>[a.id,0]));
 let left=requested??Number.MAX_SAFE_INTEGER,remainingBudget=budget??Number.MAX_SAFE_INTEGER;
 while(left>0){
  const viable=areas.filter(a=>a.remaining>allocations.get(a.id)!&&a.price<=remainingBudget);
  if(!viable.length)break;
  const roundCost=viable.reduce((n,a)=>n+a.price,0);
  const rounds=Math.min(Math.floor(left/viable.length),Math.floor(remainingBudget/roundCost),
   ...viable.map(a=>a.remaining-allocations.get(a.id)!));
  if(rounds>0){
   for(const a of viable)allocations.set(a.id,allocations.get(a.id)!+rounds);
   left-=rounds*viable.length;remainingBudget-=rounds*roundCost;
  }else{
   for(const a of viable){
    if(left===0||a.price>remainingBudget)continue;
    allocations.set(a.id,allocations.get(a.id)!+1);left--;remainingBudget-=a.price;
   }
  }
 }
 return allocations;
}

export async function pooledEstimate(tx:Tx,input:Preview,now:Date,lock=false){
 if(!input.target)throw new HttpError(422,"SLOT_AREA_UNAVAILABLE","Choose a location scope.");
 const localDate=dateString(new Date(+now+330*60_000));
 const start=atUtc(input.startDate),daysAhead=(+start-+atUtc(localDate))/86_400_000;
 if(daysAhead<0||daysAhead>180)throw new HttpError(422,"CAMPAIGN_DATE_RANGE","Choose a start date within 180 days (IST).");
 const days=selectedServiceDates(start,atUtc(input.endDate),input.weekdays);
 const selected=await resolveTarget(tx,input.target);
 const ids=selected.map(a=>a.id),duration=input.durationSeconds;
 const [rates,publicAreas,privatePhone]=await Promise.all([
  tx.campaignSlotRate.findMany({where:{areaId:{in:ids},durationSeconds:duration}}),
  tx.location.findMany({where:{zoneId:{in:ids},state:"PUBLISHED",screens:{some:slotScreenWhere}},distinct:["zoneId"],select:{zoneId:true}}),
  liveCampaignPhoneEnabled()?tx.phonePilotDevice.findFirst({where:{singleton:1,businessId:input.businessId,areaId:{in:ids},
   removedAt:null,tokenHash:{not:null},area:{city:{slug:"prayagraj",countryCode:"IN"}}},select:{areaId:true}}):null,
 ]);
 const publicIds=new Set(publicAreas.map(row=>row.zoneId));
 const prices=new Map(rates.map(row=>[row.areaId,row.pricePaise]));
 const eligible=selected.filter(a=>prices.has(a.id)&&(publicIds.has(a.id)||a.id===privatePhone?.areaId));
 if(input.target.kind==="areas"&&eligible.length!==selected.length)
  throw new HttpError(409,"SLOT_SCREENS_UNAVAILABLE","One or more selected areas have no eligible screen or rate for this duration.");
 if(!eligible.length)throw new HttpError(409,"SLOT_SCREENS_UNAVAILABLE","No eligible screens with a configured rate are available for this scope.");
 // Preserve the private/standard inventory separation: when both exist in the same area,
 // pooled targeting uses public inventory. The legacy one-area checkout still uses the private device.
 const onlyPrivate=eligible.length===1&&!publicIds.has(eligible[0]!.id)&&eligible[0]!.id===privatePhone?.areaId;
 const effective=onlyPrivate?eligible:eligible.filter(a=>publicIds.has(a.id));
 if(!effective.length||(input.target.kind==="areas"&&effective.length!==eligible.length))
  throw new HttpError(409,"SLOT_SCREENS_UNAVAILABLE","Private screens cannot be pooled with the public network. Book that private area separately.");
 // Checkout takes locks in a stable order, shared with single-area checkout.
 if(lock)await serializePooledAreaCapacity(tx,effective.map(a=>a.id));
 const publicCapacity=onlyPrivate?null:await publicPoolCapacity(tx,effective.map(a=>a.id),days,duration,now);
 const inventory=await Promise.all(effective.map(async a=>{
  const v=publicCapacity?.get(a.id)??(onlyPrivate?
   await availabilityForDates(tx,a.id,days,duration,now,input.businessId):
   {screenCount:0,days:days.map(()=>({remainingSlots:0,totalSlots:0}))});
  const remaining=Math.min(...v.days.map(day=>day.remainingSlots));
  const screenCount="screenCount" in v?v.screenCount:v.days[0]!.screenCount;
  const todayLimit=onlyPrivate&&days.some(day=>dateString(day)===localDate)
   ?Math.floor(Math.max(0,+new Date(localDate+"T21:00:00+05:30")-Math.max(+now,+new Date(localDate+"T09:00:00+05:30")))/(duration*1000))*screenCount
   :Number.MAX_SAFE_INTEGER;
  return {...a,price:prices.get(a.id)!,remaining:Math.min(remaining,todayLimit),screenCount,days:v.days};
 }));
 const activeDays=days.length,period=input.mode==="weekly"?7:1;
 if(input.mode!=="slots"&&input.value<25_000*period)throw new HttpError(422,"SLOT_BUDGET_MINIMUM","Enter at least ₹250 per day or ₹1,750 per week.");
 const cap=inventory.reduce((n,a)=>n+a.remaining,0);
 if(input.mode==="slots"&&input.value>cap)throw new HttpError(422,"SLOT_COUNT_EXCEEDS_CAPACITY","Reduce the slots to fit the combined capacity on all selected days.");
 const portions=allocatePooledSlots(inventory,input.mode==="slots"?input.value:null,input.mode==="slots"?null:Math.floor(input.value/period));
 const booked=inventory.filter(a=>(portions.get(a.id)??0)>0);
 if(!booked.length)throw new HttpError(409,"SLOT_CAPACITY_UNAVAILABLE","No slots fit the selected dates and budget.");
 if(input.target.kind==="areas"&&booked.length!==effective.length)
  throw new HttpError(409,"SLOT_CAPACITY_UNAVAILABLE","Increase the slots or budget, or remove an area that cannot fit the schedule.");
 const areaAllocations=Object.fromEntries(booked.map(a=>[a.id,{areaName:a.name,cityName:a.city.name,slotsPerDay:portions.get(a.id)!,unitPricePaise:a.price} satisfies AreaAllocation]));
 const slotsPerDay=booked.reduce((n,a)=>n+portions.get(a.id)!,0),dailySpend=booked.reduce((n,a)=>n+BigInt(portions.get(a.id)!)*BigInt(a.price),0n);
 const benchmarks=booked.map(a=>modeledViews(a,readVisitBenchmark(a.dailyVisitBenchmark),portions.get(a.id)!*activeDays*duration*1000));
 const potentialReach=benchmarks.every(b=>b!==null)?benchmarks.reduce((s,b)=>({min:s.min+b!.min,max:s.max+b!.max}),{min:0,max:0}):null;
 const listedRates=Array.from(new Set(booked.map(a=>a.price)));
 return {areaAllocations,onlyPrivate,area:{name:targetLabel(input.target,selected),city:{name:booked.length===1?booked[0]!.city.name:""},id:booked[0]!.id},
  estimate:{screenCount:inventory.reduce((n,a)=>n+a.screenCount,0),screenBasis:"paired" as const,slotDurationSeconds:duration,
   unitPricePaise:listedRates.length===1?listedRates[0]!:0,activeDays,maxSlotsPerScreenDay:Math.floor(usableSecondsPerScreenDay/duration),maxSlotsPerDay:cap,
   slotsPerDay,totalSlots:slotsPerDay*activeDays,estimatedTotalPaise:integerPaise(dailySpend*BigInt(activeDays)),
   budgetRemainderPaise:input.mode==="slots"?null:input.value-integerPaise(dailySpend*BigInt(period))},
  days:days.map((d,i)=>({date:dateString(d),remainingSlots:inventory.reduce((n,a)=>n+a.days[i]!.remainingSlots,0),
   totalSlots:inventory.reduce((n,a)=>n+a.days[i]!.totalSlots,0)})),potentialReach,
  selectedCount:selected.length,bookedCount:booked.length};
}
