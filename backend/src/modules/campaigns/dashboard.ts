import {getPilotCity,publishedPilotCity} from "../../config/pilot-city.js";
import { Prisma, type PrismaClient } from "@prisma/client";
import { HttpError } from "../../lib/http-error.js";
import {BMA_PROMOTIONAL_VALUE_PAISE} from "../tokens/account-id.js";
import { campaignResponse } from "./serializer.js";

// Read a consistent, bounded dashboard snapshot. Counts are never derived from preview pages.
export async function dashboardSummary(db: PrismaClient, userId: string, businessId: string) {
  const asOf = new Date();
  const offsetMs = 330 * 60_000; // Asia/Kolkata (UTC+05:30, no daylight saving)
  const dayMs = 86_400_000;
  const today = Math.floor((asOf.getTime() + offsetMs) / dayMs) * dayMs;
  const firstDay = new Date(today - 89 * dayMs - offsetMs);
  return db.$transaction(async tx => {
    // Recheck membership and archived state within the same read snapshot.
    const business = await tx.business.findFirst({where: {id: businessId, archivedAt: null,
      memberships: {some: {userId, revokedAt: null, role: {in: ["OWNER", "MANAGER", "VIEWER"]}}}}, select: {id:true}});
    if (!business) throw new HttpError(404,"NOT_FOUND","Business not found");
    const scope = {ownerBusinessId: businessId};
    const pilot=await getPilotCity(tx);
    const paidBooking={businessId,currency:"INR",state:"PAID",paidAt:{not:null},requiresResolution:false} satisfies Prisma.PaymentOrderWhereInput;
    const activePilotLocation={state:"PUBLISHED",zone:{state:"PUBLISHED",city:publishedPilotCity}} satisfies Prisma.LocationWhereInput;
    const [statuses, readyCreatives, recent, creatives, grouped, formats, publishedLocations, zones,
      activeLocations, paid, refunded, internalBookings] = await Promise.all([
      tx.campaign.groupBy({by:["status"], where:scope, _count:{_all:true}}),
      tx.creative.count({where:{...scope,approval:"APPROVED",asset:{state:"READY"},placement:{in:["BIKE_REAR","CAR_INTERIOR"]}}}),
      tx.campaign.findMany({where:scope,orderBy:[{createdAt:"desc"},{id:"desc"}],take:6,
        include:{creative:{select:{id:true,title:true,placement:true,approval:true,createdAt:true,ownerBusinessId:true,mediaAssetId:true,reviewReason:true}}}}),
      tx.creative.findMany({where:scope,orderBy:[{createdAt:"desc"},{id:"desc"}],take:4,
        select:{id:true,title:true,placement:true,approval:true,createdAt:true,ownerBusinessId:true,mediaAssetId:true,reviewReason:true}}),
      tx.$queryRaw<Array<{day:string;count:number}>>(Prisma.sql`
        SELECT to_char("createdAt" AT TIME ZONE 'Asia/Kolkata', 'YYYY-MM-DD') AS day, COUNT(*)::int AS count
        FROM "Campaign" WHERE "ownerBusinessId" = ${businessId}::uuid AND "createdAt" >= ${firstDay} AND "createdAt" <= ${asOf}
        GROUP BY 1 ORDER BY 1`),
      tx.$queryRaw<Array<{placement:string;count:number}>>(Prisma.sql`
        SELECT lower(cr."placement"::text) AS placement, COUNT(*)::int AS count
        FROM "Campaign" c JOIN "Creative" cr ON c."creativeId" = cr.id AND c."ownerBusinessId" = cr."ownerBusinessId"
        WHERE c."ownerBusinessId" = ${businessId}::uuid AND cr."placement" IN ('BIKE_REAR','CAR_INTERIOR')
        GROUP BY 1 ORDER BY count DESC, placement ASC`),
      tx.location.count({where:activePilotLocation}),
      tx.zone.count({where:{state:"PUBLISHED",city:publishedPilotCity}}),
      tx.location.count({where:{...activePilotLocation,screens:{some:{state:"PAIRED",
        placement:{in:["BIKE_REAR","CAR_INTERIOR"]},credential:{is:{revokedAt:null}},vehicle:{verification:"APPROVED"},
      }}}}),
      tx.paymentOrder.aggregate({where:paidBooking,_sum:{amountPaise:true}}),
      tx.paymentRefund.aggregate({where:{state:"SUCCEEDED",order:paidBooking},_sum:{amountPaise:true}}),
      tx.advertiserTokenRedemption.aggregate({where:{businessId,reversal:{is:null}},
        _sum:{quoteTotalPaise:true,bmaCredits:true}}),
    ]);
    const stateCount = (status: string) => statuses.find(s=>s.status===status)?._count._all ?? 0;
    const byDay = new Map(grouped.map(row=>[row.day,row.count]));
    const activity = Array.from({length:90},(_,i)=>{
      const day=new Date(today-(89-i)*dayMs).toISOString().slice(0,10);
      return {day,count:byDay.get(day)??0};
    });
    const creativeView = (c: typeof creatives[number]) => ({...c,placement:c.placement.toLowerCase(),approval:c.approval.toLowerCase(),createdAt:c.createdAt.toISOString()});
    const totalSpendPaise=(paid._sum.amountPaise??0n)-(refunded._sum.amountPaise??0n)
      +(internalBookings._sum.quoteTotalPaise??0n)
      -(internalBookings._sum.bmaCredits??0n)*BigInt(BMA_PROMOTIONAL_VALUE_PAISE);
    return {
      businessId, asOf:asOf.toISOString(), timezone:"Asia/Kolkata",
      metrics:{campaigns:statuses.reduce((n,s)=>n+s._count._all,0),inReview:stateCount("SUBMITTED"),approved:stateCount("APPROVED"),readyCreatives,
        // We gather playback evidence, not verified human views. Unknown is not zero.
        impressions:null,totalSpendPaise:totalSpendPaise.toString(),activeLocations},
      statusCounts:Object.fromEntries(statuses.map(s=>[s.status.toLowerCase(),s._count._all])),
      activity, topFormats:formats,
      recentCampaigns:recent.map(c=>({...campaignResponse(c),creative:creativeView(c.creative)})),
      recentCreatives:creatives.map(creativeView),
      coverage:{city:pilot?.name??null,publishedLocations,zones},
    };
  },{isolationLevel:Prisma.TransactionIsolationLevel.RepeatableRead});
}
