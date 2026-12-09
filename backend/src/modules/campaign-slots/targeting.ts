import {z} from "zod";
import type {Prisma} from "@prisma/client";
import {HttpError} from "../../lib/http-error.js";
import {INDIA_REGIONS} from "../tokens/india-regions.js";

const uuidList=z.array(z.uuid()).min(1).max(1000);
const states=new Set<string>(INDIA_REGIONS.map(([code])=>code));
export const locationTargetInput=z.discriminatedUnion("kind",[
 z.strictObject({kind:z.literal("areas"),ids:uuidList}),
 z.strictObject({kind:z.literal("cities"),ids:uuidList}),
 z.strictObject({kind:z.literal("states"),ids:z.array(z.string().refine(code=>states.has(code))).min(1).max(36)}),
 z.strictObject({kind:z.literal("india")}),
]);
export type LocationTarget=z.infer<typeof locationTargetInput>;
export async function resolveTarget(tx:Prisma.TransactionClient,target:LocationTarget){
 const idList=target.kind==="india"?[]:Array.from(new Set(target.ids.map(x=>target.kind==="states"?x:x.toLowerCase())));
 const city={state:"PUBLISHED",countryCode:"IN",regionCode:{in:[...states]},
  ...(target.kind==="cities"?{id:{in:idList}}:target.kind==="states"?{regionCode:{in:idList}}:{})} satisfies Prisma.CityWhereInput;
 const areas=await tx.zone.findMany({where:{state:"PUBLISHED",city,...(target.kind==="areas"?{id:{in:idList}}:{})},
  orderBy:{id:"asc"},select:{id:true,name:true,populationMin:true,populationMax:true,dailyVisitBenchmark:true,city:{select:{id:true,name:true,regionCode:true}}}});
 const available=new Set(areas.map(a=>target.kind==="areas"?a.id:target.kind==="cities"?a.city.id:a.city.regionCode));
 if(!areas.length||idList.some(id=>!available.has(id)))throw new HttpError(422,"SLOT_AREA_UNAVAILABLE","One or more selected locations have no published campaign areas.");
 return areas;
}
export function targetLabel(target:LocationTarget,areas:Awaited<ReturnType<typeof resolveTarget>>){
 const cities=Array.from(new Set(areas.map(a=>a.city.name)));
 const regions=Array.from(new Set(areas.map(a=>a.city.regionCode)));
 const stateNames=new Map<string,string>(INDIA_REGIONS);
 if(target.kind==="india")return "All India";
 if(target.kind==="states")return regions.map(x=>stateNames.get(x??"")??x).join(", ");
 if(target.kind==="cities")return cities.join(", ");
 return areas.length===1?areas[0]!.name:`${areas.length} selected areas`;
}
