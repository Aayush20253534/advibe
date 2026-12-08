import {getPilotCity,pilotCitySelect} from "../../config/pilot-city.js";
import { Prisma } from "@prisma/client";
import { Router, type NextFunction, type Request, type Response } from "express";
import type { AppConfig } from "../../config/env.js";
import { HttpError } from "../../lib/http-error.js";
import {createPublicCatalogCache} from "../../lib/public-catalog-cache.js";
import { validateBody } from "../../middleware/validate.js";
import { serializableTransaction } from "../../db/transaction.js";
import type { AuthDependencies } from "../auth/routes.js";
import { requireRole, resolvePrincipal, type AuthPrincipal } from "../auth/policy.js";
import { constantTimeHexMatch, mac } from "../auth/security.js";
import { executeIdempotent } from "../drivers/idempotency.js";
import { cityInput, cityUpdate, locationInput, locationUpdate,
  geoDeleteInput, metersBetween, pilotCityInput, readVisitBenchmark, screenLocationInput, uuid, validTimeZone, zoneInput, zoneUpdate } from "./schemas.js";
import { listGeo } from "./query.js";
import {inspectGeoDeletion} from "./deletion.js";

const route=(h:(req:Request,res:Response)=>Promise<void>)=>
  (req:Request,res:Response,next:NextFunction):void=>{void h(req,res).catch(next);};
const identifier=(req:Request,key:string)=>{
  const result=uuid.safeParse(req.params[key]);
  if(!result.success)throw new HttpError(404,"NOT_FOUND","Resource not found");
  return result.data;
};
function csrf(req:Request,config:AppConfig,p:AuthPrincipal,secret:string){
  const origin=req.get("origin");
  if(origin&&!config.corsOrigins.includes(origin))
    throw new HttpError(403,"ORIGIN_FORBIDDEN","Origin denied");
  if(req.get("sec-fetch-site")==="cross-site")
    throw new HttpError(403,"CROSS_SITE_FORBIDDEN","Cross-site request blocked");
  if(config.nodeEnv==="production"&&!origin&&
      !["same-site","same-origin"].includes(req.get("sec-fetch-site")||""))
    throw new HttpError(403,"ORIGIN_REQUIRED","Verified origin required");
  if(!constantTimeHexMatch(req.get("x-csrf-token")||"",
       mac({secret} as AuthDependencies["settings"],"csrf",p.tokenHash)))
    throw new HttpError(403,"CSRF_FAILED","CSRF invalid");
  if(!req.is("application/json"))throw new HttpError(415,"UNSUPPORTED_MEDIA_TYPE","JSON required");
}
function life(current:string,next:string){
  if(next===current)return;
  if(current==="ARCHIVED"||next==="DRAFT")
    throw new HttpError(409,"STATE_TRANSITION_DENIED","Invalid catalog transition");
}
const state=(s:string)=>s.toLowerCase() as "draft"|"published"|"archived";
const cityView=(x:{id:string;slug:string;name:string;countryCode:string;timeZone:string;state:string;regionCode:string|null;centerLat:number|null;centerLng:number|null})=>
  ({id:x.id,slug:x.slug,name:x.name,countryCode:x.countryCode.trim(),timeZone:x.timeZone,state:state(x.state),regionCode:x.regionCode,centerLat:x.centerLat,centerLng:x.centerLng});
const zoneView=(x:{id:string;cityId:string;slug:string;name:string;centerLat:number;centerLng:number;radiusMeters:number;state:string})=>
  ({id:x.id,cityId:x.cityId,slug:x.slug,name:x.name,centerLat:x.centerLat,
    centerLng:x.centerLng,radiusMeters:x.radiusMeters,state:state(x.state)});
const adminZoneView=(x:Parameters<typeof zoneView>[0]&{studioEnabled:boolean;populationMin:number|null;populationMax:number|null;dailyVisitBenchmark:unknown})=>({...zoneView(x),studioEnabled:x.studioEnabled,
 populationMin:x.populationMin,populationMax:x.populationMax,dailyVisitBenchmark:readVisitBenchmark(x.dailyVisitBenchmark)});
const locView=(x:{id:string;zoneId:string;slug:string;name:string;latitude:number;longitude:number;state:string})=>
  ({id:x.id,zoneId:x.zoneId,slug:x.slug,name:x.name,lat:x.latitude,lng:x.longitude,state:state(x.state)});
async function log(tx:Prisma.TransactionClient,p:AuthPrincipal,action:string,type:string,id:string){
  await tx.auditEvent.create({data:{actorUserId:p.userId,action,
    resourceType:type,resourceId:id}});
}
function conflicts(error:unknown):never{
  if(error instanceof Prisma.PrismaClientKnownRequestError&&error.code==="P2002")
    throw new HttpError(409,"CATALOG_DUPLICATE","Duplicate slug in scope");
  throw error;
}
export function createGeoRouter(config:AppConfig,{db,settings}:AuthDependencies,catalog=createPublicCatalogCache()):Router{
  const router=Router();
  // Refresh the snapshot after acquiring the database lock. The migration also
  // enforces uniqueness and publication for writes made outside this API.
  const mutateCity=<T>(fn:(tx:Prisma.TransactionClient)=>Promise<T>)=>db.$transaction(async tx=>{
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(1280463693, 1)`;
    return fn(tx);
  },{isolationLevel:Prisma.TransactionIsolationLevel.ReadCommitted,maxWait:5_000,timeout:10_000});
  // Live rollout is restricted to the pilot city; tests and development retain flexible fixture cities.
  const pilotOnly=config.nodeEnv==="production";
  const admin=async(req:Request)=>{
    const p=await resolvePrincipal(req,db,settings);requireRole(p,"ADMIN");return p;
  };
  const user=async(req:Request)=>{
    const p=await resolvePrincipal(req,db,settings);
    requireRole(p,"ADMIN","ADVERTISER","DRIVER");return p;
  };
  router.get("/public/locations",route(async(req,res)=>{
    // Public, unfiltered default lists only. Search and coordinates stay live
    // and are never used as shared cache keys.
    const names=Object.keys(req.query);
    const firstPage=names.length===0||(names.length===1&&names[0]==="limit"&&
      (req.query.limit==="6"||req.query.limit==="20"));
    const query=()=>listGeo(db,req,false,pilotOnly);
    res.json(firstPage?await catalog.get(req.query.limit==="6"?"locations:6":"locations:20",query):await query());
  }));
  const formats=[
    ["bike_rear","Bike bag screens"],
  ];
  router.get("/public/formats",route(async(req,res)=>{
    if(Object.keys(req.query).some(k=>!["limit","cursor"].includes(k)))
      throw new HttpError(422,"VALIDATION_ERROR","Unsupported format filter");
    const limitRaw=req.query.limit;
    if(limitRaw!==undefined&&(typeof limitRaw!=="string"||!/^(?:[1-9]|[1-9][0-9]|100)$/.test(limitRaw)))
      throw new HttpError(422,"VALIDATION_ERROR","Invalid limit");
    const limit=limitRaw===undefined?20:Number(limitRaw);
    let start=0;
    if(req.query.cursor!==undefined){
      if(typeof req.query.cursor!=="string"||!/^[A-Za-z0-9_-]{2,30}$/.test(req.query.cursor))
        throw new HttpError(422,"VALIDATION_ERROR","Invalid cursor");
      try{start=Number(Buffer.from(req.query.cursor,"base64url").toString("utf8"));}
      catch{throw new HttpError(422,"VALIDATION_ERROR","Invalid cursor");}
      if(!Number.isInteger(start)||start<1||start>=formats.length||
         Buffer.from(String(start)).toString("base64url")!==req.query.cursor)
        throw new HttpError(422,"VALIDATION_ERROR","Invalid cursor");
    }
    const records=formats.slice(start,start+limit);
    const next=start+limit<formats.length?Buffer.from(String(start+limit)).toString("base64url"):null;
    res.json({data:records.map(([placement,label])=>({placement,label,
      description:"Supported provisional hardware format; not bookable inventory or a live price."})),
      meta:{limit,nextCursor:next}});
  }));
  router.get("/locations",route(async(req,res)=>{
    const p=await user(req);res.json(await listGeo(db,req,p.role==="ADMIN",pilotOnly));
  }));
  router.get("/admin/locations",route(async(req,res)=>{
    await admin(req);res.json(await listGeo(db,req,true));
  }));
  router.get("/public/pilot-city",route(async(req,res)=>{
    if(Object.keys(req.query).length)throw new HttpError(422,"VALIDATION_ERROR","Unsupported query");
    const result=await catalog.get("pilot-city",async()=>({data:{city:await getPilotCity(db)}}));
    res.set("Cache-Control","no-store").json(result);
  }));
  router.patch("/admin/pilot-city",validateBody(pilotCityInput),route(async(req,res)=>{
    const p=await admin(req);csrf(req,config,p,settings.secret);
    const mfaVerifiedAt=p.mfaVerifiedAt;
    if(!mfaVerifiedAt)throw new HttpError(403,"PILOT_CITY_MFA_REQUIRED","Admin MFA is required to change the pilot city");
    const {cityId}=pilotCityInput.parse(req.body);
    const city=await mutateCity(async tx=>{
      const credential=await tx.adminMfaCredential.findUnique({where:{userId:p.userId},select:{enabledAt:true}});
      if(!credential?.enabledAt||mfaVerifiedAt<credential.enabledAt)
        throw new HttpError(403,"PILOT_CITY_MFA_REQUIRED","Admin MFA is required to change the pilot city");
      const candidate=await tx.city.findUnique({where:{id:cityId},select:{...pilotCitySelect,state:true}});
      if(!candidate)throw new HttpError(404,"NOT_FOUND","City not found");
      if(candidate.state!=="PUBLISHED")throw new HttpError(409,"CITY_NOT_PUBLISHED","Publish the city first");
      const prior=await getPilotCity(tx);
      if(prior?.id===cityId)return prior;
      await tx.city.updateMany({where:{isPilot:true},data:{isPilot:false}});
      const next=await tx.city.update({where:{id:cityId},data:{isPilot:true},select:pilotCitySelect});
      await tx.auditEvent.create({data:{actorUserId:p.userId,action:"geo.pilot_city_selected",
        resourceType:"city",resourceId:cityId,metadata:{previousCityId:prior?.id??null}}});
      return next;
    });
    await catalog.invalidate();
    res.set("Cache-Control","no-store").json({data:{city}});
  }));
  router.get("/public/cities",route(async(req,res)=>{
    if(Object.keys(req.query).length)throw new HttpError(422,"VALIDATION_ERROR","Unsupported query");
    const result=await catalog.get("cities",async()=>{
      const rows=await db.city.findMany({where:{state:"PUBLISHED",...(pilotOnly?{isPilot:true}:{})},orderBy:{slug:"asc"},take:100});
      return {data:rows.map(cityView)};
    });
    res.json(result);
  }));
  router.get("/public/zones",route(async(req,res)=>{
    if(Object.keys(req.query).length)throw new HttpError(422,"VALIDATION_ERROR","Unsupported query");
    const result=await catalog.get("zones",async()=>{
      const zones=await db.zone.findMany({where:{state:"PUBLISHED",city:{state:"PUBLISHED",...(pilotOnly?{isPilot:true}:{})}},
        orderBy:[{name:"asc"},{id:"asc"}],take:100});
      return {data:zones.map(zoneView)};
    });
    res.json(result);
  }));
  router.get("/admin/cities",route(async(req,res)=>{
    await admin(req);
    if(Object.keys(req.query).length)throw new HttpError(422,"VALIDATION_ERROR","Unsupported query");
    const rows=await db.city.findMany({orderBy:{slug:"asc"},take:100});
    res.json({data:rows.map(cityView)});
  }));
  router.get("/admin/zones",route(async(req,res)=>{
    await admin(req);
    if(Object.keys(req.query).length)throw new HttpError(422,"VALIDATION_ERROR","Unsupported query");
    const rows=await db.zone.findMany({orderBy:[{cityId:"asc"},{slug:"asc"}],take:100});
    res.json({data:rows.map(adminZoneView)});
  }));

  const deletionImpact=(kind:"city"|"zone")=>route(async(req,res)=>{
      const p=await admin(req);
      const {name,slug,areas,blockers}=await inspectGeoDeletion(db,kind,identifier(req,"id"));
      const hasAuthenticator=Boolean(settings.mfaEncryptionKey&&(await db.adminMfaCredential.findUnique({
        where:{userId:p.userId},select:{enabledAt:true},
      }))?.enabledAt);
      const verification=p.mfaVerifiedAt?"verified":hasAuthenticator?"required":"enrollment_required";
      res.set("Cache-Control","private, no-store").json({data:{name,slug,areas,blockers,verification}});
  });
  const deleteGeography=(kind:"city"|"zone")=>route(async(req,res)=>{
      const p=await admin(req);csrf(req,config,p,settings.secret);
      if(!p.mfaVerifiedAt)throw new HttpError(403,"MFA_REQUIRED","Sign in with your authenticator to permanently delete a city or area.");
      const id=identifier(req,"id"),input=geoDeleteInput.parse(req.body);
      try{
        await mutateCity(async tx=>{
          const impact=await inspectGeoDeletion(tx,kind,id,true);
          if(input.confirmation!==impact.slug)
            throw new HttpError(422,"GEO_CONFIRMATION_INVALID","Enter the exact slug to confirm permanent deletion.");
          if(input.expectedAreaIds.length!==impact.areaIds.length||
             [...input.expectedAreaIds].sort().some((areaId,index)=>areaId!==impact.areaIds[index]))
            throw new HttpError(409,"GEO_IMPACT_CHANGED","The impacted areas changed. Reopen the deletion dialog to review.");
          if(impact.blockers.length)
            throw new HttpError(409,"GEO_IN_USE","Cannot delete: "+impact.blockers.join(", ")+". Archive instead to preserve existing records.");
          // The capacity key is a technical counter, not a booking, transaction or audit record.
          await tx.campaignSlotCapacityKey.deleteMany({where:{areaId:{in:impact.areaIds}}});
          await tx.zone.deleteMany({where:{id:{in:impact.areaIds}}});
          if(kind==="city")await tx.city.delete({where:{id}});
          await tx.auditEvent.create({data:{actorUserId:p.userId,action:"geo."+kind+"_deleted",
            resourceType:kind,resourceId:id,metadata:{name:impact.name,slug:impact.slug,deletedAreaIds:impact.areaIds}}});
        });
      }catch(e){
        if(e instanceof Prisma.PrismaClientKnownRequestError&&e.code==="P2003")
          throw new HttpError(409,"GEO_IN_USE","This geography is still referenced. Archive instead to preserve existing records.");
        throw e;
      }
      await catalog.invalidate();
      res.set("Cache-Control","private, no-store").json({data:{id}});
  });
  router.get("/admin/cities/:id/deletion-impact",deletionImpact("city"));
  router.get("/admin/zones/:id/deletion-impact",deletionImpact("zone"));
  router.delete("/admin/cities/:id",validateBody(geoDeleteInput),deleteGeography("city"));
  router.delete("/admin/zones/:id",validateBody(geoDeleteInput),deleteGeography("zone"));
  router.post("/admin/cities",validateBody(cityInput),route(async(req,res)=>{
    const p=await admin(req);csrf(req,config,p,settings.secret);
    const input=cityInput.parse(req.body);
    if(input.regionCode&&input.countryCode!=="IN")throw new HttpError(422,"CITY_REGION_INVALID","States and union territories are only available for Indian cities");
    if(!validTimeZone(input.timeZone))throw new HttpError(422,"TIME_ZONE_INVALID","IANA time zone required");
    try{
      const made=await executeIdempotent(db,p,req.get("idempotency-key"),
        "/api/v1/admin/cities","POST",input,async tx=>{
          const row=await tx.city.create({data:{...input}});
          await log(tx,p,"geo.city_created","city",row.id);return row.id;
        });
      await catalog.invalidate();
      const row=await db.city.findUniqueOrThrow({where:{id:made.resourceId}});
      res.status(201).json({data:cityView(row)});
    }catch(e){conflicts(e);}
  }));
  router.patch("/admin/cities/:cityId",validateBody(cityUpdate),route(async(req,res)=>{
    const p=await admin(req);csrf(req,config,p,settings.secret);
    const id=identifier(req,"cityId"),input=cityUpdate.parse(req.body);
    if(input.timeZone&&!validTimeZone(input.timeZone))
      throw new HttpError(422,"TIME_ZONE_INVALID","IANA time zone required");
    const row=await mutateCity(async tx=>{
      const current=await tx.city.findUnique({where:{id}});
      if(!current)throw new HttpError(404,"NOT_FOUND","City not found");
      if(input.regionCode&&current.countryCode.trim()!=="IN")throw new HttpError(422,"CITY_REGION_INVALID","States and union territories are only available for Indian cities");
      if(input.state==="archived"&&current.isPilot)
        throw new HttpError(409,"ACTIVE_PILOT_CITY","Select another pilot city before archiving this one");
      if(input.state)life(current.state,input.state.toUpperCase());
      const value=await tx.city.update({where:{id},data:{
        name:input.name,timeZone:input.timeZone,regionCode:input.regionCode,centerLat:input.centerLat,centerLng:input.centerLng,
        ...(input.state?{state:input.state.toUpperCase() as "DRAFT"|"PUBLISHED"|"ARCHIVED"}:{})}});
      await log(tx,p,"geo.city_updated","city",id);return value;
    });
    await catalog.invalidate();
    res.json({data:cityView(row)});
  }));
  router.post("/admin/zones",validateBody(zoneInput),route(async(req,res)=>{
    const p=await admin(req);csrf(req,config,p,settings.secret);
    const input=zoneInput.parse(req.body);
    try{
      const record=await executeIdempotent(db,p,req.get("idempotency-key"),
        "/api/v1/admin/zones","POST",input,async tx=>{
          const city=await tx.city.findUnique({where:{id:input.cityId}});
          if(!city||city.state==="ARCHIVED")throw new HttpError(404,"NOT_FOUND","City unavailable");
          const row=await tx.zone.create({data:input});
          await log(tx,p,"geo.zone_created","zone",row.id);return row.id;
        });
      await catalog.invalidate();
      const row=await db.zone.findUniqueOrThrow({where:{id:record.resourceId}});
      res.status(201).json({data:adminZoneView(row)});
    }catch(e){conflicts(e);}
  }));
  router.patch("/admin/zones/:zoneId",validateBody(zoneUpdate),route(async(req,res)=>{
    const p=await admin(req);csrf(req,config,p,settings.secret);
    const id=identifier(req,"zoneId"),input=zoneUpdate.parse(req.body);
    if(input.studioEnabled!==undefined&&!p.mfaVerifiedAt)
      throw new HttpError(403,"MFA_REQUIRED","Authenticator verification is required to change Studio distribution");
    const row=await serializableTransaction(db,async tx=>{
      await tx.$queryRaw(Prisma.sql`SELECT "id" FROM "Zone" WHERE "id"=${id}::uuid FOR UPDATE`);
      const zone=await tx.zone.findUnique({where:{id},include:{city:true}});
      if(!zone)throw new HttpError(404,"NOT_FOUND","Zone not found");
      if(input.state){
        life(zone.state,input.state.toUpperCase());
        if(input.state==="published"&&zone.city.state!=="PUBLISHED")
          throw new HttpError(409,"CITY_NOT_PUBLISHED","Publish city first");
      }
      if(input.studioEnabled===true&&((input.state??state(zone.state))!=="published"||zone.city.state!=="PUBLISHED"))
        throw new HttpError(409,"STUDIO_AREA_NOT_PUBLISHED","Publish the city and area before enabling Studio distribution");
      if(input.centerLat!==undefined||input.centerLng!==undefined||input.radiusMeters!==undefined){
        const count=await tx.location.count({where:{zoneId:id}});
        if(count)throw new HttpError(409,"ZONE_LOCKED","Zone geometry locked after a location is added");
      }
      const next=await tx.zone.update({where:{id},data:{
        name:input.name,centerLat:input.centerLat,centerLng:input.centerLng,
        radiusMeters:input.radiusMeters,dailyVisitBenchmark:input.dailyVisitBenchmark===null?Prisma.DbNull:input.dailyVisitBenchmark,populationMin:input.populationMin,populationMax:input.populationMax,studioEnabled:input.state==="archived"?false:input.studioEnabled,
        ...(input.state?{state:input.state.toUpperCase() as "DRAFT"|"PUBLISHED"|"ARCHIVED"}:{})}});
      await log(tx,p,input.studioEnabled===true?"geo.studio_area_enabled":input.studioEnabled===false?"geo.studio_area_disabled":"geo.zone_updated","zone",id);return next;
    });
    await catalog.invalidate();
    res.json({data:adminZoneView(row)});
  }));
  router.post("/admin/locations",validateBody(locationInput),route(async(req,res)=>{
    const p=await admin(req);csrf(req,config,p,settings.secret);
    const input=locationInput.parse(req.body);
    try{
      const made=await executeIdempotent(db,p,req.get("idempotency-key"),
        "/api/v1/admin/locations","POST",input,async tx=>{
          // Serialize geometry changes and inserts for this circular zone.
          await tx.$queryRaw(Prisma.sql`SELECT "id" FROM "Zone" WHERE "id"=${input.zoneId}::uuid FOR UPDATE`);
          const zone=await tx.zone.findUnique({where:{id:input.zoneId}});
          if(!zone||zone.state==="ARCHIVED")throw new HttpError(404,"NOT_FOUND","Zone unavailable");
          if(metersBetween(input.lat,input.lng,zone.centerLat,zone.centerLng)>zone.radiusMeters)
            throw new HttpError(422,"OUTSIDE_ZONE","Location outside configured zone radius");
          const location=await tx.location.create({data:{zoneId:input.zoneId,slug:input.slug,
            name:input.name,latitude:input.lat,longitude:input.lng}});
          await log(tx,p,"geo.location_created","location",location.id);
          return location.id;
        });
      await catalog.invalidate();
      const row=await db.location.findUniqueOrThrow({where:{id:made.resourceId}});
      res.status(201).json({data:locView(row)});
    }catch(e){conflicts(e);}
  }));
  router.patch("/admin/locations/:locationId",validateBody(locationUpdate),route(async(req,res)=>{
    const p=await admin(req);csrf(req,config,p,settings.secret);
    const id=identifier(req,"locationId"),input=locationUpdate.parse(req.body);
    const row=await serializableTransaction(db,async tx=>{
      const current=await tx.location.findUnique({where:{id}});
      if(!current)throw new HttpError(404,"NOT_FOUND","Location not found");
      await tx.$queryRaw(Prisma.sql`SELECT "id" FROM "Zone" WHERE "id"=${current.zoneId}::uuid FOR UPDATE`);
      const zone=await tx.zone.findUniqueOrThrow({where:{id:current.zoneId},include:{city:true}});
      if(input.state){
        life(current.state,input.state.toUpperCase());
        if(input.state==="published"&&(zone.state!=="PUBLISHED"||zone.city.state!=="PUBLISHED"))
          throw new HttpError(409,"PARENT_NOT_PUBLISHED","Publish city and zone first");
      }
      const lat=input.lat??current.latitude,lng=input.lng??current.longitude;
      if(metersBetween(lat,lng,zone.centerLat,zone.centerLng)>zone.radiusMeters)
        throw new HttpError(422,"OUTSIDE_ZONE","Location outside configured zone");
      if(input.lat!==undefined||input.lng!==undefined){
        const assigned=await tx.screen.count({where:{locationId:id}});
        if(assigned)throw new HttpError(409,"LOCATION_LOCKED","Remove screen assignments before editing site coordinates");
      }
      const next=await tx.location.update({where:{id},data:{
        name:input.name,latitude:input.lat,longitude:input.lng,
        ...(input.state?{state:input.state.toUpperCase() as "DRAFT"|"PUBLISHED"|"ARCHIVED"}:{})}});
      await log(tx,p,"geo.location_updated","location",id);return next;
    });
    await catalog.invalidate();
    res.json({data:locView(row)});
  }));
  router.put("/admin/screens/:screenId/location",validateBody(screenLocationInput),route(async(req,res)=>{
    const p=await admin(req);csrf(req,config,p,settings.secret);
    const screenId=identifier(req,"screenId"),{locationId}=screenLocationInput.parse(req.body);
    const updated=await serializableTransaction(db,async tx=>{
      const screen=await tx.screen.findUnique({where:{id:screenId},include:{vehicle:true}});
      if(!screen)throw new HttpError(404,"NOT_FOUND","Screen not found");
      if(screen.state!=="PAIRED")throw new HttpError(409,"SCREEN_NOT_PAIRED","Pair device before site assignment");
      const approved=await tx.driverApplication.count({where:{
        driverUserId:screen.vehicle.driverUserId,vehicleId:screen.vehicleId,state:"APPROVED"}});
      if(!approved)throw new HttpError(409,"DRIVER_NOT_APPROVED","Approved driver required");
      if(locationId){
        const location=await tx.location.findUnique({where:{id:locationId},
          include:{zone:{include:{city:true}}}});
        if(!location||location.state!=="PUBLISHED"||location.zone.state!=="PUBLISHED"||
           location.zone.city.state!=="PUBLISHED")
          throw new HttpError(404,"NOT_FOUND","Published site not found");
      }
      const value=await tx.screen.update({where:{id:screenId},data:{locationId}});
      await log(tx,p,"geo.screen_location_assigned","screen",screenId);
      return value;
    });
    res.json({data:{screenId:updated.id,locationId:updated.locationId,
      inventoryStatus:"NOT_BOOKABLE",message:"Site assignment is not installation certification or advertising availability"}});
  }));
  router.get("/admin/locations/:locationId/screens",route(async(req,res)=>{
    await admin(req);const locationId=identifier(req,"locationId");
    const location=await db.location.findUnique({where:{id:locationId}});
    if(!location)throw new HttpError(404,"NOT_FOUND","Location not found");
    const rows=await db.screen.findMany({where:{locationId},take:100,orderBy:{id:"asc"}});
    res.json({data:rows.map(x=>({screenId:x.id,placement:x.placement.toLowerCase(),
      pairingState:x.state.toLowerCase(),bookable:false}))});
  }));
  return router;
}
