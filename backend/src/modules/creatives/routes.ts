import { storageKeyFor } from "../../integrations/cloudinary.js";
import { requireIntegration } from "../../config/integrations.js";
import { randomUUID } from "node:crypto";
import { type CreativeAssetState, type Prisma, type Creative, type MediaAsset, type ScreenPlacement } from "@prisma/client";
import { Router, type NextFunction, type Request, type Response } from "express";
import type { AppConfig } from "../../config/env.js";
import { HttpError } from "../../lib/http-error.js";
import { validateBody } from "../../middleware/validate.js";
import { serializableTransaction } from "../../db/transaction.js";
import type { AuthDependencies } from "../auth/routes.js";
import { requireBusinessMembership, requireRole, resolvePrincipal, type AuthPrincipal } from "../auth/policy.js";
import { constantTimeHexMatch, mac } from "../auth/security.js";
import { takeAuthRateSlot } from "../auth/throttle.js";
import { thumbnailInput, thumbnailPng } from "./thumbnail.js";
import { executeIdempotent } from "../drivers/idempotency.js";
import { creativeInput, reviewInput, uploadInput, uuid } from "./schemas.js";
import { createCreativeStorage, type PrivateCreativeStorage } from "./storage.js";

export interface CreativeDependencies { storage?:PrivateCreativeStorage }
const handler=(fn:(req:Request,res:Response)=>Promise<void>)=>
  (req:Request,res:Response,next:NextFunction):void=>{void fn(req,res).catch(next);};
function id(req:Request,key:string):string{
  const parsed=uuid.safeParse(req.params[key]);
  if(!parsed.success)throw new HttpError(404,"NOT_FOUND","Resource not found");
  return parsed.data;
}
function mutation(req:Request,config:AppConfig,p:AuthPrincipal,secret:string){
  const origin=req.get("origin");
  if(origin&&!config.corsOrigins.includes(origin))
    throw new HttpError(403,"ORIGIN_FORBIDDEN","Origin not permitted");
  if(req.get("sec-fetch-site")==="cross-site")
    throw new HttpError(403,"CROSS_SITE_FORBIDDEN","Cross-site denied");
  if(config.nodeEnv==="production"&&!origin&&
    !["same-origin","same-site"].includes(req.get("sec-fetch-site")||""))
    throw new HttpError(403,"ORIGIN_REQUIRED","Verified browser origin required");
  if(!constantTimeHexMatch(req.get("x-csrf-token")||"",
    mac({secret} as AuthDependencies["settings"],"csrf",p.tokenHash)))
    throw new HttpError(403,"CSRF_FAILED","CSRF token invalid");
  if(!req.is("application/json"))
    throw new HttpError(415,"UNSUPPORTED_MEDIA_TYPE","JSON body required");
}
function mediaView(a:MediaAsset){
  return {id:a.id,businessId:a.businessId,state:a.state.toLowerCase(),
    mimeType:a.mimeType,sizeBytes:a.expectedBytes,sha256:a.expectedSha256,
    processedMimeType:a.processedMimeType,uploadedAt:a.uploadedAt?.toISOString()??null,
    processedAt:a.processedAt?.toISOString()??null,
    displayAspectVerified:a.displayAspectVerified,width:a.width,height:a.height,durationMs:a.durationMs,
    failureCode:a.failureCode};
}
function creativeView(c:Creative) {
  return {id:c.id,ownerBusinessId:c.ownerBusinessId,title:c.title,
    placement:c.placement.toLowerCase(),mediaAssetId:c.mediaAssetId,
    approval:c.approval.toLowerCase(),reviewReason:c.reviewReason,
    createdAt:c.createdAt.toISOString()};
}
export function createCreativeRouter(config:AppConfig,auth:AuthDependencies,
  injected:CreativeDependencies={}):Router {
  const {db,settings}=auth,storage=injected.storage??createCreativeStorage();
  const router=Router();
  const advertiser=async(req:Request)=>{
    const p=await resolvePrincipal(req,db,settings);requireRole(p,"ADVERTISER");return p;
  };
  const admin=async(req:Request)=>{
    const p=await resolvePrincipal(req,db,settings);requireRole(p,"ADMIN");return p;
  };
  router.post("/creatives/upload-intents",validateBody(uploadInput),handler(async(req,res)=>{
    const p=await advertiser(req);mutation(req,config,p,settings.secret);
    requireIntegration(config.integrations,"cloudStorage");
    const input=uploadInput.parse(req.body);
    await requireBusinessMembership(db,p,input.businessId,["OWNER","MANAGER"]);
    const business=await db.business.findFirst({where:{id:input.businessId,archivedAt:null}});
    if(!business)throw new HttpError(404,"NOT_FOUND","Business not found");
    const result=await executeIdempotent(db,p,req.get("idempotency-key"),
      "/api/v1/creatives/upload-intents","POST",input,async tx=>{
        const assetId=randomUUID();
        await tx.mediaAsset.create({data:{
          id:assetId,businessId:input.businessId,uploaderUserId:p.userId,
          mimeType:input.contentType,expectedBytes:input.sizeBytes,expectedSha256:input.sha256,
          sourceKey:storageKeyFor("creative-source/"+input.businessId+"/"+assetId,input.contentType),
          uploadExpiresAt:new Date(Date.now()+300000),
        }});
        await tx.auditEvent.create({data:{actorUserId:p.userId,
          action:"creative.upload_intent_created",resourceType:"media_asset",resourceId:assetId}});
        return assetId;
      });
    const asset=await db.mediaAsset.findFirst({where:{
      id:result.resourceId,businessId:input.businessId}});
    if(!asset)throw new HttpError(404,"NOT_FOUND","Asset not found");
    const remaining=Math.floor((asset.uploadExpiresAt.getTime()-Date.now())/1000);
    if(asset.state!=="PENDING_UPLOAD"||remaining<1)
      throw new HttpError(409,"UPLOAD_INTENT_EXPIRED","Create a fresh upload intent");
    const signed=await storage.signedPut(asset.sourceKey,asset.mimeType,asset.expectedBytes,remaining);
    res.status(201).json({data:{assetId:asset.id,uploadUrl:signed.url,
      expiresAt:asset.uploadExpiresAt.toISOString(),requiredHeaders:signed.headers,uploadMethod:signed.method??"PUT",uploadFields:signed.fields}});
  }));
  router.post("/creatives/assets/:assetId/complete",handler(async(req,res)=>{
    const p=await advertiser(req);mutation(req,config,p,settings.secret);
    requireIntegration(config.integrations,"cloudStorage");
    const assetId=id(req,"assetId");
    const a=await db.mediaAsset.findUnique({where:{id:assetId}});
    if(!a)throw new HttpError(404,"NOT_FOUND","Asset not found");
    await requireBusinessMembership(db,p,a.businessId,["OWNER","MANAGER"]);
    if(a.state!=="PENDING_UPLOAD"||a.uploadExpiresAt<=new Date())
      throw new HttpError(409,"UPLOAD_NOT_PENDING","Upload not in an active pending state");
    const head=await storage.head(a.sourceKey);
    if(head.sizeBytes!==a.expectedBytes||head.contentType!==a.mimeType||
       !head.versionId||head.versionId==="null")
      throw new HttpError(422,"UPLOAD_MISMATCH","Private object metadata mismatch");
    const updated=await serializableTransaction(db,async tx=>{
      const result=await tx.mediaAsset.updateMany({where:{id:a.id,state:"PENDING_UPLOAD",
        uploadExpiresAt:{gt:new Date()}},data:{
        state:"UPLOADED",sourceVersionId:head.versionId,uploadedAt:new Date()}});
      if(result.count!==1)throw new HttpError(409,"UPLOAD_RACE","Upload no longer active");
      await tx.outboxEvent.create({data:{aggregateType:"media_asset",aggregateId:a.id,
        eventType:"creative.media_uploaded",payload:{assetId:a.id}}});
      await tx.auditEvent.create({data:{actorUserId:p.userId,
        action:"creative.upload_completed",resourceType:"media_asset",resourceId:a.id}});
      return tx.mediaAsset.findUniqueOrThrow({where:{id:a.id}});
    });
    res.status(201).json({data:mediaView(updated)});
  }));
  router.get("/creatives/assets",handler(async(req,res)=>{
    const p=await advertiser(req);
    const business=uuid.safeParse(req.query.businessId);
    if(!business.success||Object.keys(req.query).some(key=>key!=="businessId"))
      throw new HttpError(422,"VALIDATION_ERROR","A business ID is required");
    await requireBusinessMembership(db,p,business.data);
    // Only list this uploader's recent unsubmitted files. Never return storage keys or checksums.
    const rows=await db.mediaAsset.findMany({where:{businessId:business.data,uploaderUserId:p.userId,
      business:{archivedAt:null},state:{in:["UPLOADED","PROCESSING","READY","REJECTED"]},
      creatives:{none:{}}},orderBy:[{createdAt:"desc"},{id:"desc"}],take:12,
      select:{id:true,state:true,mimeType:true,uploadedAt:true,failureCode:true}});
    res.set("Cache-Control","private, no-store").json({data:rows.map(a=>({...a,state:a.state.toLowerCase()}))});
  }));
  router.get("/creatives/assets/:assetId",handler(async(req,res)=>{
    const p=await resolvePrincipal(req,db,settings);
    requireRole(p,"ADVERTISER","ADMIN");
    const a=await db.mediaAsset.findUnique({where:{id:id(req,"assetId")}});
    if(!a)throw new HttpError(404,"NOT_FOUND","Asset not found");
    if(p.role==="ADVERTISER")await requireBusinessMembership(db,p,a.businessId);
    res.json({data:mediaView(a)});
  }));
  const thumbnailStates:CreativeAssetState[]=["UPLOADED","PROCESSING","READY"];
  router.get("/creatives/assets/:assetId/thumbnail",handler(async(req,res)=>{
    const p=await advertiser(req);
    if(Object.keys(req.query).length)throw new HttpError(422,"VALIDATION_ERROR","Unsupported query");
    const asset=await db.mediaAsset.findFirst({where:{id:id(req,"assetId"),state:{in:thumbnailStates},
      business:{archivedAt:null,memberships:{some:{userId:p.userId,revokedAt:null}}}},
      select:{uploaderUserId:true,thumbnail:{select:{png:true}},
        business:{select:{memberships:{where:{userId:p.userId,revokedAt:null},select:{role:true},take:1}}}}});
    if(!asset)throw new HttpError(404,"NOT_FOUND","Creative preview unavailable");
    const role=asset.business.memberships[0]?.role;
    res.set("Cache-Control","private, no-store").json({data:{
      png:asset.thumbnail?Buffer.from(asset.thumbnail.png).toString("base64"):null,
      canAdd:!asset.thumbnail&&asset.uploaderUserId===p.userId&&(role==="OWNER"||role==="MANAGER"),
    }});
  }));
  router.post("/creatives/assets/:assetId/thumbnail",validateBody(thumbnailInput),handler(async(req,res)=>{
    const p=await advertiser(req);mutation(req,config,p,settings.secret);
    const assetId=id(req,"assetId"),input=thumbnailInput.parse(req.body);
    if(Object.keys(req.query).length)throw new HttpError(422,"VALIDATION_ERROR","Unsupported query");
    await takeAuthRateSlot(db,settings,"creative-upload-thumbnail",p.userId,35,300);
    await serializableTransaction(db,async tx=>{
      const asset=await tx.mediaAsset.findFirst({where:{id:assetId,uploaderUserId:p.userId,state:{in:thumbnailStates},
        business:{archivedAt:null,memberships:{some:{userId:p.userId,revokedAt:null,role:{in:["OWNER","MANAGER"]}}}}},
        select:{id:true,expectedSha256:true,thumbnail:{select:{assetId:true}}}});
      if(!asset)throw new HttpError(404,"NOT_FOUND","Creative preview unavailable");
      if(!constantTimeHexMatch(input.sourceSha256,asset.expectedSha256))
        throw new HttpError(422,"THUMBNAIL_FILE_MISMATCH","Choose the exact original creative file");
      if(asset.thumbnail)return;
      await tx.creativeThumbnail.createMany({data:{assetId,png:new Uint8Array(thumbnailPng(input.rgb))},skipDuplicates:true});
    });
    res.status(201).set("Cache-Control","private, no-store").json({data:{saved:true}});
  }));
  router.post("/creatives",validateBody(creativeInput),handler(async(req,res)=>{
    const p=await advertiser(req);mutation(req,config,p,settings.secret);
    const input=creativeInput.parse(req.body);
    await requireBusinessMembership(db,p,input.businessId,["OWNER","MANAGER"]);
    const result=await executeIdempotent(db,p,req.get("idempotency-key"),
      "/api/v1/creatives","POST",input,async tx=>{
      const asset=await tx.mediaAsset.findFirst({where:{
        id:input.mediaAssetId,businessId:input.businessId,state:"READY"}});
      const business=await tx.business.findFirst({where:{
        id:input.businessId,archivedAt:null}});
      if(!asset||!business)throw new HttpError(422,"ASSET_NOT_READY","Owned processed asset required");
      const creative=await tx.creative.create({data:{
        ownerBusinessId:input.businessId,title:input.title,
        placement:input.placement.toUpperCase() as ScreenPlacement,mediaAssetId:asset.id}});
      await tx.auditEvent.create({data:{actorUserId:p.userId,
        action:"creative.created",resourceType:"creative",resourceId:creative.id}});
      return creative.id;
    });
    const c=await db.creative.findFirst({where:{
      id:result.resourceId,ownerBusinessId:input.businessId}});
    if(!c)throw new HttpError(404,"NOT_FOUND","Creative unavailable");
    res.status(201).json({data:creativeView(c)});
  }));
  router.get("/creatives",handler(async(req,res)=>{
    const p=await resolvePrincipal(req,db,settings);
    requireRole(p,"ADVERTISER","ADMIN");
    const raw=req.query.limit;
    const limit=raw===undefined?20:Number(raw);
    if(raw!==undefined&&(typeof raw!=="string"||!/^(?:[1-9]|[1-9][0-9]|100)$/.test(raw)))
      throw new HttpError(422,"VALIDATION_ERROR","Invalid limit");
    if(Object.keys(req.query).some(k=>!["limit","businessId","cursor","q","placement","approval"].includes(k)))
      throw new HttpError(422,"VALIDATION_ERROR","Unsupported query");
    const businessId=req.query.businessId;
    if(businessId!==undefined&&(typeof businessId!=="string"||!uuid.safeParse(businessId).success))
      throw new HttpError(422,"VALIDATION_ERROR","Invalid business ID");
    const q=req.query.q,placement=req.query.placement,approval=req.query.approval,cursor=req.query.cursor;
    if(q!==undefined&&(typeof q!=="string"||q.trim().length>100)||cursor!==undefined&&(typeof cursor!=="string"||!uuid.safeParse(cursor).success)||placement!==undefined&&(typeof placement!=="string"||!["bike_rear","car_interior","auto_rear","auto_side","car_rear","helmet"].includes(placement))||approval!==undefined&&(typeof approval!=="string"||!["pending","under_review","approved","rejected"].includes(approval)))throw new HttpError(422,"VALIDATION_ERROR","Invalid creative filters");
    const where:Prisma.CreativeWhereInput=p.role==="ADMIN"?
      {...(businessId?{ownerBusinessId:businessId as string}:{})}:{
      ownerBusinessId:businessId as string|undefined,
      business:{memberships:{some:{userId:p.userId,revokedAt:null}},
        archivedAt:null},
    };
    if(p.role==="ADVERTISER"&&businessId)await requireBusinessMembership(db,p,businessId as string);
    if(typeof q==="string"&&q.trim())where.title={contains:q.trim().replace(/[\\%_]/g,ch=>"\\"+ch),mode:"insensitive"};
    if(placement)where.placement=String(placement).toUpperCase() as ScreenPlacement;
    if(approval)where.approval=String(approval).toUpperCase() as "PENDING"|"UNDER_REVIEW"|"APPROVED"|"REJECTED";
    if(cursor){const anchor=await db.creative.findFirst({where:{AND:[where,{id:cursor as string}]},select:{id:true,createdAt:true}});if(!anchor)throw new HttpError(422,"VALIDATION_ERROR","Invalid creative cursor");where.AND=[{OR:[{createdAt:{lt:anchor.createdAt}},{createdAt:anchor.createdAt,id:{lt:anchor.id}}]}];}
    const list=await db.creative.findMany({where,take:limit+1,orderBy:[{createdAt:"desc"},{id:"desc"}],include:{asset:{select:{state:true,processedMimeType:true,displayAspectVerified:true,width:true,height:true,durationMs:true}}}});
    const page=list.slice(0,limit);
    res.set("Cache-Control","private, no-store").json({data:page.map(c=>({...creativeView(c),media:{...c.asset,state:c.asset.state.toLowerCase()}})),meta:{limit,nextCursor:list.length>limit?page.at(-1)?.id??null:null}});
  }));
  router.get("/creatives/:creativeId",handler(async(req,res)=>{
    const p=await resolvePrincipal(req,db,settings);
    requireRole(p,"ADVERTISER","ADMIN");
    const c=await db.creative.findUnique({where:{id:id(req,"creativeId")},
      include:{asset:{select:{state:true,processedMimeType:true,displayAspectVerified:true,width:true,height:true,durationMs:true}}}});
    if(!c)throw new HttpError(404,"NOT_FOUND","Creative not found");
    if(p.role==="ADVERTISER")await requireBusinessMembership(db,p,c.ownerBusinessId);
    res.set("Cache-Control","private, no-store").json({data:{...creativeView(c),media:{...c.asset,state:c.asset.state.toLowerCase()}}});
  }));
  router.get("/admin/creatives/:creativeId/preview-url",handler(async(req,res)=>{
    const p=await admin(req);const creativeId=id(req,"creativeId");
    requireIntegration(config.integrations,"cloudStorage");
    const c=await db.creative.findUnique({where:{id:creativeId},include:{asset:true}});
    if(!c||c.asset.state!=="READY"||!c.asset.processedKey||!c.asset.processedVersionId)
      throw new HttpError(404,"NOT_FOUND","Processed creative unavailable");
    const url=await storage.signedGet(c.asset.processedKey,c.asset.processedVersionId);
    await db.auditEvent.create({data:{actorUserId:p.userId,
      action:"creative.preview_accessed",resourceType:"creative",resourceId:creativeId}});
    res.set("Cache-Control","no-store").json({data:{url,expiresInSeconds:60}});
  }));
  router.post("/admin/creatives/:creativeId/decision",validateBody(reviewInput),handler(async(req,res)=>{
    const p=await admin(req);mutation(req,config,p,settings.secret);
    const creativeId=id(req,"creativeId"),input=reviewInput.parse(req.body);
    const result=await executeIdempotent(db,p,req.get("idempotency-key"),
      "/api/v1/admin/creatives/"+creativeId+"/decision","POST",input,async tx=>{
      const c=await tx.creative.findUnique({where:{id:creativeId},include:{asset:true}});
      if(!c||c.approval!=="PENDING")
        throw new HttpError(409,"CREATIVE_NOT_PENDING","Creative cannot be reviewed");
      if(c.asset.state!=="READY"||!c.asset.scannedAt||!c.asset.processedAt||
         !c.asset.sourceSha256||!c.asset.processedSha256||
         !c.asset.processedVersionId)
        throw new HttpError(422,"MEDIA_NOT_VERIFIED","Processed scanned media required");
      const decision=input.decision.toUpperCase() as "APPROVED"|"REJECTED";
      const change=await tx.creative.updateMany({where:{id:creativeId,approval:"PENDING"},
        data:{approval:decision,reviewedByUserId:p.userId,reviewedAt:new Date(),
          reviewReason:input.reason}});
      if(change.count!==1)throw new HttpError(409,"CREATIVE_REVIEW_RACE","Creative changed");
      await tx.creativeReview.create({data:{creativeId,adminUserId:p.userId,
        decision,reason:input.reason,sourceSha256:c.asset.sourceSha256,
        processedSha256:c.asset.processedSha256}});
      await tx.auditEvent.create({data:{actorUserId:p.userId,
        action:"creative.moderation_decision",resourceType:"creative",resourceId:creativeId,
        metadata:{decision:input.decision}}});
      await tx.outboxEvent.create({data:{aggregateType:"creative",aggregateId:creativeId,
        eventType:"creative.moderated",payload:{creativeId,decision:input.decision}}});
      return creativeId;
    });
    const c=await db.creative.findUniqueOrThrow({where:{id:result.resourceId}});
    res.status(201).json({data:creativeView(c)});
  }));
  return router;
}
