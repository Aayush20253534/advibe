import {Router,type Request,type Response,type NextFunction} from "express";
import type {Prisma} from "@prisma/client";
import {z} from "zod";
import type {AppConfig} from "../../config/env.js";
import {lockSavedGeography} from "../geo/deletion.js";
import {serializableTransaction} from "../../db/transaction.js";
import {HttpError} from "../../lib/http-error.js";
import {validateBody} from "../../middleware/validate.js";
import type {AuthDependencies} from "../auth/routes.js";
import {resolvePrincipal,requireRole,type AuthPrincipal} from "../auth/policy.js";
import {executeIdempotent} from "../drivers/idempotency.js";
import {mutation} from "../pricing/guard.js";
import {bookingTokenRate,quoteBookingTokens,requireTokenMode} from "../tokens/policy.js";
import {BMA_PROMOTIONAL_VALUE_PAISE} from "../tokens/account-id.js";
import {allocateBma,availableBma,bmaCreditGrants,sumBmaGrants} from "../tokens/bma-balance.js";
import {availableTokens} from "../tokens/redeem.js";
import {configuredStudio,estimateInput,requestInput,resolveStudioDistribution,studioEstimate} from "./catalogue.js";

const uuid=z.string().uuid();
const review=z.strictObject({decision:z.enum(["REVIEWED","DECLINED"]),reason:z.string().trim().min(5).max(320)});
const wholePaise=z.string().regex(/^[1-9][0-9]{0,11}$/).refine(v=>BigInt(v)<=100_000_000_000n);
const issueQuote=z.strictObject({totalPaise:wholePaise,terms:z.string().trim().min(10).max(320),artworkHandoffConfirmed:z.boolean().optional()});
const payQuote=z.strictObject({expectedTotalPaise:wholePaise,expectedTokens:wholePaise});
const payBmaQuote=z.strictObject({expectedTotalPaise:wholePaise,expectedBmaCredits:wholePaise});
const quoteSummary={totalPaise:true,terms:true,expiresAt:true,artworkHandoffConfirmed:true,
 payment:{select:{id:true,tokens:true,createdAt:true}},bmaPayment:{select:{id:true,credits:true,createdAt:true}}} as const;
type QuoteView=Prisma.StudioFinalQuoteGetPayload<{select:typeof quoteSummary}>;
const publicQuote=(row:QuoteView)=>({...row,expired:!row.payment&&!row.bmaPayment&&row.expiresAt<=new Date(),totalPaise:row.totalPaise.toString(),
 payment:row.payment?{...row.payment,tokens:row.payment.tokens.toString()}:null,
 bmaPayment:row.bmaPayment?{...row.bmaPayment,credits:row.bmaPayment.credits.toString()}:null});
const quantityCheck=z.object({quantity:z.number().int().min(1000).max(100_000)});
const bmaPaise=BigInt(BMA_PROMOTIONAL_VALUE_PAISE);
const bmaPrice=(amount:bigint)=>{
 if(amount<bmaPaise||amount%bmaPaise!==0n)
  throw new HttpError(422,"STUDIO_BMA_WHOLE_CREDITS","A BMA Studio quote must have a whole-rupee total.");
 return amount/bmaPaise;
};
const requireOrderQuantity=(estimate:Prisma.JsonValue)=>{
 if(!quantityCheck.safeParse(estimate).success)
  throw new HttpError(409,"STUDIO_QUANTITY_INVALID","Studio BMA checkout requires a verified order quantity of at least 1,000 units.");
};
const requireArtwork=(quote:QuoteView)=>{
 if(!quote.artworkHandoffConfirmed)
  throw new HttpError(409,"STUDIO_ARTWORK_HANDOFF_REQUIRED","Studio must confirm receipt of your print-ready artwork before BMA checkout.");
};
const requireUnexpired=(quote:QuoteView,now:Date)=>{
 if(quote.expiresAt<=now)throw new HttpError(409,"STUDIO_QUOTE_EXPIRED","This Studio quote has expired");
};
const safe=(f:(req:Request,res:Response)=>Promise<unknown>)=>(req:Request,res:Response,next:NextFunction)=>{void f(req,res).catch(next);};
const summary={id:true,businessId:true,designName:true,status:true,estimate:true,createdAt:true,reviewedAt:true} as const;
const pending=(status:string)=>status==="REQUESTED";

async function membership(db:Prisma.TransactionClient,p:AuthPrincipal,businessId:string,write=false){
 const item=await db.businessMembership.findUnique({
  where:{businessId_userId:{businessId,userId:p.userId}},
  select:{role:true,revokedAt:true,business:{select:{archivedAt:true}}},
 });
 if(!item||item.revokedAt||item.business.archivedAt!==null||(write&&item.role==="VIEWER"))
  throw new HttpError(404,"NOT_FOUND","Business not found");
 return item.role;
}

async function requireOwner(db:Prisma.TransactionClient,p:AuthPrincipal,businessId:string){
 const business=await db.business.findFirst({where:{id:businessId,ownerUserId:p.userId,archivedAt:null,
  memberships:{some:{userId:p.userId,role:"OWNER",revokedAt:null}}},select:{id:true}});
 if(!business)throw new HttpError(404,"NOT_FOUND","Business not found");
}

export function createStudioRouter(config:AppConfig,auth:AuthDependencies):Router{
 const router=Router(),{db,settings}=auth;
 const checkoutRate=()=>{
  requireTokenMode(process.env.ADVERTISER_TOKENS_ENABLED,config.integrations.cashfree);
  if(process.env.ADVERTISER_TOKEN_BOOKING_ENABLED!=="true")
   throw new HttpError(503,"STUDIO_CHECKOUT_DISABLED","Studio payment with operating tokens is not enabled");
  return bookingTokenRate(process.env.ADVERTISER_TOKEN_BOOKING_PAISE_PER_UNIT);
 };
 const advertiser=async (req:Request)=>{
  const p=await resolvePrincipal(req,db,settings);requireRole(p,"ADVERTISER");return p;
 };
 const reviewer=async(req:Request)=>{
  const p=await resolvePrincipal(req,db,settings);requireRole(p,"ADMIN");
  if(!p.mfaVerifiedAt)throw new HttpError(403,"MFA_REQUIRED","Authenticator verification is required to review merchandise requests");
  return p;
 };
 const businessParam=(req:Request)=>{const value=uuid.safeParse(req.params.businessId);
  if(!value.success)throw new HttpError(404,"NOT_FOUND","Business not found");return value.data;};
 const requestParam=(req:Request)=>{const value=uuid.safeParse(req.params.requestId);
  if(!value.success)throw new HttpError(404,"NOT_FOUND","Quote request not found");return value.data;};
 const send=(res:Response,data:unknown,status=200)=>res.status(status).set("Cache-Control","private, no-store").json({data});

 router.get("/businesses/:businessId/studio/catalogue",safe(async(req,res)=>{
  const p=await advertiser(req),businessId=businessParam(req);
  const role=await membership(db,p,businessId);const configured=configuredStudio();
  if(!configured)return send(res,{version:null,variants:[],requestsEnabled:false});
  const cities=await db.city.findMany({where:{state:"PUBLISHED",OR:[{isPilot:true},{zones:{some:{state:"PUBLISHED",studioEnabled:true}}}]},select:{id:true,slug:true,name:true,isPilot:true,
   zones:{where:{state:"PUBLISHED",studioEnabled:true},select:{id:true,name:true},orderBy:[{name:"asc"},{id:"asc"}]}},
   orderBy:[{isPilot:"desc"},{name:"asc"},{id:"asc"}]});
  const pilot=cities.find(city=>city.isPilot);
  return send(res,{...configured,distributionCities:cities.map(({id,name,slug,zones})=>({id,name,slug,zones})),
   pilotCity:pilot?{slug:pilot.slug,name:pilot.name}:null,publishedAreas:pilot?.zones.map(zone=>zone.name)??[],
   requestsEnabled:configured.requestsEnabled&&role!=="VIEWER"});
 }));
 router.post("/businesses/:businessId/studio/estimate",validateBody(estimateInput),safe(async(req,res)=>{
  const p=await advertiser(req),businessId=businessParam(req);mutation(req,config,p,settings.secret);
  await membership(db,p,businessId);
  const catalogue=configuredStudio();
  if(!catalogue)throw new HttpError(503,"STUDIO_ESTIMATES_DISABLED","Merchandise estimates are not configured");
  const input=estimateInput.parse(req.body);
  const distribution=await db.$transaction(tx=>resolveStudioDistribution(tx,input),{isolationLevel:"RepeatableRead"});
  return send(res,studioEstimate(catalogue,input,businessId,distribution));
 }));
 router.get("/businesses/:businessId/studio/quote-requests",safe(async(req,res)=>{
  const p=await advertiser(req),businessId=businessParam(req);
  await membership(db,p,businessId,true);
  const cursor=req.query.cursor===undefined?undefined:uuid.safeParse(req.query.cursor);
  const view=req.query.view;
  if((cursor&&!cursor.success)||(view!==undefined&&view!=="paid"&&view!=="open"))
   throw new HttpError(422,"VALIDATION_ERROR","Invalid Studio history filter");
  const where={businessId,...(view==="paid"?{OR:[{finalQuote:{is:{payment:{isNot:null}}}},{finalQuote:{is:{bmaPayment:{isNot:null}}}}]}:
   view==="open"?{OR:[{finalQuote:{is:null}},{finalQuote:{is:{payment:{is:null},bmaPayment:{is:null}}}}]}:{})} satisfies Prisma.StudioQuoteRequestWhereInput;
  if(cursor?.success&&!await db.studioQuoteRequest.findFirst({where:{...where,id:cursor.data},select:{id:true}}))
   throw new HttpError(404,"NOT_FOUND","Studio history position not found");
  const rows=await db.studioQuoteRequest.findMany({where,orderBy:[{createdAt:"desc"},{id:"desc"}],
   ...(cursor?.success?{cursor:{id:cursor.data},skip:1}:{}),take:26,select:{...summary,finalQuote:{select:quoteSummary}}});
  const page=rows.slice(0,25).map(row=>({...row,finalQuote:row.finalQuote?publicQuote(row.finalQuote):null}));
  return res.status(200).set("Cache-Control","private, no-store").json({data:page,meta:{nextCursor:rows.length>25?page[24]?.id:null}});
 }));
 router.post("/businesses/:businessId/studio/quote-requests",validateBody(requestInput),safe(async(req,res)=>{
  const p=await advertiser(req),businessId=businessParam(req);mutation(req,config,p,settings.secret);
  await membership(db,p,businessId,true);
  const input=requestInput.parse(req.body);
  const result=await executeIdempotent(db,p,req.get("idempotency-key"),"/businesses/"+businessId+"/studio/quote-requests","POST",input,async tx=>{
   await membership(tx,p,businessId,true);
   const catalogue=configuredStudio();
   if(!catalogue?.requestsEnabled)throw new HttpError(503,"STUDIO_REQUESTS_DISABLED","Merchandise quote requests are not enabled");
   const distribution=await resolveStudioDistribution(tx,input);
   await lockSavedGeography(tx,distribution.zones.map(area=>area.id),distribution.id);
   const estimate=studioEstimate(catalogue,input,businessId,distribution);
   if(input.fingerprint!==estimate.fingerprint)
    throw new HttpError(409,"STUDIO_ESTIMATE_CHANGED","Refresh the estimate before requesting a review");
   const row=await tx.studioQuoteRequest.create({data:{businessId,createdById:p.userId,
    designName:input.designName,estimate}});
   await tx.auditEvent.create({data:{actorUserId:p.userId,action:"studio.quote_requested",resourceType:"studio_quote_request",resourceId:row.id}});
   return row.id;
  });
  const row=await db.studioQuoteRequest.findFirst({where:{id:result.resourceId,businessId},select:summary});
  if(!row)throw new HttpError(404,"NOT_FOUND","Quote request not found");
  return send(res,row,result.replayed?200:201);
 }));

 const checkoutQuote=(tx:Prisma.TransactionClient,businessId:string,requestId:string)=>
  tx.studioFinalQuote.findFirst({where:{quoteRequestId:requestId,request:{businessId,status:"REVIEWED"}},select:quoteSummary});
 router.get("/businesses/:businessId/studio/quote-requests/:requestId/checkout",safe(async(req,res)=>{
  const p=await advertiser(req),businessId=businessParam(req),requestId=requestParam(req);
  const preview=await db.$transaction(async tx=>{
   await membership(tx,p,businessId,true);
   const quote=await checkoutQuote(tx,businessId,requestId);
   if(!quote)throw new HttpError(404,"NOT_FOUND","Final Studio quote not found");
   const view=publicQuote(quote);
   if(quote.payment||quote.bmaPayment)return {...view,tokens:null,balanceTokens:null};
   if(quote.artworkHandoffConfirmed)
    throw new HttpError(409,"STUDIO_BMA_ONLY","This final Studio quote is payable with BMA only.");
   if(quote.expiresAt<=new Date())throw new HttpError(409,"STUDIO_QUOTE_EXPIRED","This Studio quote has expired");
   const rate=checkoutRate();
   return {...view,tokens:quoteBookingTokens(quote.totalPaise,rate).toString(),
    balanceTokens:(await availableTokens(tx,businessId)).toString()};
  },{isolationLevel:"RepeatableRead"});
  return send(res,preview);
 }));
 router.post("/businesses/:businessId/studio/quote-requests/:requestId/checkout",validateBody(payQuote),safe(async(req,res)=>{
  const p=await advertiser(req),businessId=businessParam(req),requestId=requestParam(req);
  mutation(req,config,p,settings.secret);
  await membership(db,p,businessId,true);
  const input=payQuote.parse(req.body);
  const result=await executeIdempotent(db,p,req.get("idempotency-key"),
   "/businesses/"+businessId+"/studio/quote-requests/"+requestId+"/checkout","POST",input,async tx=>{
    await membership(tx,p,businessId,true);
    const quote=await checkoutQuote(tx,businessId,requestId);
    if(!quote)throw new HttpError(404,"NOT_FOUND","Final Studio quote not found");
    if(quote.payment||quote.bmaPayment)throw new HttpError(409,"STUDIO_ALREADY_PAID","This Studio quote has already been paid");
    if(quote.artworkHandoffConfirmed)
     throw new HttpError(409,"STUDIO_BMA_ONLY","This final Studio quote is payable with BMA only.");
    const rate=checkoutRate(),tokens=quoteBookingTokens(quote.totalPaise,rate);
    if(input.expectedTokens!==tokens.toString()||input.expectedTotalPaise!==quote.totalPaise.toString())
     throw new HttpError(409,"STUDIO_PRICE_CHANGED","Review the current Studio price before confirming");
    if(await availableTokens(tx,businessId)<tokens)
     throw new HttpError(409,"INSUFFICIENT_TOKENS","Not enough operating tokens for this Studio quote");
    const now=new Date();
    if(quote.expiresAt<=now)throw new HttpError(409,"STUDIO_QUOTE_EXPIRED","This Studio quote has expired");
    const payment=await tx.studioTokenPayment.create({data:{quoteRequestId:requestId,actorUserId:p.userId,tokens,
     paisePerToken:rate,createdAt:now}});
    await tx.auditEvent.create({data:{actorUserId:p.userId,action:"studio.token_payment_confirmed",
     resourceType:"studio_quote_request",resourceId:requestId,
     metadata:{paymentId:payment.id,totalPaise:quote.totalPaise.toString(),tokens:tokens.toString()}}});
    return payment.id;
   });
  const quote=await checkoutQuote(db,businessId,requestId);
  if(!quote?.payment||quote.payment.id!==result.resourceId)throw new HttpError(404,"NOT_FOUND","Studio receipt not found");
  return send(res,publicQuote(quote),result.replayed?200:201);
 }));

 const bmaQuote=(tx:Prisma.TransactionClient,businessId:string,requestId:string)=>
  tx.studioFinalQuote.findFirst({where:{quoteRequestId:requestId,request:{businessId,status:"REVIEWED"}},
   select:{...quoteSummary,request:{select:{estimate:true}}}});
 router.get("/businesses/:businessId/studio/quote-requests/:requestId/bma-checkout",safe(async(req,res)=>{
  const p=await advertiser(req),businessId=businessParam(req),requestId=requestParam(req);
  const preview=await db.$transaction(async tx=>{
   await requireOwner(tx,p,businessId);
   const quote=await bmaQuote(tx,businessId,requestId);
   if(!quote)throw new HttpError(404,"NOT_FOUND","Final Studio quote not found");
   const {request,...final}=quote,view=publicQuote(final);
   if(final.payment||final.bmaPayment)return {...view,bmaCredits:null,balanceBmaCredits:null};
   requireArtwork(final);
   requireOrderQuantity(request.estimate);
   const now=new Date();requireUnexpired(final,now);
   return {...view,bmaCredits:bmaPrice(final.totalPaise).toString(),balanceBmaCredits:(await availableBma(tx,p.userId,now)).toString()};
  },{isolationLevel:"RepeatableRead"});
  return send(res,preview);
 }));
 router.post("/businesses/:businessId/studio/quote-requests/:requestId/bma-checkout",validateBody(payBmaQuote),safe(async(req,res)=>{
  const p=await advertiser(req),businessId=businessParam(req),requestId=requestParam(req);
  mutation(req,config,p,settings.secret);
  await requireOwner(db,p,businessId);
  const input=payBmaQuote.parse(req.body);
  const result=await executeIdempotent(db,p,req.get("idempotency-key"),
   "/businesses/"+businessId+"/studio/quote-requests/"+requestId+"/bma-checkout","POST",input,async tx=>{
    await requireOwner(tx,p,businessId);
    const quote=await bmaQuote(tx,businessId,requestId);
    if(!quote)throw new HttpError(404,"NOT_FOUND","Final Studio quote not found");
    if(quote.payment||quote.bmaPayment)throw new HttpError(409,"STUDIO_ALREADY_PAID","This Studio quote has already been paid");
    requireArtwork(quote);requireOrderQuantity(quote.request.estimate);
    const credits=bmaPrice(quote.totalPaise);
    if(input.expectedBmaCredits!==credits.toString()||input.expectedTotalPaise!==quote.totalPaise.toString())
     throw new HttpError(409,"STUDIO_PRICE_CHANGED","Review the current Studio price before confirming");
    const start=new Date();requireUnexpired(quote,start);
    const grants=await bmaCreditGrants(tx,p.userId,start);
    const now=new Date();requireUnexpired(quote,now);
    const usable=grants.filter(grant=>!grant.expiresAt||grant.expiresAt>now);
    if(sumBmaGrants(usable)<credits)
     throw new HttpError(409,"INSUFFICIENT_BMA","Not enough BMA credits for this Studio quote.");
    const allocations=allocateBma(usable,credits,p.userId).map(({sourceKind,sourceId,credits})=>({sourceKind,sourceId,credits}));
    const payment=await tx.studioBmaPayment.create({data:{quoteRequestId:requestId,actorUserId:p.userId,credits,createdAt:now}});
    await tx.studioBmaAllocation.createMany({data:allocations.map(allocation=>({...allocation,paymentId:payment.id}))});
    await tx.auditEvent.create({data:{actorUserId:p.userId,action:"studio.bma_payment_confirmed",
     resourceType:"studio_quote_request",resourceId:requestId,
     metadata:{paymentId:payment.id,totalPaise:quote.totalPaise.toString(),credits:credits.toString()}}});
    return payment.id;
   });
  const quote=await checkoutQuote(db,businessId,requestId);
  if(!quote?.bmaPayment||quote.bmaPayment.id!==result.resourceId)
   throw new HttpError(404,"NOT_FOUND","Studio receipt not found");
  return send(res,publicQuote(quote),result.replayed?200:201);
 }));

 router.get("/admin/studio/quote-requests",safe(async(req,res)=>{
  await reviewer(req);
  const cursor=req.query.cursor===undefined?undefined:uuid.safeParse(req.query.cursor);
  if(cursor&&!cursor.success)throw new HttpError(422,"VALIDATION_ERROR","Invalid review cursor");
  const rows=await db.studioQuoteRequest.findMany({where:{status:{in:["REQUESTED","REVIEWED"]},finalQuote:{is:null},OR:[{status:"REQUESTED"},{business:{archivedAt:null}}]},
   orderBy:[{createdAt:"asc"},{id:"asc"}],take:51,
   ...(cursor?.success?{cursor:{id:cursor.data},skip:1}:{}),
   select:{...summary,business:{select:{displayName:true,archivedAt:true}}}});
  return send(res,{requests:rows.slice(0,50),nextCursor:rows.length>50?rows[49]?.id:null});
 }));
 router.post("/admin/studio/quote-requests/:requestId/final-quote",validateBody(issueQuote),safe(async(req,res)=>{
  const p=await reviewer(req);mutation(req,config,p,settings.secret);
  const requestId=requestParam(req),input=issueQuote.parse(req.body);
  if(input.artworkHandoffConfirmed)bmaPrice(BigInt(input.totalPaise));
  const version=await serializableTransaction(db,async tx=>{
   const row=await tx.studioQuoteRequest.findUnique({where:{id:requestId},
    select:{status:true,estimate:true,finalQuote:{select:{quoteRequestId:true}},business:{select:{archivedAt:true}}}});
   if(!row)throw new HttpError(404,"NOT_FOUND","Quote request not found");
   if(row.business.archivedAt!==null||row.status==="DECLINED"||row.finalQuote)
    throw new HttpError(409,"STUDIO_NOT_QUOTABLE","This request cannot receive a final quote");
   if(input.artworkHandoffConfirmed)requireOrderQuantity(row.estimate);
   const now=new Date();
   if(row.status==="REQUESTED"){
    const change=await tx.studioQuoteRequest.updateMany({where:{id:requestId,status:"REQUESTED"},
     data:{status:"REVIEWED",reviewedById:p.userId,reviewedAt:now,reviewReason:"Final Studio quote issued"}});
    if(change.count!==1)throw new HttpError(409,"STUDIO_ALREADY_REVIEWED","Request changed; refresh the review queue");
   }
   const issued=await tx.studioFinalQuote.createMany({data:{quoteRequestId:requestId,createdById:p.userId,
    terms:input.terms,totalPaise:BigInt(input.totalPaise),artworkHandoffConfirmed:input.artworkHandoffConfirmed??false,createdAt:now,expiresAt:new Date(now.getTime()+7*86_400_000)},
    skipDuplicates:true});
   if(issued.count!==1)throw new HttpError(409,"STUDIO_NOT_QUOTABLE","This request already has a final quote");
   const final=await tx.studioFinalQuote.findUniqueOrThrow({where:{quoteRequestId:requestId},select:quoteSummary});
   await tx.auditEvent.create({data:{actorUserId:p.userId,action:"studio.final_quote_issued",
    resourceType:"studio_quote_request",resourceId:requestId,metadata:{totalPaise:input.totalPaise,artworkHandoffConfirmed:input.artworkHandoffConfirmed??false}}});
   return final;
  });
  return send(res,publicQuote(version),201);
 }));
 router.post("/admin/studio/quote-requests/:requestId/review",validateBody(review),safe(async(req,res)=>{
  const p=await reviewer(req);mutation(req,config,p,settings.secret);
  const requestId=requestParam(req),input=review.parse(req.body);
  const result=await serializableTransaction(db,async tx=>{
   const row=await tx.studioQuoteRequest.findUnique({where:{id:requestId},select:{status:true,business:{select:{archivedAt:true}}}});
   if(!row)throw new HttpError(404,"NOT_FOUND","Quote request not found");
   if(!pending(row.status))throw new HttpError(409,"STUDIO_ALREADY_REVIEWED","Quote request was already reviewed");
   if(row.business.archivedAt!==null&&input.decision==="REVIEWED")
    throw new HttpError(409,"STUDIO_BUSINESS_ARCHIVED","An archived business request may only be declined");
   const updated=await tx.studioQuoteRequest.updateMany({where:{id:requestId,status:"REQUESTED"},
    data:{status:input.decision,reviewedById:p.userId,reviewedAt:new Date(),reviewReason:input.reason}});
   if(updated.count!==1)throw new HttpError(409,"STUDIO_ALREADY_REVIEWED","Quote request was already reviewed");
   await tx.auditEvent.create({data:{actorUserId:p.userId,action:"studio.quote_reviewed",resourceType:"studio_quote_request",
    resourceId:requestId,metadata:{decision:input.decision}}});
   return tx.studioQuoteRequest.findUniqueOrThrow({where:{id:requestId},select:summary});
  });
  return send(res,result);
 }));
 return router;
}
