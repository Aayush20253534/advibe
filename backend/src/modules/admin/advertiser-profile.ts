import {createHash} from "node:crypto";
import {Prisma} from "@prisma/client";
import {z} from "zod";
import {HttpError} from "../../lib/http-error.js";

const optionalText=(max:number)=>z.string().trim().min(1).max(max).nullable();
export const advertiserProfileUpdate=z.strictObject({
 revision:z.string().regex(/^[a-f0-9]{64}$/),
 reason:z.string().trim().min(20).max(500),
 displayName:z.string().trim().min(2).max(160),
 city:optionalText(100),
 business:z.strictObject({
  id:z.uuid(),
  displayName:z.string().trim().min(2).max(180),
  industry:optionalText(100),
  website:z.string().trim().max(255).url().regex(/^https?:\/\//i).nullable(),
 }).nullable(),
});

const userFields={id:true,displayName:true,city:true,updatedAt:true} as const;
const businessFields={id:true,displayName:true,industry:true,website:true,updatedAt:true} as const;
export async function advertiserProfile(tx:Prisma.TransactionClient,userId:string){
 const user=await tx.user.findFirst({where:{id:userId,role:"ADVERTISER",status:{not:"CLOSED"}},select:userFields});
 if(!user)throw new HttpError(404,"NOT_FOUND","Managed advertiser unavailable");
 const businesses=await tx.business.findMany({where:{ownerUserId:userId,archivedAt:null},
  select:businessFields,orderBy:[{displayName:"asc"},{id:"asc"}]});
 return {id:user.id,displayName:user.displayName,city:user.city,
  revision:revision(user,businesses),
  businesses:businesses.map(({id,displayName,industry,website})=>({id,displayName,industry,website}))};
}
function revision(user:unknown,businesses:unknown){
 return createHash("sha256").update(JSON.stringify({user,businesses})).digest("hex");
}
export async function patchAdvertiserProfile(tx:Prisma.TransactionClient,userId:string,actorUserId:string,
 input:z.infer<typeof advertiserProfileUpdate>){
 // Lock the user and their live owned businesses before re-reading the snapshot.
 // This also serializes admin writes that target different businesses on the same profile.
 await tx.$queryRaw`SELECT "id" FROM "User" WHERE "id" = ${userId}::uuid
   AND "role" = 'ADVERTISER' AND "status" <> 'CLOSED' FOR UPDATE`;
 await tx.$queryRaw`SELECT "id" FROM "Business" WHERE "ownerUserId" = ${userId}::uuid
   AND "archivedAt" IS NULL ORDER BY "id" FOR UPDATE`;
 const current=await advertiserProfile(tx,userId);
 if(current.revision!==input.revision)
  throw new HttpError(409,"PROFILE_VERSION_CONFLICT","Profile changed. Reload before editing.");
 const chosen=input.business?current.businesses.find(b=>b.id===input.business?.id):null;
 if(input.business&&!chosen)
  throw new HttpError(404,"NOT_FOUND","Managed business unavailable");
 const changedFields:string[]=[];
 for(const field of ["displayName","city"] as const){
  if(current[field]!==input[field])changedFields.push("user."+field);
 }
 if(changedFields.length)
  await tx.user.update({where:{id:userId},data:{displayName:input.displayName,city:input.city}});
 if(chosen&&input.business){
  const {id,...data}=input.business;
  const edited=(["displayName","industry","website"] as const).filter(field=>chosen[field]!==data[field]);
  if(edited.length){
   await tx.business.update({where:{id},data});
   changedFields.push(...edited.map(field=>"business."+field));
  }
 }
 if(!changedFields.length)throw new HttpError(422,"PROFILE_NO_CHANGES","Make at least one change before saving.");
 await tx.auditEvent.create({data:{actorUserId,action:"admin.advertiser_profile_updated",
  resourceType:"user",resourceId:userId,
  metadata:{reason:input.reason,changedFields,businessId:input.business?.id??null}}});
 return advertiserProfile(tx,userId);
}
