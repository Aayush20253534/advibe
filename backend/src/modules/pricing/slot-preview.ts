import {PILOT_CITY} from "../../config/pilot-city.js";
import { Prisma,type PrismaClient } from "@prisma/client";
import { z } from "zod";
import { HttpError } from "../../lib/http-error.js";
import { atUtc,dateString,uuid } from "./schemas.js";
import { bpsAmount,integerPaise } from "./money.js";
import { selectedServiceDates } from "../reservations/schemas.js";
const date=z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(s=>{const d=atUtc(s);return Number.isFinite(d.getTime())&&dateString(d)===s;});
export const slotPreviewInput=z.strictObject({
 businessId:uuid,screenIds:z.array(uuid).min(1).max(100).refine(a=>new Set(a).size===a.length),
 startDate:date,endDate:date,weekdays:z.array(z.int().min(0).max(6)).min(1).max(7).refine(a=>new Set(a).size===a.length),
 durationSeconds:z.union([z.literal(10),z.literal(15),z.literal(30)]),
 playsPerDay:z.int().min(1).max(8640),
 operatingMinutes:z.int().min(1).max(1440),reservedMinutes:z.int().min(0).max(1440),
 ratePaisePerPlay:z.int().min(0).max(1000000),taxBps:z.int().min(0).max(10000),
}).refine(v=>v.endDate>=v.startDate&&v.reservedMinutes<=v.operatingMinutes,{message:"Invalid scenario window or calendar"});
type Input=z.infer<typeof slotPreviewInput>;
export function slotMath(input:Input,screenDays:number){
 const usableSeconds=(input.operatingMinutes-input.reservedMinutes)*60;
 const requestedSecondsPerScreenDay=input.durationSeconds*input.playsPerDay;
 const maxPlaysPerScreenDay=Math.floor(usableSeconds/input.durationSeconds);
 const subtotal=BigInt(input.playsPerDay)*BigInt(screenDays)*BigInt(input.ratePaisePerPlay);
 const tax=bpsAmount(subtotal,input.taxBps);
 return {capacity:{usableSeconds,requestedSecondsPerScreenDay,maxPlaysPerScreenDay,
  fits:requestedSecondsPerScreenDay<=usableSeconds,
  maxIdenticalCampaigns:Math.floor(usableSeconds/requestedSecondsPerScreenDay)},
  totals:{subtotalPaise:integerPaise(subtotal),taxPaise:integerPaise(tax),totalPaise:integerPaise(subtotal+tax)}};
}
export async function previewSlots(db:PrismaClient,input:Input,userId:string,production:boolean){
 const now=new Date();
 const today=new Date(now.getTime()+330*60000).toISOString().slice(0,10);
 const future=(atUtc(input.startDate).getTime()-atUtc(today).getTime())/86400000;
 if(future<0||future>180)throw new HttpError(422,"CAMPAIGN_DATE_RANGE","Start date must be within 180 days (IST)");
 const dates=selectedServiceDates(atUtc(input.startDate),atUtc(input.endDate),input.weekdays);
 return db.$transaction(async tx=>{
  const member=await tx.businessMembership.findUnique({where:{businessId_userId:{businessId:input.businessId,userId}},include:{business:true}});
  if(!member||member.revokedAt||member.business.archivedAt||!["OWNER","MANAGER"].includes(member.role))
   throw new HttpError(404,"NOT_FOUND","Active business unavailable");
  const screens=await tx.screen.findMany({where:{id:{in:input.screenIds},state:"PAIRED",placement:{in:["BIKE_REAR","CAR_INTERIOR"]},
   location:{state:"PUBLISHED",zone:{state:"PUBLISHED",city:{state:"PUBLISHED",...(production?{slug:PILOT_CITY.slug}:{})}}},
   vehicle:{applications:{some:{state:"APPROVED"}}}},select:{id:true}});
  if(screens.length!==input.screenIds.length)throw new HttpError(422,"SCREEN_UNAVAILABLE","Only listed paired screens at published sites may be planned");
  const occupied=await tx.inventorySlot.findMany({where:{screenId:{in:input.screenIds},serviceDate:{in:dates},
   hold:{OR:[{state:"CONFIRMED"},{state:"HELD",expiresAt:{gt:now}}]}},select:{screenId:true,serviceDate:true}});
  const screenDays=screens.length*dates.length;
  const {capacity,totals}=slotMath(input,screenDays);
  return {model:"hypothetical-shared-slot-preview-v1",bookable:false,asOf:now.toISOString(),timezone:"Asia/Kolkata",
   screenDays,selectedDays:dates.length,screenCount:screens.length,legacyBlockedDays:occupied.length,
   capacity,totals,currency:"INR",scenario:input,
   message:"Hypothetical planning only. Not an approved price, availability guarantee, quotation or reservation."};
 },{isolationLevel:Prisma.TransactionIsolationLevel.RepeatableRead});
}
