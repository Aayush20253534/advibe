import {Prisma} from "@prisma/client";
import {Router,type Request,type Response,type NextFunction} from "express";
import type {AppConfig} from "../../config/env.js";
import {serializableTransaction} from "../../db/transaction.js";
import {HttpError} from "../../lib/http-error.js";
import {validateBody} from "../../middleware/validate.js";
import type {AuthDependencies} from "../auth/routes.js";
import {resolvePrincipal,requireRole,requireBusinessMembership} from "../auth/policy.js";
import {admin,mutation} from "../pricing/guard.js";
import {availableBma} from "../tokens/bma-balance.js";
import {assessSlotBmaFunding} from "../tokens/slot-funding.js";
import {INDIA_REGIONS} from "../tokens/india-regions.js";
import {previewInput,slotRateInput,estimateSlots,slotWindow,usableSecondsPerScreenDay} from "./estimate.js";

const safe=(f:(q:Request,s:Response)=>Promise<unknown>)=>(q:Request,s:Response,next:NextFunction)=>{void f(q,s).catch(next);};
const screenWhere={placement:"BIKE_REAR",state:"PAIRED",credential:{is:{revokedAt:null}},
 vehicle:{verification:"APPROVED",applications:{some:{state:"APPROVED"}}}} satisfies Prisma.ScreenWhereInput;
const states:ReadonlyMap<string,string>=new Map(INDIA_REGIONS);
type Area={id:string;name:string;screenCount:number;rates:Record<string,number>};
type City={id:string;name:string;screenCount:number;areas:Area[]};
type State={id:string;name:string;screenCount:number;cities:City[]};
export function createCampaignSlotsRouter(config:AppConfig,{db,settings}:AuthDependencies){
 const router=Router();
 const pilotOnly=config.nodeEnv==="production";
 const visibleCity={state:"PUBLISHED",countryCode:"IN",regionCode:{not:null},...(pilotOnly?{isPilot:true}:{})} satisfies Prisma.CityWhereInput;
 const list=(res:Response,data:unknown)=>res.set("Cache-Control","private, no-store").json({data});
 const advertiser=async(q:Request)=>{const p=await resolvePrincipal(q,db,settings);requireRole(p,"ADVERTISER");return p;};
 const adminMfa=async(q:Request)=>{const p=await admin(q,db,settings);if(!p.mfaVerifiedAt)throw new HttpError(403,"MFA_REQUIRED","Authenticator verification is required for campaign slot rates.");return p;};

 router.get("/campaign-slots/catalogue",safe(async(q,res)=>{
  await advertiser(q);
  if(Object.keys(q.query).length)throw new HttpError(422,"VALIDATION_ERROR","Unsupported query");
  const countArgs={by:["locationId"],where:{...screenWhere,location:{state:"PUBLISHED",zone:{state:"PUBLISHED",city:visibleCity}}},
   _count:{_all:true},orderBy:{locationId:"asc"}} satisfies Prisma.ScreenGroupByArgs;
  const [cities,screenCounts]=await db.$transaction([
   db.city.findMany({where:visibleCity,orderBy:{name:"asc"},take:100,select:{id:true,name:true,regionCode:true,
    zones:{where:{state:"PUBLISHED"},orderBy:{name:"asc"},take:200,select:{id:true,name:true,
     locations:{where:{state:"PUBLISHED"},select:{id:true}},campaignSlotRates:{select:{durationSeconds:true,pricePaise:true}},
    }},
   }}),
   db.screen.groupBy(countArgs),
  ],{isolationLevel:Prisma.TransactionIsolationLevel.RepeatableRead});
  const screenTotals=new Map(screenCounts.map(row=>[row.locationId,row._count._all]));
  const tree=new Map<string,State>();
  for(const c of cities){
   if(!c.regionCode||!states.has(c.regionCode))continue;
   const state=tree.get(c.regionCode)??{id:c.regionCode,name:states.get(c.regionCode)!,screenCount:0,cities:[]};
   const areas=c.zones.map(a=>({id:a.id,name:a.name,screenCount:a.locations.reduce((n,x)=>n+(screenTotals.get(x.id)??0),0),
    rates:Object.fromEntries(a.campaignSlotRates.map(p=>[p.durationSeconds,p.pricePaise]))}));
   const screenCount=areas.reduce((n,a)=>n+a.screenCount,0);
   state.screenCount+=screenCount; state.cities.push({id:c.id,name:c.name,screenCount,areas});tree.set(c.regionCode,state);
  }
  return list(res,{states:[...tree.values()].sort((a,b)=>a.name.localeCompare(b.name)),usableSecondsPerScreenDay,window:slotWindow});
 }));
 router.post("/campaign-slots/preview",validateBody(previewInput),safe(async(q,res)=>{
  const p=await advertiser(q);mutation(q,config,p,settings.secret);
  const input=previewInput.parse(q.body);
  await requireBusinessMembership(db,p,input.businessId);
  const data=await db.$transaction(async tx=>{
   const area=await tx.zone.findFirst({where:{id:input.areaId,state:"PUBLISHED",city:visibleCity},select:{campaignSlotRates:{where:{durationSeconds:input.durationSeconds},select:{pricePaise:true}}}});
   if(!area)throw new HttpError(404,"SLOT_AREA_UNAVAILABLE","That campaign area is not available.");
   if(!area.campaignSlotRates[0])throw new HttpError(409,"SLOT_RATE_UNAVAILABLE","An admin must set the slot price for this area and duration.");
   const count=await tx.screen.count({where:{...screenWhere,location:{state:"PUBLISHED",zoneId:input.areaId}}});
   const estimate=estimateSlots(input,count,area.campaignSlotRates[0].pricePaise);
   const funding=assessSlotBmaFunding(BigInt(estimate.estimatedTotalPaise),await availableBma(tx,p.userId));
   return {...estimate,funding,bookable:false,checkout:{enabled:false,reason:"Slot estimates do not reserve screen time. BMA checkout opens only once shared-slot booking and delivery are enabled."}};
  },{isolationLevel:Prisma.TransactionIsolationLevel.RepeatableRead});
  return list(res,data);
 }));
 router.get("/admin/campaign-slots/rates",safe(async(q,res)=>{
  await adminMfa(q);
  if(Object.keys(q.query).length)throw new HttpError(422,"VALIDATION_ERROR","Unsupported query");
  const rates=await db.campaignSlotRate.findMany({where:{area:{state:"PUBLISHED",city:{state:"PUBLISHED",countryCode:"IN"}}},
   orderBy:[{area:{name:"asc"}},{durationSeconds:"asc"}],take:600});
  return list(res,{rates});
 }));
 router.put("/admin/campaign-slots/rates",validateBody(slotRateInput),safe(async(q,res)=>{
  const p=await adminMfa(q);mutation(q,config,p,settings.secret);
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
