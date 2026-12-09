import {Prisma} from "@prisma/client";
import {z} from "zod";
import {HttpError} from "../../lib/http-error.js";
import {atUtc,dateString} from "../pricing/schemas.js";
import {selectedServiceDates} from "../reservations/schemas.js";
import {estimateSlots,previewInput,usableSecondsPerScreenDay} from "./estimate.js";
import {liveCampaignPhoneEnabled} from "./phone-delivery.js";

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
export const slotCityWhere={state:"PUBLISHED",countryCode:"IN",regionCode:{not:null}} satisfies Prisma.CityWhereInput;
export function publishedSlotArea(id:string){
 return {id,state:"PUBLISHED",city:slotCityWhere} satisfies Prisma.ZoneWhereInput;
}

/** First serialize writes to the pooled inventory, then re-read the current day caps inside the same SSI transaction. */
export async function serializeAreaCapacity(tx:Tx,areaId:string){
 const area=await tx.zone.findUnique({where:{id:areaId},select:{id:true}});
 if(!area)throw new HttpError(404,"SLOT_AREA_UNAVAILABLE","That campaign area is not available.");
 await tx.campaignSlotCapacityKey.upsert({where:{areaId:area.id},create:{areaId:area.id,revision:1n},
  update:{revision:{increment:1n}},select:{areaId:true}});
}

export async function availabilityForDates(tx:Tx,areaId:string,days:readonly Date[],durationSeconds:Preview["durationSeconds"],
 now:Date,privateBusinessId?:string){
 if(!days.length||days.length>60)throw new HttpError(422,"INVALID_RESERVATION_DATES","Select between 1 and 60 service dates.");
 const area=await tx.zone.findFirst({where:publishedSlotArea(areaId),select:{name:true,city:{select:{name:true}}}});
 if(!area)throw new HttpError(404,"SLOT_AREA_UNAVAILABLE","That campaign area is not available.");
 const where={...slotScreenWhere,location:{state:"PUBLISHED",zoneId:areaId}} satisfies Prisma.ScreenWhereInput;
 const activeDates=Prisma.join(days.map(day=>Prisma.sql`${dateString(day)}::date`));
 const scope=privateBusinessId&&liveCampaignPhoneEnabled()?await tx.phonePilotDevice.findFirst({where:{singleton:1,businessId:privateBusinessId,
  areaId,removedAt:null,tokenHash:{not:null}},select:{businessId:true}}):null;
 const inventory=scope?Prisma.sql`h."businessId"=${scope.businessId}::uuid AND h."paymentCapturedAt" IS NOT NULL`:Prisma.sql`h."paymentCapturedAt" IS NULL`;
 const [screenCount,exclusive,held]=await Promise.all([
  scope?tx.phonePilotDevice.count({where:{businessId:scope.businessId,areaId,removedAt:null,tokenHash:{not:null}}}):tx.screen.count({where}),
  scope?Promise.resolve([]):tx.inventorySlot.groupBy({by:["serviceDate"],where:{serviceDate:{in:[...days]},screen:where,
   hold:{OR:[{state:"CONFIRMED"},{state:"HELD",expiresAt:{gt:now}}]}},_count:{_all:true}}),
  // The historical snapshot is the authority for each hold's selected dates and duration;
  // editing the campaign cannot move or resize a hold. Return aggregates only.
  tx.$queryRaw<Array<{date:string;seconds:bigint}>>`
   SELECT to_char(wanted.day,'YYYY-MM-DD') AS date,
    SUM((h."snapshot"->>'durationSeconds')::bigint * COALESCE(
      (h.snapshot->'areaAllocations'->(${areaId.toLowerCase()}::text)->>'slotsPerDay')::bigint,
      (h.snapshot->'estimate'->>'slotsPerDay')::bigint))::bigint AS seconds
   FROM "CampaignBmaHold" h
   JOIN unnest(ARRAY[${activeDates}]) wanted(day)
    ON h."snapshot"->>'startDate' <= to_char(wanted.day,'YYYY-MM-DD')
   AND h."snapshot"->>'endDate' >= to_char(wanted.day,'YYYY-MM-DD')
   AND h."snapshot"->'weekdays' @> to_jsonb(ARRAY[extract(dow from wanted.day)::int])
   WHERE (CASE WHEN h.snapshot ? 'areaAllocations'
     THEN (h.snapshot->'areaAllocations') ? ${areaId.toLowerCase()}
     ELSE lower(h.snapshot->>'areaId')=${areaId.toLowerCase()} END) AND ${inventory}
   AND (h."expiresAt">${now} OR (h."paymentCapturedAt" IS NOT NULL AND EXISTS
    (SELECT 1 FROM "CampaignBmaHoldDecision" d WHERE d."holdId"=h.id AND d.kind='APPROVED')))
   AND NOT EXISTS (SELECT 1 FROM "CampaignBmaHoldDecision" d WHERE d."holdId"=h."id" AND d."kind" IN ('REJECTED','CANCELLED'))
   GROUP BY wanted.day
  `,
 ]);
 const screenBasis="paired" as const;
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

export async function estimateWithAvailability(tx:Tx,input:Preview,unitPricePaise:number,now:Date){
 const today=atUtc(dateString(new Date(now.getTime()+330*60_000)));
 const start=atUtc(input.startDate),daysAhead=(start.getTime()-today.getTime())/86_400_000;
 if(daysAhead<0||daysAhead>180)throw new HttpError(422,"CAMPAIGN_DATE_RANGE","Choose a start date within 180 days (IST).");
 const days=selectedServiceDates(start,atUtc(input.endDate),input.weekdays);
 if(!input.areaId)throw new HttpError(422,"SLOT_AREA_UNAVAILABLE","Choose an area.");
 const availability=await availabilityForDates(tx,input.areaId,days,input.durationSeconds,now,input.businessId);
 const {screenCount,screenBasis}=availability.days[0]!;
 const remaining=Math.min(...availability.days.map(day=>day.remainingSlots));
 const estimate=estimateSlots(input,screenCount,unitPricePaise,remaining);
 if(estimate.slotsPerDay===0&&remaining===0)
  throw new HttpError(409,"SLOT_CAPACITY_UNAVAILABLE","There are no remaining slots on one or more selected days.");
 return {...availability,estimate:{...estimate,screenBasis}};
}

export async function serializePooledAreaCapacity(tx:Tx,areaIds:string[]){
 if(!areaIds.length)return;
 const ids=Prisma.join(areaIds.map(id=>Prisma.sql`${id}::uuid`));
 await tx.$executeRaw`INSERT INTO "CampaignSlotCapacityKey" ("areaId",revision)
   SELECT id,1 FROM "Zone" WHERE id IN (${ids}) ORDER BY id
   ON CONFLICT ("areaId") DO UPDATE SET revision="CampaignSlotCapacityKey".revision+1`;
}

/** Query the public network in one pass, not once per area in a national quote. */
export async function publicPoolCapacity(tx:Tx,areaIds:string[],days:readonly Date[],duration:Preview["durationSeconds"],now:Date){
 const ids=Prisma.join(areaIds.map(id=>Prisma.sql`${id}::uuid`));
 const dates=Prisma.join(days.map(day=>Prisma.sql`${dateString(day)}::date`));
 const rows=await tx.$queryRaw<{areaId:string;date:string;count:bigint;remaining:bigint}[]>`
  WITH selected AS (SELECT unnest(ARRAY[${ids}]) AS id),
  days AS (SELECT unnest(ARRAY[${dates}]) AS day),
  screens AS (
   SELECT s.id, l."zoneId" AS zone
    FROM selected z JOIN "Location" l ON l."zoneId"=z.id AND l.state='PUBLISHED'
    JOIN "Screen" s ON s."locationId"=l.id AND s.state='PAIRED' AND s.placement='BIKE_REAR'
    JOIN "DeviceCredential" c ON c."screenId"=s.id AND c."revokedAt" IS NULL
    JOIN "Vehicle" v ON v.id=s."vehicleId" AND v.verification='APPROVED'
    WHERE EXISTS(SELECT 1 FROM "DriverApplication" a WHERE a."vehicleId"=v.id AND a.state='APPROVED')
  ), count_screens AS (SELECT zone,count(*) AS count FROM screens GROUP BY zone),
  exclusive AS (
   SELECT s.zone, i."serviceDate" AS day, count(*)*36000 AS used
   FROM "InventorySlot" i JOIN screens s ON s.id=i."screenId"
    JOIN days d ON d.day=i."serviceDate"
    JOIN "ReservationHold" h ON h.id=i."holdId"
   WHERE h.state='CONFIRMED' OR h.state='HELD' AND h."expiresAt">${now}
   GROUP BY s.zone,i."serviceDate"
  ), holds AS (
   SELECT z.id AS zone, d.day, SUM((h.snapshot->>'durationSeconds')::bigint *
    COALESCE((h.snapshot->'areaAllocations'->(z.id::text)->>'slotsPerDay')::bigint,
      (h.snapshot->'estimate'->>'slotsPerDay')::bigint))::bigint AS used
   FROM selected z JOIN "CampaignBmaHold" h ON (
    (h.snapshot->'areaAllocations') ? (z.id::text)
    OR (NOT (h.snapshot ? 'areaAllocations') AND lower(h.snapshot->>'areaId')=z.id::text)
   )
   JOIN days d ON h.snapshot->>'startDate'<=to_char(d.day,'YYYY-MM-DD')
    AND h.snapshot->>'endDate'>=to_char(d.day,'YYYY-MM-DD')
    AND h.snapshot->'weekdays' @> to_jsonb(ARRAY[extract(dow from d.day)::int])
   WHERE h."paymentCapturedAt" IS NULL AND h."expiresAt">${now}
    AND NOT EXISTS(SELECT 1 FROM "CampaignBmaHoldDecision" cd WHERE cd."holdId"=h.id AND cd.kind IN ('REJECTED','CANCELLED'))
   GROUP BY z.id,d.day
  )
  SELECT c.zone AS "areaId",to_char(d.day,'YYYY-MM-DD') AS date,c.count,
   GREATEST(0,c.count*36000-COALESCE(e.used,0)-COALESCE(h.used,0))::bigint AS remaining
  FROM count_screens c CROSS JOIN days d
   LEFT JOIN exclusive e ON e.zone=c.zone AND e.day=d.day
   LEFT JOIN holds h ON h.zone=c.zone AND h.day=d.day
  ORDER BY c.zone,d.day`;
 const byArea=new Map<string,{screenCount:number;days:{remainingSlots:number;totalSlots:number}[]}>();
 for(const row of rows){
  const prev=byArea.get(row.areaId)??{screenCount:Number(row.count),days:[]};
  prev.days.push({remainingSlots:Math.floor(Number(row.remaining)/duration),totalSlots:Math.floor(prev.screenCount*usableSecondsPerScreenDay/duration)});
  byArea.set(row.areaId,prev);
 }
 return byArea;
}
