import {Prisma,type PrismaClient} from "@prisma/client";
import {z} from "zod";
import {modeledViews,type ReachRange} from "../campaign-slots/potential-reach.js";
import {readVisitBenchmark} from "../geo/schemas.js";
import {campaignBmaCommitted} from "../campaign-slots/checkout-state.js";
import {screenDeliveryStage} from "../campaign-slots/screen-window.js";

function active(now:Date):Prisma.CampaignBmaHoldWhereInput{
 return campaignBmaCommitted(now);
}
export function bmaStageFilter(now:Date,stage:"submitted"|"approved"):Prisma.CampaignWhereInput{
 const review=stage==="approved"?{some:{kind:"APPROVED"}}:{none:{kind:"APPROVED"}};
 return {status:"DRAFT",campaignBmaHolds:{some:{AND:[active(now),{decisions:review}]}}};
}
export function bmaReviewSelection(now:Date){
 return {where:active(now),orderBy:[{createdAt:"desc"},{id:"desc"}],take:1,
  select:{id:true,heldBma:true,expiresAt:true,snapshot:true,paymentCapturedAt:true,screenPlays:{where:{OR:[{state:"delivered"},{confirmedPlays:{gt:0}},{state:"running",leaseExpiresAt:{gt:now}}]},select:{id:true},take:1},decisions:{where:{kind:"APPROVED"},select:{id:true,playbackDurationMs:true},take:1}}} satisfies Prisma.Campaign$campaignBmaHoldsArgs;
}
export function bmaReviewView(holds:Array<{expiresAt:Date;snapshot:unknown;paymentCapturedAt:Date|null;screenPlays:Array<{id:string}>;decisions:Array<{id:string}>}>){
 const hold=holds[0];
 const stage=hold?.paymentCapturedAt&&hold.decisions.length?screenDeliveryStage(hold.snapshot,hold.screenPlays.length>0,new Date()):null;
 return hold?{stage:stage??(hold.decisions.length?"approved_waiting_for_screens" as const:"processing" as const),
  expiresAt:hold.expiresAt.toISOString()}:null;
}

const rowSnapshot=z.object({areaName:z.string(),cityName:z.string(),durationSeconds:z.number().int().positive().max(30),
 estimate:z.object({totalSlots:z.number().int().positive().max(100_000_000)})});
type PaidRowHold={id:string;heldBma:bigint;snapshot:unknown;paymentCapturedAt:Date|null;decisions:Array<{playbackDurationMs:number|null}>};

/** Summarize only active holds selected from the already-authorized campaign page. */
export async function campaignDeliveryRows(db:Pick<PrismaClient,"$queryRaw">,holds:PaidRowHold[]){
 const usable=holds.filter(h=>h.paymentCapturedAt);
 if(!usable.length)return new Map<string,never>();
 const totals=await db.$queryRaw<Array<{holdId:string;legacy:bigint;repeats:bigint;repeatMs:bigint;lastPlayed:Date|null}>>(Prisma.sql`
  SELECT "holdId",COUNT(*) FILTER (WHERE "targetPlays" IS NULL AND state='delivered') AS legacy,
    COALESCE(SUM("confirmedPlays"),0)::bigint AS repeats,
    COALESCE(SUM(CASE WHEN "partialPlayMs" IS NOT NULL AND state='delivered' THEN "partialPlayMs" ELSE "confirmedPlays"*"clipDurationMs" END),0)::bigint AS "repeatMs",
    MAX("deliveredAt") AS "lastPlayed"
  FROM "CampaignSlotPlayback"
  WHERE "holdId" IN (${Prisma.join(usable.map(h=>Prisma.sql`${h.id}::uuid`))})
   AND (state='delivered' OR "confirmedPlays">0)
  GROUP BY "holdId"`);
 const byHold=new Map(totals.map(row=>[row.holdId,row]));
 return new Map(usable.flatMap(hold=>{
  const parsed=rowSnapshot.safeParse(hold.snapshot);
  if(!parsed.success)return [];
  const {areaName,cityName,durationSeconds,estimate}=parsed.data;
  const data=byHold.get(hold.id),unitMs=durationSeconds*1000,bookedSlots=estimate.totalSlots;
  const legacy=Number(data?.legacy??0n),repeatPlays=Number(data?.repeats??0n);
  const oldClip=process.env.CAMPAIGN_SLOT_CONTINUOUS_ENABLED==="true"?hold.decisions[0]?.playbackDurationMs:null;
  const airtimeMs=Math.min(bookedSlots*unitMs,legacy*Math.min(unitMs,oldClip??unitMs)+Number(data?.repeatMs??0n));
  return [[hold.id,{areaName,cityName,durationSeconds,bookedSlots,completedSlots:Math.floor(airtimeMs/unitMs),
   confirmedPlays:legacy+repeatPlays,airtimeMs,paidBma:hold.heldBma.toString(),lastPlayedAt:data?.lastPlayed?.toISOString()??null,
   approved:hold.decisions.length>0}] as const];
 }));
}

const areaSchema=z.object({areaId:z.uuid()});
const areaViewsSelect={id:true,populationMin:true,populationMax:true,dailyVisitBenchmark:true} satisfies Prisma.ZoneSelect;
function viewRange(area:{populationMin:number|null;populationMax:number|null;dailyVisitBenchmark:unknown},airtimeMs:number){
 return modeledViews(area,readVisitBenchmark(area.dailyVisitBenchmark),airtimeMs);
}

/** Campaign list ranges: batch area data after the authorized, cursor-limited delivery read. */
export async function campaignViewsByHold(db:Pick<PrismaClient,"zone">,holds:PaidRowHold[],delivery:ReadonlyMap<string,{airtimeMs:number}>){
 const areaByHold=new Map<string,string>();
 for(const hold of holds){
  if(!delivery.has(hold.id))continue;
  const area=areaSchema.safeParse(hold.snapshot);
  if(area.success)areaByHold.set(hold.id,area.data.areaId);
 }
 if(!areaByHold.size)return new Map<string,ReachRange|null>();
 const areas=await db.zone.findMany({where:{id:{in:[...new Set(areaByHold.values())]}},select:areaViewsSelect});
 const byId=new Map(areas.map(row=>[row.id,row]));
 const views=new Map<string,ReachRange|null>();
 for(const [holdId,areaId] of areaByHold){
  const area=byId.get(areaId),row=delivery.get(holdId);
  if(area&&row)views.set(holdId,viewRange(area,row.airtimeMs));
 }
 return views;
}

/** Business-wide delivered BMA value, matching the campaign table's per-row rounding.
 * The caller has already authorized this business inside the same read transaction.
 */
export async function campaignDeliveryMetrics(tx:Prisma.TransactionClient,businessId:string,now:Date){
 const pageSize=200;
 const {where,orderBy,take,select}=bmaReviewSelection(now);
 const {id,heldBma,snapshot,paymentCapturedAt,decisions}=select;
 const candidate={AND:[where,{paymentCapturedAt:{not:null},
  screenPlays:{some:{OR:[{state:"delivered"},{confirmedPlays:{gt:0}}]}}}]} satisfies Prisma.CampaignBmaHoldWhereInput;
 let after:string|undefined;
 let total=0n;
 const airtimeByArea=new Map<string,number>();
 for(;;){
  const page:Array<{id:string;campaignBmaHolds:PaidRowHold[]}>=await tx.campaign.findMany({
   where:{ownerBusinessId:businessId,...(after?{id:{gt:after}}:{}),campaignBmaHolds:{some:candidate}},
   orderBy:{id:"asc"},take:pageSize,
   select:{id:true,campaignBmaHolds:{where,orderBy,take,select:{id,heldBma,snapshot,paymentCapturedAt,decisions}}},
  });
  const holds=page.flatMap(c=>c.campaignBmaHolds);
  const delivery=await campaignDeliveryRows(tx,holds);
  for(const hold of holds){
   const row=delivery.get(hold.id);
   if(!row)continue;
   const bookedMs=BigInt(row.bookedSlots)*BigInt(row.durationSeconds)*1000n;
   const paidPaise=BigInt(row.paidBma)*100n;
   const usedMs=BigInt(row.airtimeMs);
   total+=(paidPaise*usedMs+bookedMs/2n)/bookedMs;
   const area=areaSchema.safeParse(hold.snapshot);
   if(area.success&&row.airtimeMs>0){
    const {areaId}=area.data;
    airtimeByArea.set(areaId,(airtimeByArea.get(areaId)??0)+row.airtimeMs);
   }
  }
  if(page.length<pageSize)break;
  after=page[page.length-1]!.id;
 }
 const reach:ReachRange={min:0,max:0};
 let hasPopulation=false;
 if(airtimeByArea.size){
  const areas=await tx.zone.findMany({where:{id:{in:[...airtimeByArea.keys()]}},select:areaViewsSelect});
  for(const area of areas){
   const range=viewRange(area,airtimeByArea.get(area.id)??0);
   if(range){reach.min+=range.min;reach.max+=range.max;hasPopulation=true;}
  }
 }
 return {spendPaise:total,reach:hasPopulation?reach:null};
}
