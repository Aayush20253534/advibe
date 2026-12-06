import {PILOT_CITY} from "../../config/pilot-city.js";
import type { Prisma,ScreenPlacement } from "@prisma/client";
import type { z } from "zod";
import { HttpError } from "../../lib/http-error.js";
import type { planningInput } from "./schemas.js";
export async function validatePlanning(tx:Prisma.TransactionClient,planning:z.infer<typeof planningInput>|undefined,placement:ScreenPlacement,production:boolean){
 if(!planning)return;
 if(!["BIKE_REAR","CAR_INTERIOR"].includes(placement))throw new HttpError(422,"PLACEMENT_INVALID","Choose a supported creative format");
 if(!planning.screenIds.length)return;
 const count=await tx.screen.count({where:{id:{in:planning.screenIds},placement,state:"PAIRED",
 location:{state:"PUBLISHED",zone:{state:"PUBLISHED",city:{state:"PUBLISHED",...(production?{slug:PILOT_CITY.slug}:{})}}},
 vehicle:{applications:{some:{state:"APPROVED"}}}}});
 if(count!==planning.screenIds.length)throw new HttpError(422,"PLANNING_SCREEN_INVALID","One or more selected screens are no longer listed for this format");
}
