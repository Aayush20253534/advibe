import {createHash} from "node:crypto";
import {z} from "zod";
import {HttpError} from "../../lib/http-error.js";

const variant=z.strictObject({
 id:z.string().regex(/^[a-z0-9][a-z0-9-]{0,47}$/),
 productId:z.enum(["cups","water","napkins","sugar","shirts","cartons"]),
 label:z.string().trim().min(1).max(80),
 minQuantity:z.number().int().min(1).max(100_000),
 maxQuantity:z.number().int().min(1).max(100_000),
 unitPaise:z.number().int().min(1).max(100_000_000),
}).refine(v=>v.maxQuantity>=v.minQuantity);
const catalogue=z.strictObject({
 version:z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/),
 variants:z.array(variant).min(1).max(100),
}).refine(c=>new Set(c.variants.map(v=>v.id)).size===c.variants.length);

export function configuredStudio(env:NodeJS.ProcessEnv=process.env){
 if(env.STUDIO_MERCHANDISE_ESTIMATES_ENABLED!=="true"||
  !env.STUDIO_MERCHANDISE_CATALOGUE||env.STUDIO_MERCHANDISE_CATALOGUE.length>30_000)return null;
 try{
  const result=catalogue.safeParse(JSON.parse(env.STUDIO_MERCHANDISE_CATALOGUE));
  return result.success?{...result.data,requestsEnabled:env.STUDIO_MERCHANDISE_REQUESTS_ENABLED==="true"}:null;
 }catch{return null;}
}
export type StudioCatalogue=NonNullable<ReturnType<typeof configuredStudio>>;

export const estimateInput=z.strictObject({
 variantId:z.string().regex(/^[a-z0-9][a-z0-9-]{0,47}$/),
 quantity:z.number().int().min(1).max(100_000),
});
export const requestInput=estimateInput.extend({
 fingerprint:z.string().regex(/^[a-f0-9]{64}$/),
 designName:z.string().trim().min(1).max(80).optional(),
});

export function studioEstimate(catalogue:StudioCatalogue,input:z.infer<typeof estimateInput>,businessId:string){
 const v=catalogue.variants.find(v=>v.id===input.variantId);
 if(!v)throw new HttpError(422,"STUDIO_VARIANT_UNAVAILABLE","Select an available variant");
 if(input.quantity<v.minQuantity||input.quantity>v.maxQuantity)
  throw new HttpError(422,"STUDIO_QUANTITY_INVALID","Quantity must match the selected variant limits");
 const snapshot={version:catalogue.version,variantId:v.id,productId:v.productId,label:v.label,
  quantity:input.quantity,minQuantity:v.minQuantity,maxQuantity:v.maxQuantity,
  unitPaise:v.unitPaise,subtotalPaise:v.unitPaise*input.quantity,currency:"INR" as const,
  taxAndDeliveryIncluded:false as const};
 return {...snapshot,fingerprint:createHash("sha256")
  .update(JSON.stringify([businessId,snapshot])).digest("hex")};
}
