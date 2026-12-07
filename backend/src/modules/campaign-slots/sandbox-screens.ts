import {Router,type Request,type Response,type NextFunction} from "express";
import type {Prisma} from "@prisma/client";
import {z} from "zod";
import type {AppConfig} from "../../config/env.js";
import {HttpError} from "../../lib/http-error.js";
import {serializableTransaction} from "../../db/transaction.js";
import {validateBody} from "../../middleware/validate.js";
import type {AuthDependencies} from "../auth/routes.js";
import {executeIdempotent} from "../drivers/idempotency.js";
import {admin,mutation} from "../pricing/guard.js";

const safe=(f:(req:Request,res:Response)=>Promise<unknown>)=>(req:Request,res:Response,next:NextFunction)=>{void f(req,res).catch(next);};
const route="/admin/campaign-slots/sandbox-screens";
const createInput=z.strictObject({
 areaId:z.uuid(),
 label:z.string().trim().min(2).max(100).refine(s=>!/\p{C}/u.test(s),"Use a single printable screen label"),
});
const statusInput=z.strictObject({expectedEnabled:z.boolean(),enabled:z.boolean()})
 .refine(value=>value.expectedEnabled!==value.enabled,{message:"Screen state must change"});
const listInput=z.strictObject({areaId:z.uuid().optional(),cursor:z.uuid().optional()});
const fields={id:true,areaId:true,label:true,enabled:true,createdAt:true,updatedAt:true,
 area:{select:{name:true,state:true,city:{select:{name:true,state:true}}}}} as const;
type Screen=Prisma.SandboxBikeScreenGetPayload<{select:typeof fields}>;
const view=({area,...screen}:Screen)=>({...screen,simulated:true as const,areaName:area.name,cityName:area.city.name,
 areaPublished:area.state==="PUBLISHED"&&area.city.state==="PUBLISHED"});

async function requirePublishedArea(tx:Prisma.TransactionClient,areaId:string){
 if(!await tx.zone.findFirst({where:{id:areaId,state:"PUBLISHED",city:{state:"PUBLISHED"}},select:{id:true}}))
  throw new HttpError(404,"SANDBOX_AREA_UNAVAILABLE","Select a published area in a published city.");
}

export function createSandboxScreensRouter(config:AppConfig,{db,settings}:AuthDependencies){
 const router=Router();
 // Legacy simulator is retained for isolated development/tests only.
 if(config.nodeEnv==="production")return router;
 const principal=async(req:Request)=>{
  const p=await admin(req,db,settings);
  if(!p.mfaVerifiedAt)throw new HttpError(403,"MFA_REQUIRED","Authenticator verification is required for planned screens.");
  return p;
 };
 router.get("/admin/campaign-slots/sandbox-screens",safe(async(req,res)=>{
  await principal(req);
  const input=listInput.safeParse(req.query);
  if(!input.success)throw new HttpError(422,"VALIDATION_ERROR","Invalid planned screen filters.");
  const {areaId,cursor}=input.data;
  const rows=await db.sandboxBikeScreen.findMany({where:{...(areaId?{areaId}:{}),...(cursor?{id:{gt:cursor}}:{})},
   orderBy:{id:"asc"},take:51,select:fields});
  const data=rows.slice(0,50).map(view);
  return res.set("Cache-Control","private, no-store").json({data,meta:{nextCursor:rows.length>50?data[49]?.id:null}});
 }));
 router.post("/admin/campaign-slots/sandbox-screens",validateBody(createInput),safe(async(req,res)=>{
  const p=await principal(req);mutation(req,config,p,settings.secret);
  const input=createInput.parse(req.body);
  const result=await executeIdempotent(db,p,req.get("idempotency-key"),route,"POST",input,async tx=>{
   await requirePublishedArea(tx,input.areaId);
   const row=await tx.sandboxBikeScreen.create({data:{areaId:input.areaId,label:input.label},select:{id:true}});
   await tx.auditEvent.create({data:{actorUserId:p.userId,action:"admin.sandbox_bike_screen_added",
    resourceType:"sandbox_bike_screen",resourceId:row.id,metadata:{areaId:input.areaId,simulated:true}}});
   return row.id;
  });
  const row=await db.sandboxBikeScreen.findUniqueOrThrow({where:{id:result.resourceId},select:fields});
  return res.status(result.replayed?200:201).set("Cache-Control","private, no-store").json({data:view(row)});
 }));
 router.patch("/admin/campaign-slots/sandbox-screens/:screenId",validateBody(statusInput),safe(async(req,res)=>{
  const p=await principal(req);mutation(req,config,p,settings.secret);
  const id=z.uuid().safeParse(req.params.screenId),input=statusInput.parse(req.body);
  if(!id.success)throw new HttpError(404,"SANDBOX_SCREEN_UNAVAILABLE","Planned screen not found.");
  const row=await serializableTransaction(db,async tx=>{
   const prior=await tx.sandboxBikeScreen.findUnique({where:{id:id.data},select:{areaId:true,enabled:true}});
   if(!prior)throw new HttpError(404,"SANDBOX_SCREEN_UNAVAILABLE","Planned screen not found.");
   if(input.expectedEnabled!==prior.enabled)throw new HttpError(409,"SANDBOX_SCREEN_CHANGED","This planned screen changed. Refresh and try again.");
   if(input.enabled)await requirePublishedArea(tx,prior.areaId);
   const changed=await tx.sandboxBikeScreen.updateMany({where:{id:id.data,enabled:input.expectedEnabled},data:{enabled:input.enabled}});
   if(changed.count!==1)throw new HttpError(409,"SANDBOX_SCREEN_CHANGED","This planned screen changed. Refresh and try again.");
   await tx.auditEvent.create({data:{actorUserId:p.userId,action:input.enabled?"admin.sandbox_bike_screen_restored":"admin.sandbox_bike_screen_removed",
    resourceType:"sandbox_bike_screen",resourceId:id.data,metadata:{areaId:prior.areaId,simulated:true,enabled:input.enabled}}});
   return tx.sandboxBikeScreen.findUniqueOrThrow({where:{id:id.data},select:fields});
  });
  return res.set("Cache-Control","private, no-store").json({data:view(row)});
 }));
 return router;
}
