import {Prisma} from "@prisma/client";
import {HttpError} from "../../lib/http-error.js";

type Tx=Prisma.TransactionClient;
export type GeoDeleteKind="city"|"zone";

/** Row locks keep references in JSON in sync with permanent geography removal. */
export async function lockSavedGeography(tx:Tx,areaIds:string[],cityId?:string){
 if(cityId){
  const cities=await tx.$queryRaw<{id:string}[]>`SELECT "id" FROM "City" WHERE "id"=${cityId}::uuid FOR KEY SHARE`;
  if(!cities.length)throw new HttpError(409,"GEO_SELECTION_UNAVAILABLE","The selected city was removed. Choose another city.");
 }
 if(!areaIds.length)return;
 const areas=await tx.$queryRaw<{id:string}[]>`SELECT "id" FROM "Zone"
  WHERE "id" IN (${Prisma.join(areaIds.map(id=>Prisma.sql`${id}::uuid`))}) ORDER BY "id" FOR KEY SHARE`;
 if(areas.length!==areaIds.length)
  throw new HttpError(409,"GEO_SELECTION_UNAVAILABLE","A selected area was removed. Choose another area.");
}

export async function inspectGeoDeletion(tx:Tx,kind:GeoDeleteKind,id:string,lock=false){
 if(lock&&kind==="city")
  await tx.$queryRaw`SELECT "id" FROM "City" WHERE "id"=${id}::uuid FOR UPDATE`;
 if(lock&&kind==="zone")
  await tx.$queryRaw`SELECT "id" FROM "Zone" WHERE "id"=${id}::uuid FOR UPDATE`;
 if(lock&&kind==="city")
  await tx.$queryRaw`SELECT "id" FROM "Zone" WHERE "cityId"=${id}::uuid ORDER BY "id" FOR UPDATE`;
 const city=kind==="city"?await tx.city.findUnique({where:{id},select:{name:true,slug:true,isPilot:true}}):null;
 const zone=kind==="zone"?await tx.zone.findUnique({where:{id},select:{name:true,slug:true,city:{select:{slug:true}}}}):null;
 const subject=city??zone;
 if(!subject)throw new HttpError(404,"NOT_FOUND","Geography record not found");
 const areas=zone?[{id,name:zone.name}]:await tx.zone.findMany({where:{cityId:id},orderBy:{id:"asc"},select:{id:true,name:true}});
 const areaIds=areas.map(area=>area.id);
 const blockers:string[]=[];
 if(city?.isPilot)blockers.push("Active pilot city");
 if(city&&await tx.rateRule.findFirst({where:{cityId:id},select:{id:true}}))blockers.push("Screen-day rates");
 if(areaIds.length){
  if(await tx.location.findFirst({where:{zoneId:{in:areaIds}},select:{id:true}}))blockers.push("Screen locations");
  if(await tx.campaignSlotRate.findFirst({where:{areaId:{in:areaIds}},select:{areaId:true}}))blockers.push("Campaign slot rates");
  if(await tx.sandboxBikeScreen.findFirst({where:{areaId:{in:areaIds}},select:{id:true}}))blockers.push("Pilot screen inventory");
  if(await tx.campaign.findFirst({where:{OR:areaIds.flatMap(areaId=>[{planning:{path:["slotSelection","areaId"],equals:areaId}},{planning:{path:["slotSelection","target","ids"],array_contains:[areaId]}}])},select:{id:true}})||
     await tx.campaignSubmission.findFirst({where:{OR:areaIds.flatMap(areaId=>[{snapshot:{path:["planning","slotSelection","areaId"],equals:areaId}},{snapshot:{path:["planning","slotSelection","target","ids"],array_contains:[areaId]}}])},select:{id:true}})||
     await tx.campaignBmaHold.findFirst({where:{OR:areaIds.flatMap(areaId=>[{snapshot:{path:["areaId"],equals:areaId}},{snapshot:{path:["areaAllocations",areaId,"slotsPerDay"],gt:0}}])},select:{id:true}}))
   blockers.push("Campaign drafts, submissions or BMA orders");
  if(await tx.playbackProof.findFirst({where:{zoneId:{in:areaIds}},select:{id:true}})||
     await tx.exposureAggregate.findFirst({where:{zoneId:{in:areaIds}},select:{id:true}}))
   blockers.push("Playback or reporting history");
 }
 if(city&&(await tx.campaign.findFirst({where:{planning:{path:["slotSelection","target","ids"],array_contains:[id]}},select:{id:true}})||
    await tx.campaignSubmission.findFirst({where:{snapshot:{path:["planning","slotSelection","target","ids"],array_contains:[id]}},select:{id:true}})))
  blockers.push("Whole-city campaign drafts or submissions");
 const studioRefs:Prisma.StudioQuoteRequestWhereInput[]=[];
 if(zone)studioRefs.push({AND:[{estimate:{path:["distribution","citySlug"],equals:zone.city.slug}},
  {estimate:{path:["distribution","areas"],array_contains:[zone.name]}}]});
 if(city)studioRefs.push({estimate:{path:["distribution","cityId"],equals:id}},{estimate:{path:["distribution","citySlug"],equals:city.slug}});
 for(const areaId of areaIds)studioRefs.push({estimate:{path:["distribution","areaIds"],array_contains:[areaId]}});
 if(studioRefs.length&&await tx.studioQuoteRequest.findFirst({where:{OR:studioRefs},select:{id:true}}))
  blockers.push("Design Studio requests or orders");
 return {name:subject.name,slug:subject.slug,areas,areaIds,blockers};
}
