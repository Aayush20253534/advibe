import {createHash} from "node:crypto";
import type {Prisma} from "@prisma/client";
import {getPilotCity} from "../../config/pilot-city.js";
import {z} from "zod";
import {HttpError} from "../../lib/http-error.js";

const variant=z.strictObject({
 id:z.string().regex(/^[a-z0-9][a-z0-9-]{0,47}$/),
 productId:z.enum(["cups","water","napkins","sugar","shirts","cartons"]),
 label:z.string().trim().min(1).max(80),
 minQuantity:z.number().int().min(1000).max(100_000),
 maxQuantity:z.number().int().min(1).max(100_000),
 unitPaise:z.number().int().min(1).max(100_000_000),
}).refine(v=>v.maxQuantity>=v.minQuantity);
const catalogue=z.strictObject({
 version:z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/),
 variants:z.array(variant).min(1).max(100),
}).refine(c=>new Set(c.variants.map(v=>v.id)).size===c.variants.length);

const planningCatalogue=catalogue.parse({version:"planning-v1",variants:[
 {id:"paper-cups",productId:"cups",label:"Paper cups",unitPaise:350},
 {id:"water-bottles",productId:"water",label:"Water bottles",unitPaise:1200},
 {id:"printed-napkins",productId:"napkins",label:"Printed napkins",unitPaise:225},
 {id:"sugar-sachets",productId:"sugar",label:"Sugar sachets",unitPaise:150},
 {id:"printed-t-shirts",productId:"shirts",label:"Printed T-shirts",unitPaise:17500},
 {id:"printed-cartons",productId:"cartons",label:"Printed cartons",unitPaise:900},
].map(item=>({...item,minQuantity:1000,maxQuantity:100_000}))});

export function configuredStudio(env:NodeJS.ProcessEnv=process.env){
 if(env.STUDIO_MERCHANDISE_ESTIMATES_ENABLED!=="false"&&!env.STUDIO_MERCHANDISE_CATALOGUE&&
   (env.STUDIO_MERCHANDISE_ESTIMATES_ENABLED===undefined||env.STUDIO_MERCHANDISE_ESTIMATES_ENABLED==="true"))
  return {...planningCatalogue,requestsEnabled:env.STUDIO_MERCHANDISE_REQUESTS_ENABLED!=="false",placeholderPricing:true};
 if(env.STUDIO_MERCHANDISE_ESTIMATES_ENABLED!=="true"||
  !env.STUDIO_MERCHANDISE_CATALOGUE||env.STUDIO_MERCHANDISE_CATALOGUE.length>30_000)return null;
 try{
  const result=catalogue.safeParse(JSON.parse(env.STUDIO_MERCHANDISE_CATALOGUE));
  return result.success?{...result.data,placeholderPricing:false,requestsEnabled:env.STUDIO_MERCHANDISE_REQUESTS_ENABLED==="true"}:null;
 }catch{return null;}
}
export type StudioCatalogue=NonNullable<ReturnType<typeof configuredStudio>>;

export const estimateInput=z.strictObject({
 variantId:z.string().regex(/^[a-z0-9][a-z0-9-]{0,47}$/),
 quantity:z.number().int().min(1000).max(100_000),
 cityId:z.uuid().optional(),
 areaIds:z.array(z.uuid()).min(1).max(8).optional(),
 // Older clients may submit names only; they must exactly match published pilot zones.
 areaNames:z.array(z.string().trim().min(2).max(64).regex(/^[\p{L}\p{M}\p{N} .&'’-]+$/u)).min(1).max(8).optional(),
});
export const requestInput=estimateInput.extend({
 fingerprint:z.string().regex(/^[a-f0-9]{64}$/),
 designName:z.string().trim().min(1).max(80).optional(),
});

export type StudioDistribution={id:string;slug:string;name:string;zones:Array<{id:string;name:string}>};
export async function resolveStudioDistribution(db:Prisma.TransactionClient,input:z.infer<typeof estimateInput>):Promise<StudioDistribution>{
 if((input.cityId||input.areaIds)&&input.areaNames)
  throw new HttpError(422,"STUDIO_AREAS_REQUIRED","Use either published area selections or legacy pilot area names");
 if(input.cityId&&input.areaIds){
  const ids=input.areaIds.map(id=>id.toLowerCase());
  if(new Set(ids).size!==ids.length)
   throw new HttpError(422,"STUDIO_AREAS_DUPLICATE","Each distribution area must be distinct");
  const city=await db.city.findFirst({where:{id:input.cityId,state:"PUBLISHED"},select:{id:true,slug:true,name:true,
   zones:{where:{state:"PUBLISHED",studioEnabled:true,id:{in:ids}},select:{id:true,name:true}}}});
  if(!city||city.zones.length!==ids.length)
   throw new HttpError(409,"STUDIO_AREAS_UNAVAILABLE","Some selected areas are no longer available in this city. Refresh the distribution list.");
  const zones=ids.map(id=>city.zones.find(zone=>zone.id===id)!);
  return {...city,zones};
 }
 if(input.areaNames&&!input.areaIds&&!input.cityId){
  const city=await getPilotCity(db);
  if(!city)throw new HttpError(409,"STUDIO_AREAS_UNAVAILABLE","No published pilot city is available");
  const names=input.areaNames.map(name=>name.normalize("NFKC").replace(/ +/g," ").trim());
  if(new Set(names.map(name=>name.toLocaleLowerCase("en-IN"))).size!==names.length)
   throw new HttpError(422,"STUDIO_AREAS_DUPLICATE","Each distribution area must be distinct");
  const zones=await db.zone.findMany({where:{cityId:city.id,state:"PUBLISHED",studioEnabled:true,city:{state:"PUBLISHED"},
   OR:names.map(name=>({name:{equals:name,mode:"insensitive"}}))},select:{id:true,name:true}});
  const selected=names.map(name=>zones.filter(zone=>zone.name.toLocaleLowerCase("en-IN")===name.toLocaleLowerCase("en-IN")));
  if(selected.some(matches=>matches.length!==1))
   throw new HttpError(409,"STUDIO_AREAS_UNAVAILABLE","Select unambiguous areas published for Studio in the active pilot city");
  return {...city,zones:selected.map(matches=>matches[0]!)};
 }
 throw new HttpError(422,"STUDIO_AREAS_REQUIRED","Select a published city and at least one distribution area");
}

export function studioEstimate(catalogue:StudioCatalogue,input:z.infer<typeof estimateInput>,businessId:string,distribution?:StudioDistribution){
 const v=catalogue.variants.find(v=>v.id===input.variantId);
 if(!v)throw new HttpError(422,"STUDIO_VARIANT_UNAVAILABLE","Select an available variant");
 if(input.quantity<v.minQuantity||input.quantity>v.maxQuantity)
  throw new HttpError(422,"STUDIO_QUANTITY_INVALID","Quantity must match the selected variant limits");
 const snapshot={version:catalogue.version,variantId:v.id,productId:v.productId,label:v.label,
  quantity:input.quantity,minQuantity:v.minQuantity,maxQuantity:v.maxQuantity,
  unitPaise:v.unitPaise,subtotalPaise:v.unitPaise*input.quantity,currency:"INR" as const,
  taxAndDeliveryIncluded:false as const,placeholderPricing:catalogue.placeholderPricing,
  ...(distribution?{distribution:{city:distribution.name,citySlug:distribution.slug,
   areas:distribution.zones.map(zone=>zone.name),cityId:distribution.id,areaIds:distribution.zones.map(zone=>zone.id)}}:{})};
 return {...snapshot,fingerprint:createHash("sha256")
  .update(JSON.stringify([businessId,snapshot])).digest("hex")};
}
