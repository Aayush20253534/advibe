import {bmaReviewSelection,bmaReviewView,bmaStageFilter,campaignDeliveryMetrics} from "./bma-review.js";
import {getPilotCity,publishedPilotCity} from "../../config/pilot-city.js";
import { Prisma, type PrismaClient } from "@prisma/client";
import { HttpError } from "../../lib/http-error.js";
import {BMA_PROMOTIONAL_VALUE_PAISE} from "../tokens/account-id.js";
import { campaignResponse } from "./serializer.js";

// Read a consistent, bounded dashboard snapshot. Counts are never derived from preview pages.
export async function dashboardSummary(db: PrismaClient, userId: string, businessId: string,
  onDegraded: (section:"spend"|"coverage"|"deliveredSpend", code:string)=>void = ()=>{}) {
  const asOf = new Date();
  const offsetMs = 330 * 60_000; // Asia/Kolkata (UTC+05:30, no daylight saving)
  const dayMs = 86_400_000;
  const today = Math.floor((asOf.getTime() + offsetMs) / dayMs) * dayMs;
  const firstDay = new Date(today - 89 * dayMs - offsetMs);
  const withinBusiness=<T>(read:(tx:Prisma.TransactionClient)=>Promise<T>)=>db.$transaction(async tx=>{
    const business=await tx.business.findFirst({where:{id:businessId,archivedAt:null,
      memberships:{some:{userId,revokedAt:null,role:{in:["OWNER","MANAGER","VIEWER"]}}}},select:{id:true}});
    if(!business)throw new HttpError(404,"NOT_FOUND","Business not found");
    return read(tx);
  },{isolationLevel:Prisma.TransactionIsolationLevel.RepeatableRead,maxWait:2500,timeout:7500});
  // Prisma serializes work on the same interactive transaction connection. Keep the
  // independent report sections on separate short snapshots so a slow auxiliary
  // query cannot discard core campaign records or their counts.
  async function optional<T>(section:"spend"|"coverage"|"deliveredSpend",read:(tx:Prisma.TransactionClient)=>Promise<T>){
    try{return await withinBusiness(read);}
    catch(error){
      if(error instanceof HttpError)throw error;
      onDegraded(section,error instanceof Prisma.PrismaClientKnownRequestError?error.code:"UNKNOWN");
      return null;
    }
  }
  const scope={ownerBusinessId:businessId};
  const [core,coverage,deliveredSpend,spend]=await Promise.all([
   withinBusiness(async tx=>{
    const [statuses,readyCreatives,recent,creatives,grouped,formats,slotProcessing,slotApproved]=await Promise.all([
      tx.campaign.groupBy({by:["status"], where:scope, _count:{_all:true}}),
      tx.creative.count({where:{...scope,approval:"APPROVED",asset:{state:"READY"},placement:{in:["BIKE_REAR","CAR_INTERIOR"]}}}),
      tx.campaign.findMany({where:scope,orderBy:[{createdAt:"desc"},{id:"desc"}],take:6,
        include:{creative:{select:{id:true,title:true,placement:true,approval:true,createdAt:true,ownerBusinessId:true,mediaAssetId:true,reviewReason:true}},campaignBmaHolds:bmaReviewSelection(asOf)}}),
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
      tx.campaign.count({where:{AND:[scope,bmaStageFilter(asOf,"submitted")]}}),
      tx.campaign.count({where:{AND:[scope,bmaStageFilter(asOf,"approved")]}}),
    ]);
    return {statuses,readyCreatives,recent,creatives,grouped,formats,slotProcessing,slotApproved};
   }),
   optional("coverage",async tx=>{
    const activePilotLocation={state:"PUBLISHED",zone:{state:"PUBLISHED",city:publishedPilotCity}} satisfies Prisma.LocationWhereInput;
    const [pilot,publishedLocations,zones,activeLocations]=await Promise.all([
      getPilotCity(tx),tx.location.count({where:activePilotLocation}),
      tx.zone.count({where:{state:"PUBLISHED",city:publishedPilotCity}}),
      tx.location.count({where:{...activePilotLocation,screens:{some:{state:"PAIRED",
        placement:{in:["BIKE_REAR","CAR_INTERIOR"]},credential:{is:{revokedAt:null}},vehicle:{verification:"APPROVED"},
      }}}}),
    ]);
    return {city:pilot?.name??null,publishedLocations,zones,activeLocations};
   }),
   optional("deliveredSpend",tx=>campaignDeliveryMetrics(tx,businessId,asOf)),
   optional("spend",async tx=>{
    const paidBooking={businessId,currency:"INR",state:"PAID",paidAt:{not:null},requiresResolution:false} satisfies Prisma.PaymentOrderWhereInput;
    const [paid,refunded,internalBookings]=await Promise.all([
      tx.paymentOrder.aggregate({where:paidBooking,_sum:{amountPaise:true}}),
      tx.paymentRefund.aggregate({where:{state:"SUCCEEDED",order:paidBooking},_sum:{amountPaise:true}}),
      tx.advertiserTokenRedemption.aggregate({where:{businessId,reversal:{is:null}},_sum:{quoteTotalPaise:true,bmaCredits:true}}),
    ]);
    return (paid._sum.amountPaise??0n)-(refunded._sum.amountPaise??0n)
      +(internalBookings._sum.quoteTotalPaise??0n)
      -(internalBookings._sum.bmaCredits??0n)*BigInt(BMA_PROMOTIONAL_VALUE_PAISE);
   }),
  ]);
  const {statuses,readyCreatives,recent,creatives,grouped,formats,slotProcessing,slotApproved}=core;
    const stateCount = (status: string) => statuses.find(s=>s.status===status)?._count._all ?? 0;
    const byDay = new Map(grouped.map(row=>[row.day,row.count]));
    const activity = Array.from({length:90},(_,i)=>{
      const day=new Date(today-(89-i)*dayMs).toISOString().slice(0,10);
      return {day,count:byDay.get(day)??0};
    });
    const creativeView = (c: typeof creatives[number]) => ({...c,placement:c.placement.toLowerCase(),approval:c.approval.toLowerCase(),createdAt:c.createdAt.toISOString()});
    return {
      businessId, asOf:asOf.toISOString(), timezone:"Asia/Kolkata",
      metrics:{campaigns:statuses.reduce((n,s)=>n+s._count._all,0),inReview:stateCount("SUBMITTED")+slotProcessing,approved:stateCount("APPROVED")+slotApproved,readyCreatives,
        // We gather playback evidence, not verified human views. Unknown is not zero.
        impressions:null,totalSpendPaise:spend?.toString()??null,bmaDeliveredSpendPaise:deliveredSpend?.spendPaise.toString()??null,potentialReach:deliveredSpend?.reach??null,activeLocations:coverage?.activeLocations??null},
      statusCounts:{...Object.fromEntries(statuses.map(s=>[s.status.toLowerCase(),s._count._all])),
       draft:Math.max(0,stateCount("DRAFT")-slotProcessing-slotApproved),submitted:stateCount("SUBMITTED")+slotProcessing,approved:stateCount("APPROVED")+slotApproved},
      activity, topFormats:formats,
      recentCampaigns:recent.map(c=>({...campaignResponse(c),bmaReview:bmaReviewView(c.campaignBmaHolds),creative:c.creative?creativeView(c.creative):null})),
      recentCreatives:creatives.map(creativeView),
      coverage:coverage?{city:coverage.city,publishedLocations:coverage.publishedLocations,zones:coverage.zones}:null,
      unavailable:[...(coverage?[]:["coverage"]),...(spend!==null?[]:["spend"]),...(deliveredSpend!==null?[]:["deliveredSpend"])],
    };
}
