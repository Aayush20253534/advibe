import {Router,type Request,type Response,type NextFunction} from "express";
import {z} from "zod";
import type {AppConfig} from "../../config/env.js";
import type {AuthDependencies} from "../auth/routes.js";
import {requireBusinessMembership} from "../auth/policy.js";
import {admin,advertiser,mutation} from "../pricing/guard.js";
import {executeIdempotent} from "../drivers/idempotency.js";
import {HttpError} from "../../lib/http-error.js";
import {validateBody} from "../../middleware/validate.js";
import {bookingTokenRate,grantInput,quoteBmaBooking,requireTokenMode} from "./policy.js";

import {availableTokens,redeemHoldTokens} from "./redeem.js";
import {assertPilotScreenScope} from "../reservations/core.js";
import {reverseTokenBooking} from "./reverse.js";
import {availableBma} from "./bma-balance.js";
import {createBmaAdminRouter} from "./bma-admin.js";

const safe=(f:(q:Request,s:Response)=>Promise<void>)=>
 (q:Request,s:Response,n:NextFunction):void=>{void f(q,s).catch(n);};
const grantView=(g:{id:string;tokens:bigint;createdAt:Date})=>({
 id:g.id,tokens:g.tokens.toString(),createdAt:g.createdAt.toISOString(),
});

export function createTokenRouter(config:AppConfig,auth:AuthDependencies):Router{
 const router=Router(),{db,settings}=auth;
 router.use(createBmaAdminRouter(config,auth));
 const mode=()=>requireTokenMode(process.env.ADVERTISER_TOKENS_ENABLED,config.integrations.cashfree);
 const redemptionMode=()=>{
  mode();
  if(process.env.ADVERTISER_TOKEN_BOOKING_ENABLED!=="true"||
   (config.nodeEnv==="production"&&process.env.BOOKING_HOLDS_ENABLED!=="true"))
   throw new HttpError(503,"TOKEN_BOOKING_DISABLED","Token-funded booking is not enabled");
  return bookingTokenRate(process.env.ADVERTISER_TOKEN_BOOKING_PAISE_PER_UNIT);
 };
 const bmaSpendEnabled=()=>process.env.BMA_CAMPAIGN_REDEMPTION_ENABLED==="true";
 const requestBma=(req:Request)=>req.query.useBma==="true"&&bmaSpendEnabled();
 const previewFunding=async(userId:string,businessId:string,totalPaise:bigint,rate:bigint,useBma:boolean,
  existing?:{tokens:bigint;bmaCredits:bigint}|null)=>{
  const {balanceTokens,balanceBma}=await db.$transaction(async tx=>({
   balanceTokens:await availableTokens(tx,businessId),
   balanceBma:bmaSpendEnabled()?await availableBma(tx,userId):0n,
  }),{isolationLevel:"RepeatableRead"});
  const funding=existing??quoteBmaBooking(totalPaise,rate,useBma?balanceBma:0n);
  return {tokens:funding.tokens.toString(),balanceTokens:balanceTokens.toString(),
   bmaCredits:funding.bmaCredits.toString(),balanceBma:balanceBma.toString(),bmaSpendEnabled:bmaSpendEnabled()};
 };
 const wholeUnits=z.string().regex(/^(0|[1-9][0-9]{0,11})$/);
 const redemptionInput=z.strictObject({expectedTokens:wholeUnits,expectedBmaCredits:wholeUnits.optional(),
  useBma:z.boolean().optional()}).refine(value=>value.useBma===true
   ?value.expectedBmaCredits!==undefined&&(value.expectedTokens!=="0"||value.expectedBmaCredits!=="0")
   :value.expectedTokens!=="0"&&(value.expectedBmaCredits===undefined||value.expectedBmaCredits==="0"),
 {message:"Confirm the quoted operating token and BMA amounts"});
 const loadHold=async(req:Request)=>{
  const p=await advertiser(req,db,settings);
  const id=z.uuid().safeParse(req.params.holdId);
  if(!id.success)throw new HttpError(404,"NOT_FOUND","Hold unavailable");
  const hold=await db.reservationHold.findUnique({where:{id:id.data},include:{
   quote:true,business:true,paymentOrder:{select:{id:true}},tokenRedemption:true,
  }});
  if(!hold||hold.business.archivedAt)throw new HttpError(404,"NOT_FOUND","Hold unavailable");
  await requireBusinessMembership(db,p,hold.businessId,["OWNER","MANAGER"]);
  return {p,hold};
 };
 router.get("/pricing/quotes/:quoteId/token-booking",safe(async(req,res)=>{
  const p=await advertiser(req,db,settings),rate=redemptionMode();
  const id=z.uuid().safeParse(req.params.quoteId);
  if(!id.success)throw new HttpError(404,"NOT_FOUND","Quote unavailable");
  const quote=await db.priceQuote.findUnique({where:{id:id.data},include:{business:true}});
  if(!quote||quote.business.archivedAt||quote.currency!=="INR")
   throw new HttpError(404,"NOT_FOUND","Quote unavailable");
  await requireBusinessMembership(db,p,quote.businessId,["OWNER","MANAGER"]);
  const now=new Date();
  const hold=await db.reservationHold.findFirst({where:{quoteId:quote.id,
   businessId:quote.businessId,OR:[{state:"CONFIRMED",tokenRedemption:{isNot:null}},
    {state:"HELD",expiresAt:{gt:now},paymentOrder:{is:null}}]},
   orderBy:[{createdAt:"desc"},{id:"desc"}],include:{tokenRedemption:true}});
  if(config.nodeEnv==="production"&&!hold?.tokenRedemption&&quote.expiresAt>now)await assertPilotScreenScope(db,quote.screenIds);
  const funding=await previewFunding(p.userId,quote.businessId,quote.totalPaise,rate,requestBma(req),hold?.tokenRedemption);
  res.set("Cache-Control","no-store").json({data:{holdId:hold?.id??null,
   expiresAt:hold?.expiresAt.toISOString()??null,expired:quote.expiresAt<=now,
   ...funding,confirmed:!!hold?.tokenRedemption}});
 }));
 router.get("/reservations/holds/:holdId/token-redemption",safe(async(req,res)=>{
  const {p,hold}=await loadHold(req);
  const rate=redemptionMode(),now=new Date();
  if(hold.tokenRedemption&&hold.state!=="CONFIRMED")
   throw new HttpError(409,"TOKEN_BOOKING_REVERSED","Booking has been reversed");
  if(!hold.tokenRedemption&&(hold.state!=="HELD"||hold.expiresAt<=now||
   hold.quote.expiresAt<=now||hold.paymentOrder||hold.quote.currency!=="INR"))
   throw new HttpError(409,"RESERVATION_NOT_PAYABLE","Active priced hold required");
  if(config.nodeEnv==="production"&&!hold.tokenRedemption)await assertPilotScreenScope(db,hold.quote.screenIds);
  const funding=await previewFunding(p.userId,hold.businessId,hold.quote.totalPaise,rate,requestBma(req),hold.tokenRedemption);
  res.set("Cache-Control","no-store").json({data:{holdId:hold.id,...funding,confirmed:!!hold.tokenRedemption}});
 }));
 router.post("/reservations/holds/:holdId/token-redemption",validateBody(redemptionInput),safe(async(req,res)=>{
  const {p,hold}=await loadHold(req);
  mutation(req,config,p,settings.secret);
  const rate=redemptionMode(),input=redemptionInput.parse(req.body);
  if(input.useBma&&!bmaSpendEnabled())throw new HttpError(503,"BMA_BOOKING_DISABLED","Campaign booking with BMA is not enabled");
  const result=await executeIdempotent(db,p,req.get("idempotency-key"),
   "/api/v1/reservations/holds/:holdId/token-redemption","POST",{...input,holdId:hold.id},
   tx=>redeemHoldTokens(tx,{holdId:hold.id,businessId:hold.businessId,userId:p.userId,rate,
    expectedTokens:BigInt(input.expectedTokens),expectedBmaCredits:BigInt(input.expectedBmaCredits??"0"),
    useBma:input.useBma===true,pilotOnly:config.nodeEnv==="production"}));
  const debit=await db.advertiserTokenRedemption.findUniqueOrThrow({where:{id:result.resourceId},include:{reversal:true}});
  if(debit.reversal)throw new HttpError(409,"TOKEN_BOOKING_REVERSED","Booking has been reversed");
  res.set("Cache-Control","no-store").status(result.replayed?200:201).json({
   data:{id:debit.id,holdId:debit.holdId,tokens:debit.tokens.toString(),bmaCredits:debit.bmaCredits.toString(),confirmed:true},
  });
 }));
 const reversalInput=z.strictObject({reason:z.string().trim().min(10).max(240)});
 router.post("/admin/reservations/holds/:holdId/token-reversal",validateBody(reversalInput),safe(async(req,res)=>{
  const p=await admin(req,db,settings);
  mutation(req,config,p,settings.secret);mode();
  if(process.env.ADVERTISER_TOKEN_REVERSALS_ENABLED!=="true")
   throw new HttpError(503,"TOKEN_REVERSALS_DISABLED","Token booking reversals are not enabled");
  if(!p.mfaVerifiedAt)throw new HttpError(403,"TOKEN_REVERSAL_MFA_REQUIRED","Admin MFA required");
  const id=z.uuid().safeParse(req.params.holdId);
  if(!id.success)throw new HttpError(404,"NOT_FOUND","Hold unavailable");
  const input=reversalInput.parse(req.body);
  const result=await executeIdempotent(db,p,req.get("idempotency-key"),
   "/api/v1/admin/reservations/holds/:holdId/token-reversal","POST",{...input,holdId:id.data},
   tx=>reverseTokenBooking(tx,id.data,p.userId,input.reason));
  const reversal=await db.advertiserTokenReversal.findUniqueOrThrow({where:{id:result.resourceId},
   include:{redemption:true}});
  res.set("Cache-Control","no-store").status(result.replayed?200:201).json({
   data:{id:reversal.id,holdId:reversal.redemption.holdId,restoredTokens:reversal.redemption.tokens.toString(),reversedBmaCredits:reversal.redemption.bmaCredits.toString()},
  });
 }));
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
  const {balanceTokens,recentGrants}=await db.$transaction(async tx=>({
   balanceTokens:await availableTokens(tx,active.id),
   recentGrants:await tx.advertiserTokenGrant.findMany({where:{businessId:active.id},
    orderBy:[{createdAt:"desc"},{id:"desc"}],take:20,
    select:{id:true,tokens:true,createdAt:true}}),
  }),{isolationLevel:"RepeatableRead"});
  let availableFundsPaise:string|null=null;
  try {availableFundsPaise=(balanceTokens*bookingTokenRate(process.env.ADVERTISER_TOKEN_BOOKING_PAISE_PER_UNIT)).toString();}
  catch(error){if(!(error instanceof HttpError))throw error;}
  let bookingRedemptionEnabled=false;
  try {redemptionMode();bookingRedemptionEnabled=true;} catch (error) {if(!(error instanceof HttpError))throw error;}
  res.set("Cache-Control","no-store").json({data:{
   balanceTokens:balanceTokens.toString(),availableFundsPaise,
   unit:"TOKEN",cashValue:null,bookingRedemptionEnabled,
   recentGrants:recentGrants.map(grantView),
  }});
 }));
 return router;
}
