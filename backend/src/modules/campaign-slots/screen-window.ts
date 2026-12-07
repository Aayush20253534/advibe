import { z } from "zod";
import { slotDuration, usableSecondsPerScreenDay } from "./estimate.js";

const day = z.string().regex(/^\d{4}-\d\d-\d\d$/).refine(value => {
 const parsed = new Date(value + "T00:00:00Z");
 return Number.isFinite(+parsed) && parsed.toISOString().slice(0, 10) === value;
});
const schedule = z.object({
 startDate: day,
 endDate: day,
 weekdays: z.array(z.number().int().min(0).max(6)).min(1).max(7),
 durationSeconds: slotDuration,
 estimate: z.object({ slotsPerDay: z.number().int().positive().max(1_000_000),
  unitPricePaise: z.number().int().positive().max(100_000_000).multipleOf(100) }),
});
const IST_OFFSET_MS = 330 * 60_000;
const SLOT_START = "T09:00:00+05:30";
const SLOT_END = "T21:00:00+05:30";

/**
 * Pure dispatch predicate for an already approved, reserved campaign. The
 * enclosing transaction checks played + in-flight campaign slots and screen
 * airtime using server facts, never counts from the browser.
 */
export function eligibleScreenSlot(approvedSnapshot: unknown, now: Date,
 usedCampaignSlots: number, usedScreenSeconds: number, creativeDurationMs: number) {
 const parsed = schedule.safeParse(approvedSnapshot);
 if (!parsed.success || !Number.isFinite(+now)) return null;
 const snapshot = parsed.data;
 if (![usedCampaignSlots, usedScreenSeconds, creativeDurationMs].every(Number.isSafeInteger)) return null;
 if (usedCampaignSlots < 0 || usedScreenSeconds < 0 || creativeDurationMs <= 0) return null;
 const istDay = new Date(now.getTime() + IST_OFFSET_MS).toISOString().slice(0, 10);
 if (istDay < snapshot.startDate || istDay > snapshot.endDate ||
     !snapshot.weekdays.includes(new Date(istDay + "T00:00:00Z").getUTCDay())) return null;
 const slotMs = snapshot.durationSeconds * 1000;
 const start = +new Date(istDay + SLOT_START);
 const end = +new Date(istDay + SLOT_END);
 if (creativeDurationMs > slotMs || now.getTime() < start || now.getTime() + slotMs > end ||
     usedCampaignSlots >= snapshot.estimate.slotsPerDay ||
     usedScreenSeconds + snapshot.durationSeconds > usableSecondsPerScreenDay) return null;
 return { istDay, slotMs, slotsPerDay:snapshot.estimate.slotsPerDay, windowEndsAt: new Date(end), pricePaise: snapshot.estimate.unitPricePaise };
}

export function screenDeliveryStage(approvedSnapshot:unknown,hasPlayback:boolean,now:Date){
 const parsed=schedule.safeParse(approvedSnapshot);
 if(!hasPlayback||!parsed.success)return null;
 return +now>=+new Date(parsed.data.endDate+SLOT_END)?"completed" as const:"running" as const;
}

/** Count complete repeats only; keep sub-clip remainders and wall-clock limits honest. */
export function repeatCountForAirtime(remainingMs:number,blockBudgetMs:number,clipMs:number){
 if(![remainingMs,blockBudgetMs,clipMs].every(Number.isSafeInteger)||clipMs<500)return 0;
 return Math.max(0,Math.min(20,Math.floor(Math.min(remainingMs,blockBudgetMs)/clipMs)));
}
