import {Prisma,type PrismaClient} from "@prisma/client";
const indiaDay=(now:Date)=>new Date(+now+330*60_000).toISOString().slice(0,10);

const dayMs=86_400_000;
export const fullDayPaise=50_000;
export const fullDayAirtimeMs=36_000_000;
export function estimateScreenDay(rawMs:bigint){
 const cap=BigInt(fullDayAirtimeMs);
 const airtimeMs=rawMs<=0n?0n:rawMs>=cap?cap:rawMs;
 const amountPaise=(airtimeMs*BigInt(fullDayPaise)+cap/2n)/cap;
 return {airtimeMs:Number(airtimeMs),amountPaise:Number(amountPaise)};
}

type ScreenDay={day:string;airtimeMs:bigint};

/** Read-only playback earnings. Uses driver-bound receipts, not hours logged in,
 * idle time, or anonymous legacy receipts. Does not accrue a ledger credit.
 */
export async function driverPlaybackEarnings(db:Pick<PrismaClient,"$queryRaw">,driverId:string,now=new Date()){
 const today=indiaDay(now),first=indiaDay(new Date(+now-29*dayMs));
 const starts=new Date(first+"T00:00:00+05:30");
 const perScreen=await db.$queryRaw<ScreenDay[]>(Prisma.sql`
 WITH confirmed AS (
  SELECT p."istDay" AS day,'phone:'||p."deviceId"::text AS screen,
   LEAST(
    GREATEST(0, floor(extract(epoch FROM (p."slotUntil"-p."startedAt"))*1000)::bigint),
    CASE WHEN p."targetPlays" IS NULL AND p.state='delivered'
     THEN GREATEST(0,COALESCE(p."legacyClipDurationMs",a."playbackDurationMs",0))::bigint
     WHEN p."partialPlayMs" IS NOT NULL AND p.state='delivered' THEN p."partialPlayMs"::bigint
     WHEN p."targetPlays" IS NOT NULL
     THEN GREATEST(0,LEAST(p."confirmedPlays",p."targetPlays"))::bigint*GREATEST(0,COALESCE(p."clipDurationMs",0))::bigint
     ELSE 0::bigint END
   ) AS "airtimeMs"
  FROM "CampaignSlotPlayback" p
  LEFT JOIN "CampaignBmaHoldDecision" a ON a."holdId"=p."holdId" AND a.kind='APPROVED'
  WHERE p."driverUserId"=${driverId}::uuid AND p."istDay" BETWEEN ${first} AND ${today}
   AND p."deliveredAt" IS NOT NULL AND p."deliveredAt"<=${now} AND (p.state='delivered' OR p."confirmedPlays">0)
  UNION ALL
  SELECT to_char(p."playedAt" AT TIME ZONE 'Asia/Kolkata','YYYY-MM-DD') AS day,'screen:'||p."screenId"::text,
   p."durationMs"::bigint
  FROM "GpsConsent" g JOIN "TripSession" t ON t."consentGrantId"=g.id JOIN "PlaybackProof" p ON p."tripId"=t.id
  WHERE g."driverUserId"=${driverId}::uuid AND p."playedAt">=${starts} AND p."playedAt"<=${now} AND p."durationMs">0
 )
 SELECT day,SUM("airtimeMs")::bigint AS "airtimeMs" FROM confirmed WHERE "airtimeMs">0 GROUP BY day,screen ORDER BY day DESC`);
 const rows=new Map([[today,{day:today,airtimeMs:0,amountPaise:0,screens:0}]]);
 for(const row of perScreen){
  const day=rows.get(row.day)??{day:row.day,airtimeMs:0,amountPaise:0,screens:0};
  const screen=estimateScreenDay(row.airtimeMs);
  day.airtimeMs+=screen.airtimeMs;day.amountPaise+=screen.amountPaise;day.screens++;
  rows.set(row.day,day);
 }
 const days=[...rows.values()].sort((a,b)=>b.day.localeCompare(a.day));
 return {timeZone:"Asia/Kolkata",today,first,fullDayPaise,fullDayAirtimeMs,asOf:now.toISOString(),
  thirtyDayPaise:days.reduce((sum,day)=>sum+day.amountPaise,0),days};
}
