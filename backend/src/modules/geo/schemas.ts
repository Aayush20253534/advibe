import { z } from "zod";
import {INDIA_REGIONS} from "../tokens/india-regions.js";
const regionCode=z.enum(INDIA_REGIONS.map(([code])=>code));
export const uuid=z.uuid();
export const slug=z.string().min(2).max(100).regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);
export const latitude=z.number().finite().min(-90).max(90);
export const longitude=z.number().finite().min(-180).max(180);
export const catalogState=z.enum(["draft","published","archived"]);
export const cityInput=z.strictObject({
  slug,name:z.string().trim().min(1).max(120),countryCode:z.string().regex(/^[A-Z]{2}$/),
  timeZone:z.string().min(3).max(100),regionCode:regionCode.optional(),centerLat:latitude.optional(),centerLng:longitude.optional()
}).refine(v=>(v.centerLat===undefined)===(v.centerLng===undefined),"Enter both map coordinates or leave both blank");
export const geoDeleteInput=z.strictObject({confirmation:slug,expectedAreaIds:z.array(uuid).max(5000)});
export const pilotCityInput=z.strictObject({cityId:uuid});
export const cityUpdate=z.strictObject({
  name:z.string().trim().min(1).max(120).optional(),timeZone:z.string().min(3).max(100).optional(),
  state:catalogState.optional(),regionCode:regionCode.nullable().optional(),centerLat:latitude.nullable().optional(),centerLng:longitude.nullable().optional()
}).refine(v=>Object.keys(v).length>0).refine(v=>
  (v.centerLat===undefined)===(v.centerLng===undefined)&&(v.centerLat===null)===(v.centerLng===null),
  "Enter both map coordinates or leave both blank");
const populationBound=z.int().min(1).max(100_000_000).nullable().optional();
function validPopulationPair({populationMin:min,populationMax:max}:{populationMin?:number|null;populationMax?:number|null}){
 return (min===undefined&&max===undefined)||(min===null&&max===null)||
  (typeof min==="number"&&typeof max==="number"&&min<=max);
}
export const visitBenchmark=z.strictObject({
 min:z.int().min(1).max(100_000_000),max:z.int().min(1).max(100_000_000),
 scope:z.string().trim().min(3).max(120),
 basis:z.string().trim().min(3).max(200),
 source:z.url({protocol:/^https$/}).max(500),
}).refine(v=>v.min<=v.max,"Enter a maximum at least as large as the minimum");
export function readVisitBenchmark(value:unknown){
 const parsed=visitBenchmark.safeParse(value);
 return parsed.success?parsed.data:null;
}
const populationMessage="Enter both population bounds with minimum no greater than maximum, or clear both";
export const zoneInput=z.strictObject({
  cityId:uuid,slug,name:z.string().trim().min(1).max(120),
  centerLat:latitude,centerLng:longitude,radiusMeters:z.int().min(100).max(50000),
  populationMin:populationBound,populationMax:populationBound
}).refine(validPopulationPair,populationMessage);
export const zoneUpdate=z.strictObject({
  name:z.string().trim().min(1).max(120).optional(),centerLat:latitude.optional(),
  centerLng:longitude.optional(),radiusMeters:z.int().min(100).max(50000).optional(),
  studioEnabled:z.boolean().optional(),state:catalogState.optional(),
  populationMin:populationBound,populationMax:populationBound,dailyVisitBenchmark:visitBenchmark.nullable().optional()
}).refine(v=>Object.keys(v).length>0).refine(validPopulationPair,populationMessage);
export const locationInput=z.strictObject({
  zoneId:uuid,slug,name:z.string().trim().min(1).max(160),lat:latitude,lng:longitude
});
export const locationUpdate=z.strictObject({
  name:z.string().trim().min(1).max(160).optional(),lat:latitude.optional(),
  lng:longitude.optional(),state:catalogState.optional()
}).refine(v=>Object.keys(v).length>0);
export const screenLocationInput=z.strictObject({locationId:uuid.nullable()});
export function validTimeZone(value:string):boolean{
  try{return new Intl.DateTimeFormat("en-US",{timeZone:value}).resolvedOptions().timeZone.length>0;}
  catch{return false;}
}
export function metersBetween(latA:number,lngA:number,latB:number,lngB:number):number{
  const rad=Math.PI/180;const a1=latA*rad,a2=latB*rad;
  let dl=(lngB-lngA)*rad;
  if(dl>Math.PI)dl-=2*Math.PI;if(dl< -Math.PI)dl+=2*Math.PI;
  const h=Math.sin((latB-latA)*rad/2)**2+
    Math.cos(a1)*Math.cos(a2)*Math.sin(dl/2)**2;
  return 12742000*Math.asin(Math.sqrt(Math.min(1,Math.max(0,h))));
}
