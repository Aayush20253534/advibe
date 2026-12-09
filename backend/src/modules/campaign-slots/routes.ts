import {Prisma} from "@prisma/client";
import {Router,type Request,type Response,type NextFunction} from "express";
import type {AppConfig} from "../../config/env.js";
import {serializableTransaction} from "../../db/transaction.js";
import {HttpError} from "../../lib/http-error.js";
import {validateBody} from "../../middleware/validate.js";
import type {AuthDependencies} from "../auth/routes.js";
import {resolvePrincipal,requireRole,requireBusinessMembership} from "../auth/policy.js";
import {admin,mutation,requirePricingMfa} from "../pricing/guard.js";
import {availableBma} from "../tokens/bma-balance.js";
import {assessSlotBmaFunding} from "../tokens/slot-funding.js";
import {atUtc} from "../pricing/schemas.js";
import {availabilityForDates,availabilityInput,estimateWithAvailability,publishedSlotArea,slotCityWhere,slotScreenWhere} from "./availability.js";
import {INDIA_REGIONS} from "../tokens/india-regions.js";
import {liveCampaignPhoneEnabled} from "./phone-delivery.js";
import {readVisitBenchmark} from "../geo/schemas.js";
import {modeledViews,type ReachRange} from "./potential-reach.js";
import {pooledEstimate} from "./pooled-estimate.js";
import {previewInput,slotRateInput,slotWindow,usableSecondsPerScreenDay} from "./estimate.js";

const safe=(f:(q:Request,s:Response)=>Promise<unknown>)=>(q:Request,s:Response,next:NextFunction)=>{void f(q,s).catch(next);};
const states:ReadonlyMap<string,string>=new Map(INDIA_REGIONS);
type Area={id:string;name:string;screenCount:number;screenBasis:"paired";population:ReachRange|null;dailyVisitBenchmark:ReturnType<typeof readVisitBenchmark>;rates:Record<string,number>};
type City={id:string;name:string;screenCount:number;areas:Area[]};
type State={id:string;name:string;screenCount:number;cities:City[]};
async function ownerPhone(db:Pick<Prisma.TransactionClient,"business"|"phonePilotDevice">,userId:string,areaId?:string){
 if(!liveCampaignPhoneEnabled())return null;
 const businesses=await db.business.findMany({where:{ownerUserId:userId,archivedAt:null},select:{id:true}});
 return db.phonePilotDevice.findFirst({where:{singleton:1,businessId:{in:businesses.map(b=>b.id)},removedAt:null,tokenHash:{not:null},
  areaId:areaId??{not:null}},select:{businessId:true,areaId:true}});
}
export function createCampaignSlotsRouter(config:AppConfig,{db,settings}:AuthDependencies){
 const router=Router();
 const visibleCity=slotCityWhere;
 const list=(res:Response,data:unknown)=>res.set("Cache-Control","private, no-store").json({data});
 const advertiser=async(q:Request)=>{const p=await resolvePrincipal(q,db,settings);requireRole(p,"ADVERTISER");return p;};

 router.get("/campaign-slots/catalogue",safe(async(q,res)=>{
  const p=await advertiser(q);
  if(Object.keys(q.query).length)throw new HttpError(422,"VALIDATION_ERROR","Unsupported query");
  const countArgs={by:["locationId"],where:{...slotScreenWhere,location:{state:"PUBLISHED",zone:{state:"PUBLISHED",city:visibleCity}}},
   _count:{_all:true},orderBy:{locationId:"asc"}} satisfies Prisma.ScreenGroupByArgs;
  const [cities,screenCounts]=await db.$transaction([
   db.city.findMany({where:visibleCity,orderBy:{name:"asc"},select:{id:true,name:true,regionCode:true,
    zones:{where:{state:"PUBLISHED"},orderBy:{name:"asc"},select:{id:true,name:true,populationMin:true,populationMax:true,dailyVisitBenchmark:true,
     locations:{where:{state:"PUBLISHED"},select:{id:true}},campaignSlotRates:{select:{durationSeconds:true,pricePaise:true}},
    }},
   }}),
   db.screen.groupBy(countArgs),
  ],{isolationLevel:Prisma.TransactionIsolationLevel.RepeatableRead});
  const ownPhone=await ownerPhone(db,p.userId);
  const privateCount=ownPhone?await db.phonePilotDevice.count({where:{businessId:ownPhone.businessId,areaId:ownPhone.areaId,removedAt:null,tokenHash:{not:null}}}):0;
  const screenTotals=new Map(screenCounts.map(row=>[row.locationId,row._count._all]));
  const tree=new Map<string,State>();
  for(const c of cities){
   if(!c.regionCode||!states.has(c.regionCode))continue;
   const state=tree.get(c.regionCode)??{id:c.regionCode,name:states.get(c.regionCode)!,screenCount:0,cities:[]};
   const areas=c.zones.map(a=>{
    const paired=ownPhone?.areaId===a.id?privateCount:a.locations.reduce((n,x)=>n+(screenTotals.get(x.id)??0),0);
    return {id:a.id,name:a.name,screenCount:paired,screenBasis:"paired" as const,
     dailyVisitBenchmark:readVisitBenchmark(a.dailyVisitBenchmark),
     population:a.populationMin!==null&&a.populationMax!==null?{min:a.populationMin,max:a.populationMax}:null,
     rates:paired===0?{}:Object.fromEntries(a.campaignSlotRates.map(p=>[p.durationSeconds,p.pricePaise]))};
   });
   const screenCount=areas.reduce((n,a)=>n+a.screenCount,0);
   state.screenCount+=screenCount; state.cities.push({id:c.id,name:c.name,screenCount,areas});tree.set(c.regionCode,state);
  }
  return list(res,{states:[...tree.values()].sort((a,b)=>a.name.localeCompare(b.name)),usableSecondsPerScreenDay,window:slotWindow});
 }));
 router.get("/campaign-slots/availability",safe(async(q,res)=>{
  const p=await advertiser(q),input=availabilityInput.safeParse(q.query);
  if(!input.success)throw new HttpError(422,"VALIDATION_ERROR","Select a valid area, date, and slot duration.");
  const {areaId,date,durationSeconds}=input.data;
  const result=await db.$transaction(async tx=>{
   const member=await tx.businessMembership.findFirst({where:{userId:p.userId,revokedAt:null,business:{archivedAt:null}},select:{id:true}});
   if(!member)throw new HttpError(404,"NOT_FOUND","Active business unavailable.");
   const ownPhone=await ownerPhone(tx,p.userId,areaId);
   return (await availabilityForDates(tx,areaId,[atUtc(date)],durationSeconds,new Date(),ownPhone?.businessId)).days[0]!;
  },{isolationLevel:Prisma.TransactionIsolationLevel.RepeatableRead});
  return list(res,result);
 }));
 router.post("/campaign-slots/preview",validateBody(previewInput),safe(async(q,res)=>{
  const p=await advertiser(q);mutation(q,config,p,settings.secret);
  const input=previewInput.parse(q.body);
  await requireBusinessMembership(db,p,input.businessId);
  const readEstimate=()=>db.$transaction(async tx=>{
   const member=await tx.businessMembership.findUnique({where:{businessId_userId:{businessId:input.businessId,userId:p.userId}},
    select:{revokedAt:true,business:{select:{archivedAt:true}}}});
   if(!member||member.revokedAt||member.business.archivedAt)throw new HttpError(404,"NOT_FOUND","Active business unavailable.");
   if(input.target)return pooledEstimate(tx,input,new Date());
   const area=await tx.zone.findFirst({where:publishedSlotArea(input.areaId!),
    select:{populationMin:true,populationMax:true,dailyVisitBenchmark:true,campaignSlotRates:{where:{durationSeconds:input.durationSeconds},select:{pricePaise:true}}}});
   if(!area)throw new HttpError(404,"SLOT_AREA_UNAVAILABLE","That campaign area is not available.");
   const result=await estimateWithAvailability(tx,input,area.campaignSlotRates[0]?.pricePaise??0,new Date());
   return {...result,potentialReach:modeledViews(area,readVisitBenchmark(area.dailyVisitBenchmark),result.estimate.totalSlots*input.durationSeconds*1000)};
  },{isolationLevel:Prisma.TransactionIsolationLevel.RepeatableRead,maxWait:3_000,timeout:8_000});
  const isTransient=(error:unknown)=>error instanceof Prisma.PrismaClientKnownRequestError&&["P1001","P1002","P1017","P2024","P2028","P2034"].includes(error.code);
  const result=await readEstimate().catch(async error=>{
   if(!isTransient(error))throw error;
   try{return await readEstimate();}
   catch(retryError){
    if(!isTransient(retryError))throw retryError;
    throw new HttpError(503,"SLOT_ESTIMATE_RETRY","Live slot pricing is temporarily unavailable. Refresh the estimate in a moment.");
   }
  });
  const {estimate,days,potentialReach:reach}=result;
  // The balance is informational here. Checkout still rechecks the wallet
  // itself against the latest estimate before any hold can be placed.
  const funding=await availableBma(db,p.userId)
   .then(balance=>assessSlotBmaFunding(BigInt(estimate.estimatedTotalPaise),balance))
   .catch(()=>null);
  const data={...estimate,funding,potentialReach:reach,availability:days,...("areaAllocations" in result?{areaAllocations:result.areaAllocations,selectedCount:result.selectedCount,bookedCount:result.bookedCount}:{}),bookable:false,checkout:{enabled:false,
    reason:"onlyPrivate" in result&&!result.onlyPrivate?"This scope supports planning and a temporary promotional hold only. Paid fleet playback is not enabled.":"Slot estimates show pooled capacity; checkout confirms whether paid playback is available."}};
  return list(res,data);
 }));
 router.get("/admin/campaign-slots/rates",safe(async(q,res)=>{
  await admin(q,db,settings);
  if(Object.keys(q.query).length)throw new HttpError(422,"VALIDATION_ERROR","Unsupported query");
  const rates=await db.campaignSlotRate.findMany({where:{area:{state:"PUBLISHED",city:{state:"PUBLISHED",countryCode:"IN"}}},
   orderBy:[{area:{name:"asc"}},{durationSeconds:"asc"}],take:600});
  return list(res,{rates});
 }));
 router.put("/admin/campaign-slots/rates",validateBody(slotRateInput),safe(async(q,res)=>{
  const p=await admin(q,db,settings);requirePricingMfa(p);mutation(q,config,p,settings.secret);
  const input=slotRateInput.parse(q.body);
  const rate=await serializableTransaction(db,async tx=>{
   const area=await tx.zone.findFirst({where:{id:input.areaId,state:"PUBLISHED",city:{state:"PUBLISHED",countryCode:"IN"}},select:{id:true}});
   if(!area)throw new HttpError(409,"SLOT_AREA_UNAVAILABLE","Publish the area and city before setting a rate.");
   const old=await tx.campaignSlotRate.findMany({where:{areaId:area.id}});
   if(old.some(rate=>(rate.durationSeconds<input.durationSeconds&&rate.pricePaise<input.pricePaise)||
    (rate.durationSeconds>input.durationSeconds&&rate.pricePaise>input.pricePaise)))
    throw new HttpError(409,"SLOT_RATE_ORDER","A longer slot cannot cost more per play than a shorter slot.");
   const id={areaId:area.id,durationSeconds:input.durationSeconds};
   const prior=old.find(rate=>rate.durationSeconds===input.durationSeconds);
   if(prior?.pricePaise===input.pricePaise)return prior;
   const next=await tx.campaignSlotRate.upsert({where:{areaId_durationSeconds:id},update:{pricePaise:input.pricePaise},create:{...id,pricePaise:input.pricePaise}});
   await tx.auditEvent.create({data:{actorUserId:p.userId,action:"pricing.campaign_slot_rate_updated",resourceType:"zone",resourceId:area.id,
    metadata:{durationSeconds:input.durationSeconds,previousPricePaise:prior?.pricePaise??null,pricePaise:input.pricePaise}}});
   return next;
  });
  return list(res,rate);
 }));
 return router;
}
