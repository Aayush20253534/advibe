export const slotDurations=[10,15,30] as const;
export type SlotDuration=typeof slotDurations[number];
export const maxSlotRatePaise=100_000_000;

type RateValue={durationSeconds:SlotDuration;pricePaise:number|string};
export function parseSlotRatePaise(raw:string):number|null{
 if(!/^[0-9]+$/.test(raw))return null;
 const amount=Number(raw);
 return Number.isSafeInteger(amount)&&amount>=100&&amount<=maxSlotRatePaise&&amount%100===0?amount:null;
}
export function conflictingSlotRate<T extends RateValue>(configured:T[],duration:SlotDuration,amount:number):T|undefined{
 return configured.find(rate=>(rate.durationSeconds<duration&&Number(rate.pricePaise)<amount)||
  (rate.durationSeconds>duration&&Number(rate.pricePaise)>amount));
}
