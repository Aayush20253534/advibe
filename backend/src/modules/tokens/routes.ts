import {Router,type Request,type Response,type NextFunction} from "express";
import {z} from "zod";
import type {AppConfig} from "../../config/env.js";
import type {AuthDependencies} from "../auth/routes.js";
import {requireBusinessMembership} from "../auth/policy.js";
import {admin,advertiser,mutation} from "../pricing/guard.js";
import {executeIdempotent} from "../drivers/idempotency.js";
import {HttpError} from "../../lib/http-error.js";
import {validateBody} from "../../middleware/validate.js";
import {grantInput,requireTokenMode} from "./policy.js";

const safe=(f:(q:Request,s:Response)=>Promise<void>)=>
 (q:Request,s:Response,n:NextFunction):void=>{void f(q,s).catch(n);};
const grantView=(g:{id:string;tokens:bigint;createdAt:Date})=>({
 id:g.id,tokens:g.tokens.toString(),createdAt:g.createdAt.toISOString(),
});

export function createTokenRouter(config:AppConfig,auth:AuthDependencies):Router{
 const router=Router(),{db,settings}=auth;
 const mode=()=>requireTokenMode(process.env.ADVERTISER_TOKENS_ENABLED,config.integrations.cashfree);
 router.get("/admin/token-grants",safe(async(req,res)=>{
  const p=await admin(req,db,settings);
  mode();
  if(!p.mfaVerifiedAt)throw new HttpError(403,"TOKEN_GRANT_MFA_REQUIRED","Admin MFA is required for token grants");
  if(req.query.businessId===undefined){res.set("Cache-Control","no-store").json({data:{enabled:true}});return;}
  const businessId=z.uuid().safeParse(req.query.businessId);
  if(!businessId.success)throw new HttpError(422,"VALIDATION_ERROR","Enter a valid advertiser business ID");
  const business=await db.business.findFirst({where:{
   id:businessId.data,archivedAt:null,owner:{role:"ADVERTISER",status:"ACTIVE",
    advertiserKycStatus:"APPROVED",advertiserKycApprovedAt:{not:null}},
  },select:{id:true,displayName:true}});
  if(!business)throw new HttpError(404,"NOT_FOUND","Eligible advertiser business not found");
  res.set("Cache-Control","no-store").json({data:{enabled:true,business}});
 }));
 router.post("/admin/token-grants",validateBody(grantInput),safe(async(req,res)=>{
  const p=await admin(req,db,settings);
  mutation(req,config,p,settings.secret);
  if(!p.mfaVerifiedAt)throw new HttpError(403,"TOKEN_GRANT_MFA_REQUIRED","Admin MFA is required for token grants");
  mode();
  const input=grantInput.parse(req.body);
  const result=await executeIdempotent(db,p,req.get("idempotency-key"),
   "/api/v1/admin/token-grants","POST",input,async tx=>{
    const business=await tx.business.findFirst({where:{
     id:input.businessId,archivedAt:null,owner:{role:"ADVERTISER",status:"ACTIVE",
      advertiserKycStatus:"APPROVED",advertiserKycApprovedAt:{not:null}},
    },select:{id:true}});
    if(!business)throw new HttpError(404,"NOT_FOUND","Eligible advertiser business not found");
    const grant=await tx.advertiserTokenGrant.create({data:{
     businessId:business.id,actorUserId:p.userId,tokens:BigInt(input.tokens),
     reason:input.reason,reference:input.reference,
    }});
    await tx.auditEvent.create({data:{
     actorUserId:p.userId,action:"admin.advertiser_tokens_granted",
     resourceType:"advertiser_token_grant",resourceId:grant.id,
     metadata:{businessId:business.id,tokens:input.tokens,reference:input.reference},
    }});
    return grant.id;
   });
  const grant=await db.advertiserTokenGrant.findUniqueOrThrow({where:{id:result.resourceId}});
  res.set("Cache-Control","no-store").status(result.replayed?200:201).json({
   data:{...grantView(grant),businessId:grant.businessId,reference:grant.reference},
  });
 }));
 router.get("/me/token-wallet/:businessId",safe(async(req,res)=>{
  const p=await advertiser(req,db,settings);
  const businessId=z.uuid().safeParse(req.params.businessId);
  if(!businessId.success)throw new HttpError(404,"NOT_FOUND","Business not found");
  await requireBusinessMembership(db,p,businessId.data,["OWNER","MANAGER"]);
  mode();
  const active=await db.business.findFirst({where:{id:businessId.data,archivedAt:null},select:{id:true}});
  if(!active)throw new HttpError(404,"NOT_FOUND","Business not found");
  const [balance,recentGrants]=await db.$transaction([
   db.advertiserTokenGrant.aggregate({where:{businessId:active.id},_sum:{tokens:true}}),
   db.advertiserTokenGrant.findMany({where:{businessId:active.id},
    orderBy:[{createdAt:"desc"},{id:"desc"}],take:20,
    select:{id:true,tokens:true,createdAt:true}}),
  ],{isolationLevel:"RepeatableRead"});
  res.set("Cache-Control","no-store").json({data:{
   balanceTokens:(balance._sum.tokens??0n).toString(),
   unit:"TOKEN",cashValue:null,bookingRedemptionEnabled:false,
   recentGrants:recentGrants.map(grantView),
  }});
 }));
 return router;
}
