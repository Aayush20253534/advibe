import type { Prisma,ScreenPlacement } from "@prisma/client";
import type { z } from "zod";
import { HttpError } from "../../lib/http-error.js";
import {resolveTarget} from "../campaign-slots/targeting.js";
import {liveCampaignPhoneEnabled} from "../campaign-slots/phone-delivery.js";
import {lockSavedGeography} from "../geo/deletion.js";
import type { planningInput } from "./schemas.js";
export async function validatePlanning(tx:Prisma.TransactionClient,planning:z.infer<typeof planningInput>|undefined,placement:ScreenPlacement,production:boolean,privateOwnerBusinessId?:string){
 if(!planning)return;
 if(!["BIKE_REAR","CAR_INTERIOR"].includes(placement))throw new HttpError(422,"PLACEMENT_INVALID","Choose a supported creative format");
 if(planning.slotSelection){
  if(!planning.slotDurationSeconds||planning.screenIds.length)
   throw new HttpError(422,"SLOT_PLAN_INVALID","Choose a slot duration and an area for a shared-slot plan.");
  // The public pilot remains restricted. The owner of the paired private
  // setup can save the exact same area shown by their slot estimates.
  if(planning.slotSelection.target){
   const selected=await resolveTarget(tx,planning.slotSelection.target);
   await lockSavedGeography(tx,selected.map(area=>area.id));
  }else{
  const privateArea=production&&placement==="BIKE_REAR"&&privateOwnerBusinessId&&liveCampaignPhoneEnabled()?
   await tx.phonePilotDevice.findFirst({where:{singleton:1,businessId:privateOwnerBusinessId,
    areaId:planning.slotSelection.areaId,removedAt:null,tokenHash:{not:null},
    area:{state:"PUBLISHED",city:{slug:"prayagraj",state:"PUBLISHED",countryCode:"IN",regionCode:{not:null}}}},
    select:{id:true}}):null;
  const area=await tx.zone.findFirst({where:{id:planning.slotSelection.areaId,state:"PUBLISHED",
   city:{state:"PUBLISHED",countryCode:"IN",regionCode:{not:null},...(production&&!privateArea?{isPilot:true}:{})}},select:{id:true}});
  if(!area)throw new HttpError(422,"SLOT_AREA_UNAVAILABLE","Choose a published campaign area.");
  await lockSavedGeography(tx,[area.id]);
  }
  const {mode,value}=planning.slotSelection;
  if((mode==="daily"&&value<25_000)||(mode==="weekly"&&value<175_000))
   throw new HttpError(422,"SLOT_BUDGET_MINIMUM","Budget must be at least ₹250 per day or ₹1,750 per week.");
 }
 if(!planning.screenIds.length)return;
 const count=await tx.screen.count({where:{id:{in:planning.screenIds},placement,state:"PAIRED",
 location:{state:"PUBLISHED",zone:{state:"PUBLISHED",city:{state:"PUBLISHED",...(production?{isPilot:true}:{})}}},
 vehicle:{applications:{some:{state:"APPROVED"}}}}});
 if(count!==planning.screenIds.length)throw new HttpError(422,"PLANNING_SCREEN_INVALID","One or more selected screens are no longer listed for this format");
}
