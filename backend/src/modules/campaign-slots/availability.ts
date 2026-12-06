import {Prisma} from "@prisma/client";
import {z} from "zod";
import {HttpError} from "../../lib/http-error.js";
import {atUtc,dateString} from "../pricing/schemas.js";
import {selectedServiceDates} from "../reservations/schemas.js";
import {estimateSlots,previewInput,usableSecondsPerScreenDay} from "./estimate.js";

type Tx=Prisma.TransactionClient;
type Preview=z.infer<typeof previewInput>;
export const availabilityInput=z.strictObject({
 areaId:z.uuid(),
 date:z.string().regex(/^[2-9]\d{3}-\d{2}-\d{2}$/).refine(value=>{
  const day=atUtc(value);
  return Number.isFinite(day.getTime())&&dateString(day)===value;
 }),
 durationSeconds:z.enum(["10","15","30"]).transform(value=>Number(value) as Preview["durationSeconds"]),
});

export const slotScreenWhere={placement:"BIKE_REAR",state:"PAIRED",credential:{is:{revokedAt:null}},
 vehicle:{verification:"APPROVED",applications:{some:{state:"APPROVED"}}}} satisfies Prisma.ScreenWhereInput;
export const slotCityWhere=(pilotOnly:boolean)=>({state:"PUBLISHED",countryCode:"IN",regionCode:{not:null},
 ...(pilotOnly?{isPilot:true}:{})}) satisfies Prisma.CityWhereInput;
export function publishedSlotArea(id:string,pilotOnly:boolean){
 return {id,state:"PUBLISHED",city:slotCityWhere(pilotOnly)} satisfies Prisma.ZoneWhereInput;
}

/** First serialize writes to the pooled inventory, then re-read the current day caps inside the same SSI transaction. */
export async function serializeAreaCapacity(tx:Tx,areaId:string){
 const area=await tx.zone.findUnique({where:{id:areaId},select:{id:true}});
 if(!area)throw new HttpError(404,"SLOT_AREA_UNAVAILABLE","That campaign area is not available.");
 await tx.campaignSlotCapacityKey.upsert({where:{areaId:area.id},create:{areaId:area.id,revision:1n},
  update:{revision:{increment:1n}},select:{areaId:true}});
}

export async function availabilityForDates(tx:Tx,areaId:string,days:readonly Date[],durationSeconds:Preview["durationSeconds"],
 now:Date,pilotOnly:boolean){
 if(!days.length||days.length>60)throw new HttpError(422,"INVALID_RESERVATION_DATES","Select between 1 and 60 service dates.");
 const area=await tx.zone.findFirst({where:publishedSlotArea(areaId,pilotOnly),select:{name:true,city:{select:{name:true}}}});
 if(!area)throw new HttpError(404,"SLOT_AREA_UNAVAILABLE","That campaign area is not available.");
 const where={...slotScreenWhere,location:{state:"PUBLISHED",zoneId:areaId}} satisfies Prisma.ScreenWhereInput;
 const activeDates=Prisma.join(days.map(day=>Prisma.sql`${dateString(day)}::date`));
 const [pairedCount,plannedCount,exclusive,held]=await Promise.all([
  tx.screen.count({where}),
  tx.sandboxBikeScreen.count({where:{areaId,enabled:true}}),
  tx.inventorySlot.groupBy({by:["serviceDate"],where:{serviceDate:{in:[...days]},screen:where,
   hold:{OR:[{state:"CONFIRMED"},{state:"HELD",expiresAt:{gt:now}}]}},_count:{_all:true}}),
  // The historical snapshot is the authority for each hold's selected dates and duration;
  // editing the campaign cannot move or resize a hold. Return aggregates only.
  tx.$queryRaw<Array<{date:string;seconds:bigint}>>`
   SELECT to_char(wanted.day,'YYYY-MM-DD') AS date,
    SUM((h."snapshot"->>'durationSeconds')::bigint * (h."snapshot"->'estimate'->>'slotsPerDay')::bigint)::bigint AS seconds
   FROM "CampaignBmaHold" h
   JOIN unnest(ARRAY[${activeDates}]) wanted(day)
    ON h."snapshot"->>'startDate' <= to_char(wanted.day,'YYYY-MM-DD')
   AND h."snapshot"->>'endDate' >= to_char(wanted.day,'YYYY-MM-DD')
   AND h."snapshot"->'weekdays' @> to_jsonb(ARRAY[extract(dow from wanted.day)::int])
   WHERE lower(h."snapshot"->>'areaId')=${areaId.toLowerCase()} AND h."expiresAt">${now}
   AND NOT EXISTS (SELECT 1 FROM "CampaignBmaHoldDecision" d WHERE d."holdId"=h."id" AND d."kind" IN ('REJECTED','CANCELLED'))
   GROUP BY wanted.day
  `,
 ]);
 const screenCount=pairedCount||plannedCount;
 const screenBasis=pairedCount?"paired" as const:"planned" as const;
 const locks=new Map(exclusive.map(row=>[dateString(row.serviceDate),row._count._all]));
 const holds=new Map(held.map(row=>[row.date,Number(row.seconds)]));
 return {area,days:days.map(day=>{
  const date=dateString(day),totalSeconds=screenCount*usableSecondsPerScreenDay;
  const exclusiveSeconds=(locks.get(date)??0)*usableSecondsPerScreenDay;
  const heldSeconds=holds.get(date)??0;
  const remainingSeconds=Math.max(0,totalSeconds-exclusiveSeconds-heldSeconds);
  return {areaId,date,durationSeconds,screenCount,screenBasis,totalSeconds,heldSeconds,exclusiveSeconds,remainingSeconds,
   totalSlots:Math.floor(totalSeconds/durationSeconds),remainingSlots:Math.floor(remainingSeconds/durationSeconds),
   updatedAt:now.toISOString()};
 })};
}

export async function estimateWithAvailability(tx:Tx,input:Preview,unitPricePaise:number,now:Date,pilotOnly:boolean){
 const today=atUtc(dateString(new Date(now.getTime()+330*60_000)));
 const start=atUtc(input.startDate),daysAhead=(start.getTime()-today.getTime())/86_400_000;
 if(daysAhead<0||daysAhead>180)throw new HttpError(422,"CAMPAIGN_DATE_RANGE","Choose a start date within 180 days (IST).");
 const days=selectedServiceDates(start,atUtc(input.endDate),input.weekdays);
 const availability=await availabilityForDates(tx,input.areaId,days,input.durationSeconds,now,pilotOnly);
 const {screenCount,screenBasis}=availability.days[0]!;
 const remaining=Math.min(...availability.days.map(day=>day.remainingSlots));
 const estimate=estimateSlots(input,screenCount,unitPricePaise,remaining);
 if(estimate.slotsPerDay===0&&remaining===0)
  throw new HttpError(409,"SLOT_CAPACITY_UNAVAILABLE","There are no remaining slots on one or more selected days.");
 return {...availability,estimate:{...estimate,screenBasis}};
}
