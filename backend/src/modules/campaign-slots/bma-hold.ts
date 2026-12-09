import {createHash} from "node:crypto";
import {Prisma} from "@prisma/client";
import {Router,type Request,type Response,type NextFunction} from "express";
import {z} from "zod";
import type {AppConfig} from "../../config/env.js";
import {serializableTransaction} from "../../db/transaction.js";
import {HttpError} from "../../lib/http-error.js";
import {validateBody} from "../../middleware/validate.js";
import type {AuthDependencies} from "../auth/routes.js";
import {requireAdminToolMfa} from "../auth/policy.js";
import {takeAuthRateSlot} from "../auth/throttle.js";
import {admin,advertiser,mutation} from "../pricing/guard.js";
import {dateString} from "../pricing/schemas.js";
import {loadPendingCreative,pendingReceipt,type PendingCreativeReceipt} from "../campaigns/pending-creative.js";
import {assertBikeCreativeForPublication,assertSlotCreativeDuration} from "../campaigns/slot-creative.js";
import {BMA_PROMOTIONAL_VALUE_PAISE} from "../tokens/account-id.js";
import {allocateBma,availableBma,bmaCreditGrants,sumBmaGrants} from "../tokens/bma-balance.js";
import {previewInput,slotDuration,slotSelection,slotWindow} from "./estimate.js";
import {pooledEstimate,type AreaAllocation} from "./pooled-estimate.js";
import {estimateWithAvailability,publishedSlotArea,serializeAreaCapacity} from "./availability.js";
import {campaignBmaCommitted,campaignSlotPayment} from "./checkout-state.js";
import {screenDeliveryStage} from "./screen-window.js";
import {rawPhoneVideoEnabled,rawPrivateAsset,verifyRawPrivateVideo} from "./raw-phone-video.js";

type Tx=Prisma.TransactionClient;
const safe=(f:(req:Request,res:Response)=>Promise<unknown>)=>
 (req:Request,res:Response,next:NextFunction)=>{void f(req,res).catch(next);};
const reason=z.string().trim().min(12).max(240).refine(v=>!/\p{C}/u.test(v),"Enter a single printable reason");
const reviewInput=z.strictObject({decision:z.enum(["APPROVED","REJECTED"]),reason});
const cancelInput=z.strictObject({holdId:z.uuid()});
const checkoutInput=z.strictObject({expectedBma:z.string().regex(/^[1-9][0-9]{0,13}$/),
 expectedRevision:z.int().min(1).max(2_147_483_647),expectedQuote:z.string().regex(/^[a-f0-9]{64}$/)});
const statuses=z.enum(["PENDING_REVIEW","APPROVED_WAITING_FOR_SCREENS","REJECTED","CANCELLED","EXPIRED"]);
const listInput=z.strictObject({status:statuses.optional(),campaignId:z.uuid().optional()});
const slotPlan=z.object({slotDurationSeconds:slotDuration,slotSelection,pendingMediaAssetId:z.uuid().optional(),qrDestinationUrl:z.string().max(2048).optional()});
const orderInclude={decisions:{orderBy:{createdAt:"asc"}},screenPlays:{where:{OR:[{state:{in:["running","delivered"]}},{confirmedPlays:{gt:0}}]},select:{state:true,leaseExpiresAt:true,confirmedPlays:true},orderBy:{startedAt:"desc"},take:5}} satisfies Prisma.CampaignBmaHoldInclude;
type Order=Prisma.CampaignBmaHoldGetPayload<{include:typeof orderInclude}>;
type Snapshot=ReturnType<typeof snapshotData>;
const absent=()=>new HttpError(404,"BMA_HOLD_UNAVAILABLE","Campaign BMA hold not available.");
const repeated=()=>new HttpError(409,"IDEMPOTENCY_CONFLICT","Idempotency-Key cannot be reused for a different hold action.");
const unavailable=(reason:string)=>new HttpError(409,"BMA_HOLD_UNAVAILABLE",reason);
const write=(res:Response,data:unknown,status=200)=>res.status(status).set("Cache-Control","private, no-store").json({data});
function keyFrom(req:Request){
 const key=req.get("idempotency-key");
 if(!key||!/^[A-Za-z0-9][A-Za-z0-9_-]{7,127}$/.test(key))
  throw new HttpError(422,"IDEMPOTENCY_REQUIRED","A valid Idempotency-Key is required.");
 return key;
}
function uuidFrom(id:unknown){
 const parsed=z.uuid().safeParse(id);
 if(!parsed.success)throw absent();
 return parsed.data;
}
function noQuery(req:Request){
 if(Object.keys(req.query).length)throw new HttpError(422,"VALIDATION_ERROR","Unsupported hold query.");
}
const releaseKinds=["REJECTED","CANCELLED"];
const notReleased={decisions:{none:{kind:{in:releaseKinds}}}} satisfies Prisma.CampaignBmaHoldWhereInput;
function activeAt(now:Date){return campaignBmaCommitted(now);}
function orderView(x:Order,now=new Date()){
 const {pendingCreative,...snapshot}=x.snapshot as unknown as Snapshot;
 const cancellation=x.decisions.find(y=>y.kind==="CANCELLED");
 const review=x.decisions.find(y=>y.kind==="APPROVED"||y.kind==="REJECTED");
 const decision=cancellation??review;
 const payment=campaignSlotPayment(x,now);
 const status=cancellation?"CANCELLED":review?.kind==="REJECTED"?"REJECTED":x.expiresAt<=now&&!(review?.kind==="APPROVED"&&payment.kind==="payment")?"EXPIRED":
  review?"APPROVED_WAITING_FOR_SCREENS":"PENDING_REVIEW";
 return {id:x.id,campaignId:x.campaignId,campaignTitle:snapshot.campaignTitle,businessId:x.businessId,
  businessDisplayName:snapshot.businessDisplayName,status,heldBma:x.heldBma.toString(),
  createdAt:x.createdAt.toISOString(),expiresAt:x.expiresAt.toISOString(),decidedAt:decision?.createdAt.toISOString()??null,
  decisionReason:decision?.reason??null,submittedWithPendingMedia:!!pendingCreative,snapshot,holdOnly:payment.kind==="hold",payment,
  deliveryState:payment.status==="PAID"&&review?.kind==="APPROVED"?screenDeliveryStage(snapshot,x.screenPlays.some(p=>p.state==="delivered"||p.confirmedPlays>0||p.state==="running"&&p.leaseExpiresAt>now),now):null};
}
function stateFilter(status:z.infer<typeof statuses>|undefined,now:Date):Prisma.CampaignBmaHoldWhereInput{
 switch(status){
  case "PENDING_REVIEW":return {expiresAt:{gt:now},decisions:{none:{}}};
  case "APPROVED_WAITING_FOR_SCREENS":return {AND:[activeAt(now),{decisions:{some:{kind:"APPROVED"}}}]};
  case "REJECTED":return {decisions:{some:{kind:"REJECTED"}}};
  case "CANCELLED":return {decisions:{some:{kind:"CANCELLED"}}};
  case "EXPIRED":return {AND:[notReleased,{expiresAt:{lte:now}},{OR:[{paymentCapturedAt:null},{decisions:{none:{kind:"APPROVED"}}}]}]};
  default:return {};
 }
}

const activeOwner={
 role:"ADVERTISER",status:"ACTIVE",emailVerifiedAt:{not:null},
 passwordHash:{not:null},advertiserKycStatus:"APPROVED",advertiserKycApprovedAt:{not:null},
} satisfies Prisma.UserWhereInput;
async function actorCampaign(tx:Tx,campaignId:string,userId:string){
 const campaign=await tx.campaign.findFirst({where:{id:campaignId,business:{ownerUserId:userId,archivedAt:null,
  owner:activeOwner,memberships:{some:{userId,role:"OWNER",revokedAt:null}}}},
  include:{creative:{include:{asset:true}},business:{select:{id:true,displayName:true}}}});
 if(!campaign)throw absent();
 return {business:campaign.business,campaign};
}
type OwnedCampaign=Awaited<ReturnType<typeof actorCampaign>>;
/** Deliberately scoped to the paired, private pilot owner and selected area. */
async function supportsRealSlotPayment(tx:Tx,owned:OwnedCampaign,areaId:unknown){
 if(process.env.CAMPAIGN_SLOT_REAL_BMA_ENABLED!=="true"||process.env.PHONE_PILOT_MODE!=="live"||typeof areaId!=="string")return false;
 return !!await tx.phonePilotDevice.findFirst({where:{singleton:1,businessId:owned.business.id,areaId,removedAt:null,tokenHash:{not:null},
  area:{state:"PUBLISHED",city:{slug:"prayagraj",countryCode:"IN",state:"PUBLISHED"}}},select:{id:true}});
}
type Estimate=Awaited<ReturnType<typeof estimateWithAvailability>>["estimate"];
function snapshotData({campaign,business}:OwnedCampaign,plan:z.infer<typeof slotPlan>,estimate:Estimate,
 area:{id?:string;name:string;city:{name:string}},creative:{id:string;title:string}|null,creativeSha256:string|null,pendingCreative?:PendingCreativeReceipt,areaAllocations?:Record<string,AreaAllocation>){
 return {campaignTitle:campaign.title,businessDisplayName:business.displayName,creativeId:creative?.id??null,
  creativeTitle:creative?.title??"Private upload · checks pending",creativeSha256,...(pendingCreative?{pendingCreative}:{}),areaId:area.id??plan.slotSelection.areaId!,areaName:area.name,...(areaAllocations?{areaAllocations}:{}),
  ...(plan.qrDestinationUrl?{qrDestinationUrl:plan.qrDestinationUrl}:{}),cityName:area.city.name,slotSelection:plan.slotSelection,durationSeconds:plan.slotDurationSeconds,
  startDate:dateString(campaign.startDate),endDate:dateString(campaign.endDate),weekdays:campaign.weekdays,
  window:slotWindow,estimate};
}
async function price(tx:Tx,owned:OwnedCampaign,now:Date,lockCapacity=false){
 const {campaign}=owned,plan=slotPlan.safeParse(campaign.planning);
 if(!plan.success)throw unavailable("Save a Bike Bag slot plan before checking out.");
 if(["CANCELLED","REJECTED","CHANGES_REQUESTED"].includes(campaign.status))
  throw unavailable("This campaign cannot use a promotional BMA hold in its current status.");

 const creative=campaign.creative;
 const verified=creative?.approval==="APPROVED"&&!!creative.asset.processedSha256?creative:null;
 let pending:PendingCreativeReceipt|undefined;
 if(verified){
  assertSlotCreativeDuration(plan.data.slotDurationSeconds,verified);
  assertBikeCreativeForPublication(verified);
 }else{
  const id=creative?.mediaAssetId??plan.data.pendingMediaAssetId;
  if(creative&&(creative.placement!=="BIKE_REAR"||creative.approval==="REJECTED"))
   throw unavailable("Choose a Bike Bag creative that has not been rejected.");
  const uploaded=id?await loadPendingCreative(tx,campaign.ownerBusinessId,id,{videoOnly:true}):null;
  if(!uploaded)throw unavailable("Upload a vertical 9:16 MP4 or select an approved Bike Bag video.");
  if(creative)assertSlotCreativeDuration(plan.data.slotDurationSeconds,creative);
  pending=uploaded;
 }
 const input=previewInput.safeParse({...plan.data.slotSelection,durationSeconds:plan.data.slotDurationSeconds,
  businessId:campaign.ownerBusinessId,startDate:dateString(campaign.startDate),endDate:dateString(campaign.endDate),
  weekdays:campaign.weekdays});
 if(!input.success||campaign.startMinute!==9*60||campaign.endMinute!==21*60)throw unavailable("Save a valid Bike Bag slot schedule.");
 const pooled=input.data.target?await pooledEstimate(tx,input.data,now,lockCapacity):null;
 const paid=pooled?pooled.onlyPrivate:await supportsRealSlotPayment(tx,owned,input.data.areaId);
 const localDay=dateString(new Date(now.getTime()+330*60_000));
 const latest=new Date(new Date(localDay+"T00:00:00Z").getTime()+180*86_400_000);
 if(paid&&input.data.startDate<localDay)throw unavailable("A paid campaign cannot start on a past day.");
 if(input.data.startDate>dateString(latest))throw unavailable("Choose a campaign starting within 180 days (IST).");
 const first=new Date(input.data.startDate+"T09:00:00+05:30").getTime();
 const last=new Date(input.data.endDate+"T09:00:00+05:30").getTime();
 let firstSelected=first;
 for(;firstSelected<=last;firstSelected+=86_400_000){
  if(input.data.weekdays.includes(new Date(firstSelected).getUTCDay()))break;
 }
 const dayEndOffset=12*60*60_000;
 if(paid){
  for(;firstSelected<=last;firstSelected+=86_400_000)
   if(input.data.weekdays.includes(new Date(firstSelected).getUTCDay())&&firstSelected+dayEndOffset>now.getTime())break;
 }
 if(firstSelected>last||(!paid&&firstSelected<=now.getTime()))
  throw unavailable(paid?"Choose a campaign schedule with time remaining.":"Choose a future campaign schedule for a promotional BMA hold.");
 const durationSeconds=input.data.durationSeconds;
 const {area,estimate}=pooled??await (async()=>{
  const areaId=input.data.areaId!;
  if(lockCapacity)await serializeAreaCapacity(tx,areaId);
  const rate=await tx.campaignSlotRate.findUnique({where:{areaId_durationSeconds:{areaId,durationSeconds}},select:{pricePaise:true}});
  return estimateWithAvailability(tx,input.data,rate?.pricePaise??0,now);
 })();
 if(paid&&input.data.startDate===localDay&&input.data.weekdays.includes(new Date(localDay+"T00:00:00Z").getUTCDay())){
  const remaining=Math.max(0,+new Date(localDay+"T21:00:00+05:30")-Math.max(+now,+new Date(localDay+"T09:00:00+05:30")));
  if(estimate.slotsPerDay>Math.floor(remaining/(durationSeconds*1000))*estimate.screenCount)
   throw unavailable("Reduce today’s slot count or choose a later start date.");
 }
 const total=BigInt(estimate.estimatedTotalPaise),unit=BigInt(BMA_PROMOTIONAL_VALUE_PAISE);
 if(total<=0n||total%unit!==0n)throw unavailable("The plan must price at a positive, whole BMA amount.");
 const snapshot=snapshotData(owned,plan.data,estimate,area,creative,verified?.asset.processedSha256??null,pending,pooled?.areaAllocations);
 const digest=createHash("sha256").update(JSON.stringify({campaignId:campaign.id,campaignRevision:campaign.revision,...(paid?{paymentKind:"paid_bma"}:{}),snapshot:{
  ...snapshot,estimate:{...snapshot.estimate,maxSlotsPerDay:undefined},
 }})).digest("hex");
 return {snapshot,estimate,required:total/unit,digest,firstSelected,paid};
}

export function createCampaignBmaHoldRouter(config:AppConfig,{db,settings}:AuthDependencies){
 const router=Router();
 // SERIALIZABLE coordinates holds with admin deductions and existing campaign redemption
 // through the shared grant source query, and handles review/cancel races.
 async function transaction<T>(run:(tx:Tx)=>Promise<T>){
  for(let i=0;i<3;i++){
   try{return await serializableTransaction(db,run);}
   catch(error){if(!(error instanceof Prisma.PrismaClientKnownRequestError)||error.code!=="P2002"||i===2)throw error;}
  }
  throw new Error("BMA hold retry exceeded");
 }
 router.get("/admin/campaign-slots/bma-holds",safe(async(req,res)=>{
  const p=await admin(req,db,settings);
  requireAdminToolMfa(p,settings,"slot-plan-review");
  const parsed=listInput.safeParse(req.query);
  if(!parsed.success)throw new HttpError(422,"VALIDATION_ERROR","Invalid hold filter.");
  const now=new Date();
  const rows=await db.campaignBmaHold.findMany({where:{...stateFilter(parsed.data.status,now),...(parsed.data.campaignId?{campaignId:parsed.data.campaignId}:{})},
   include:orderInclude,orderBy:[{createdAt:"desc"},{id:"desc"}],take:100});
  return write(res,{orders:rows.map(x=>orderView(x,now)),canReject:!!p.mfaVerifiedAt});
 }));
 router.post("/admin/campaign-slots/bma-holds/:orderId/decision",validateBody(reviewInput),safe(async(req,res)=>{
  const p=await admin(req,db,settings);mutation(req,config,p,settings.secret);noQuery(req);
  const holdId=uuidFrom(req.params.orderId),requestKey=keyFrom(req),input=reviewInput.parse(req.body);
  requireAdminToolMfa(p,settings,"slot-plan-review");
  if(input.decision==="REJECTED"&&!p.mfaVerifiedAt)
   throw new HttpError(403,"MFA_REQUIRED","Authenticator verification is required to reject an order and release BMA.");
  await takeAuthRateSlot(db,settings,"slot-bma-hold-review",p.userId,60,300);
  // Read and measure the exact original outside the database transaction.
  // Only the private owner’s uploaded MP4 can use this opt-in route.
  let raw:Awaited<ReturnType<typeof verifyRawPrivateVideo>>|undefined;
  if(input.decision==="APPROVED"&&p.mfaVerifiedAt&&rawPhoneVideoEnabled()){
   const candidate=await db.campaignBmaHold.findFirst({where:{id:holdId,paymentCapturedAt:{not:null},
    expiresAt:{gt:new Date()},decisions:{none:{}}},select:{snapshot:true,businessId:true,campaign:{select:{creative:{select:{approval:true,asset:{select:{state:true}}}}}}}});
   if(candidate&&candidate.campaign.creative?.asset.state!=="READY"){
    const snap=candidate.snapshot as unknown as Snapshot;
    const original=pendingReceipt(snap);
    if(original&&await db.phonePilotDevice.count({where:{singleton:1,businessId:candidate.businessId,areaId:snap.areaId,
     removedAt:null,tokenHash:{not:null},area:{state:"PUBLISHED",city:{slug:"prayagraj",state:"PUBLISHED"}}}}))
     raw=await verifyRawPrivateVideo(db,candidate.businessId,original,snap.durationSeconds);
   }
  }
  const result=await transaction(async tx=>{
   const previous=await tx.campaignBmaHoldDecision.findUnique({where:{actorUserId_requestKey:{actorUserId:p.userId,requestKey}}});
   if(previous&&(previous.holdId!==holdId||previous.reason!==input.reason||previous.kind!==input.decision))throw repeated();
   const entry=await tx.campaignBmaHold.findUnique({where:{id:holdId},include:orderInclude});
   if(!entry)throw absent();
   if(previous)return entry;
   if(orderView(entry).status!=="PENDING_REVIEW")throw unavailable("The BMA hold is no longer pending review.");
   let playback:{playbackCreativeId:string;playbackSha256:string}|{playbackSourceAssetId:string;playbackSourceVersion:string;playbackDurationMs:number;playbackSha256:string}|undefined;
   // Approval never charges twice. Historical holds still approve the plan only.
   if(input.decision==="APPROVED"){
    if(entry.paymentCapturedAt&&!p.mfaVerifiedAt)throw new HttpError(403,"MFA_REQUIRED","Use your authenticator before approving a paid campaign.");
    const snap=entry.snapshot as unknown as Snapshot;
    const receipt=pendingReceipt(snap);
    const campaign=await tx.campaign.findFirst({where:{id:entry.campaignId,revision:receipt?{in:[entry.campaignRevision,entry.campaignRevision+1]}:entry.campaignRevision,
     business:{id:entry.businessId,ownerUserId:entry.actorUserId,archivedAt:null,owner:activeOwner,
      memberships:{some:{userId:entry.actorUserId,role:"OWNER",revokedAt:null}}}},
     select:{status:true,revision:true,creative:{include:{asset:true}}}});
    const areaIds=snap.areaAllocations?Object.keys(snap.areaAllocations):[snap.areaId];
    if(!campaign||await tx.zone.count({where:{...publishedSlotArea(snap.areaId),id:{in:areaIds}}})!==areaIds.length||["CANCELLED","REJECTED","CHANGES_REQUESTED"].includes(campaign.status))
     throw unavailable("The underlying plan changed. Reject this hold and ask the advertiser to review the updated plan.");
    if(receipt){
     const stillHeld=await loadPendingCreative(tx,entry.businessId,receipt.assetId);
     if(!stillHeld||stillHeld.version!==receipt.version||stillHeld.sha256!==receipt.sha256||
        (campaign.creative&&(campaign.creative.mediaAssetId!==receipt.assetId||campaign.creative.approval==="REJECTED")))
      throw unavailable("The original creative was rejected or changed. Reject this hold and release BMA.");
     if(entry.paymentCapturedAt&&!raw&&(!campaign.creative||campaign.creative.approval!=="APPROVED"||campaign.creative.asset.state!=="READY"||!campaign.creative.asset.processedSha256||!campaign.creative.asset.processedVersionId))
      throw unavailable("Approve the processed campaign creative before releasing it to screens.");
     // Historical holds approve the plan only; the private paid path records the exact source below.
    }else if(!campaign.creative||campaign.creative.approval!=="APPROVED"||campaign.creative.asset.state!=="READY"||
       campaign.creative.asset.processedSha256!==snap.creativeSha256){
     throw unavailable("The underlying creative changed. Reject this hold and ask the advertiser to review the updated plan.");
    }
    if(entry.paymentCapturedAt&&raw&&receipt){
     const item=await rawPrivateAsset(tx,entry.businessId,receipt);
     if(item.id!==raw.id||item.sourceKey!==raw.sourceKey||item.expectedBytes!==raw.expectedBytes||
      !rawPhoneVideoEnabled()||!await tx.phonePilotDevice.count({where:{singleton:1,businessId:entry.businessId,areaId:snap.areaId,
       removedAt:null,tokenHash:{not:null},area:{state:"PUBLISHED",city:{slug:"prayagraj",state:"PUBLISHED"}}}}))
      throw unavailable("The private upload or screen binding changed. Review this order again.");
     playback={playbackSourceAssetId:item.id,playbackSourceVersion:receipt.version,playbackDurationMs:raw.durationMs,playbackSha256:receipt.sha256};
    }else if(entry.paymentCapturedAt){
     const approved=campaign.creative;
     if(!approved?.asset.processedSha256||!approved.asset.processedVersionId||!approved.asset.processedKey||
        approved.asset.state!=="READY"||approved.approval!=="APPROVED"||approved.placement!=="BIKE_REAR")
      throw unavailable("This creative is not ready for paid playback.");
     assertSlotCreativeDuration(snap.durationSeconds,approved);
     assertBikeCreativeForPublication(approved);
     playback={playbackCreativeId:approved.id,playbackSha256:approved.asset.processedSha256};
    }
   }
   const now=new Date();
   if(entry.expiresAt<=now)throw unavailable("This BMA hold has expired.");
   const decision=await tx.campaignBmaHoldDecision.create({data:{holdId,actorUserId:p.userId,requestKey,
    kind:input.decision,reason:input.reason,createdAt:now,...playback}});
   await tx.auditEvent.create({data:{actorUserId:p.userId,action:"admin.campaign_bma_hold_reviewed",
    resourceType:"campaign_bma_hold",resourceId:entry.id,metadata:{decision:input.decision,holdOnly:!entry.paymentCapturedAt,adminVerification:p.mfaVerifiedAt?"mfa":"pilot_password"}}});
   return {...entry,decisions:[...entry.decisions,decision]};
  });
  return write(res,orderView(result));
 }));
 router.get("/campaign-slots/bma-hold/:campaignId",safe(async(req,res)=>{
  const p=await advertiser(req,db,settings);noQuery(req);
  const campaignId=uuidFrom(req.params.campaignId);
  const now=new Date();
  // GET is advisory. Run the wallet read outside the pricing transaction so
  // slow wallet queries do not exhaust the interactive-transaction deadline.
  // POST still verifies price, wallet and holds atomically before any mutation.
  const wallet=availableBma(db,p.userId,now);
  const pricing=db.$transaction(async tx=>{
   const owned=await actorCampaign(tx,campaignId,p.userId);
   const order=await tx.campaignBmaHold.findFirst({where:{campaignId,actorUserId:p.userId},include:orderInclude,
    orderBy:[{createdAt:"desc"},{id:"desc"}]});
   const current=order?orderView(order,now):null;
   const base={holdOnly:current?.holdOnly??true,campaignRevision:owned.campaign.revision,
    estimate:null,quote:null,requiredBma:null,canCheckout:false,reason:null,order:current};
   if(current&&["PENDING_REVIEW","APPROVED_WAITING_FOR_SCREENS"].includes(current.status))return base;
   try{
    const {estimate,required,digest,snapshot,paid}=await price(tx,owned,now);
    return {...base,holdOnly:!paid,estimate,requiredBma:required.toString(),quote:digest,awaitingCreativeChecks:!!snapshot.pendingCreative};
   }catch(error){
    if(!(error instanceof HttpError)||![409,422].includes(error.status))throw error;
    return {...base,reason:error.message};
   }
  },{isolationLevel:"RepeatableRead",maxWait:1_000,timeout:9_000});
  const [quote,balance]=await Promise.all([pricing,wallet]).catch(error=>{
   if(error instanceof Prisma.PrismaClientKnownRequestError&&["P1001","P1002","P1017","P2024","P2028","P2034"].includes(error.code))
    throw new HttpError(503,"SLOT_CHECKOUT_RETRY","Checkout is taking longer than expected. Try again. No BMA was held.");
   throw error;
  });
  const canCheckout=quote.requiredBma!==null&&balance>=BigInt(quote.requiredBma);
  return write(res,{...quote,availableBma:balance.toString(),canCheckout,
   reason:quote.requiredBma!==null&&!canCheckout?"Not enough available promotional BMA for this checkout.":quote.reason});
 }));
 router.post("/campaign-slots/bma-hold/:campaignId",validateBody(checkoutInput),safe(async(req,res)=>{
  const p=await advertiser(req,db,settings);mutation(req,config,p,settings.secret);noQuery(req);
  const campaignId=uuidFrom(req.params.campaignId),requestKey=keyFrom(req),input=checkoutInput.parse(req.body);
  await takeAuthRateSlot(db,settings,"slot-bma-hold-create",p.userId,30,300);
  // Verify private original bytes before debiting BMA; never fetch media inside a transaction.
  let inspected:{receipt:PendingCreativeReceipt;duration:number}|undefined;
  const replay=await db.campaignBmaHold.findUnique({where:{actorUserId_requestKey:{actorUserId:p.userId,requestKey}},select:{id:true}});
  if(!replay&&rawPhoneVideoEnabled()){
   const owned=await actorCampaign(db,campaignId,p.userId),plan=slotPlan.safeParse(owned.campaign.planning);
   const creative=owned.campaign.creative;
   if(owned.campaign.revision===input.expectedRevision&&plan.success&&
      !(creative?.approval==="APPROVED"&&creative.asset.processedSha256)&&
      await (async()=>{
       if(!plan.data.slotSelection.target)return supportsRealSlotPayment(db,owned,plan.data.slotSelection.areaId);
       const parsed=previewInput.safeParse({...plan.data.slotSelection,durationSeconds:plan.data.slotDurationSeconds,
        businessId:owned.business.id,startDate:dateString(owned.campaign.startDate),endDate:dateString(owned.campaign.endDate),weekdays:owned.campaign.weekdays});
       return parsed.success&&(await pooledEstimate(db,parsed.data,new Date())).onlyPrivate;
      })()){
    const id=creative?.mediaAssetId??plan.data.pendingMediaAssetId;
    const receipt=id?await loadPendingCreative(db,owned.business.id,id,{videoOnly:true}):null;
    if(receipt){
     await verifyRawPrivateVideo(db,owned.business.id,receipt,plan.data.slotDurationSeconds);
     inspected={receipt,duration:plan.data.slotDurationSeconds};
    }
   }
  }
  const result=await transaction(async tx=>{
   const owned=await actorCampaign(tx,campaignId,p.userId);
   const prior=await tx.campaignBmaHold.findUnique({where:{actorUserId_requestKey:{actorUserId:p.userId,requestKey}},include:orderInclude});
   if(prior){
    if(prior.campaignId!==campaignId||prior.heldBma!==BigInt(input.expectedBma)||
       prior.campaignRevision!==input.expectedRevision||prior.quoteDigest!==input.expectedQuote)throw repeated();
    return {order:prior,replayed:true};
   }
   const initialNow=new Date();
   if(await tx.campaignBmaHold.findFirst({where:{campaignId,...activeAt(initialNow)},select:{id:true}}))
    throw unavailable("This campaign already has an active promotional BMA hold.");
   if(owned.campaign.revision!==input.expectedRevision)
    throw new HttpError(409,"BMA_HOLD_QUOTE_CHANGED","The saved plan changed. Review the latest hold estimate.");
   const {snapshot,required,digest,firstSelected,paid}=await price(tx,owned,initialNow,true);
   const pending=snapshot.pendingCreative;
   if(paid&&rawPhoneVideoEnabled()&&pending&&
      (!inspected||inspected.duration!==snapshot.durationSeconds||inspected.receipt.assetId!==pending.assetId||
       inspected.receipt.version!==pending.version||inspected.receipt.sha256!==pending.sha256))
    throw unavailable("The private video changed. Reopen checkout to verify it.");
   if(required!==BigInt(input.expectedBma)||digest!==input.expectedQuote)
    throw new HttpError(409,"BMA_HOLD_QUOTE_CHANGED","The slot estimate changed. Review it before holding BMA.");
   const grants=await bmaCreditGrants(tx,p.userId,initialNow);
   const now=new Date();
   const live=grants.filter(g=>!g.expiresAt||g.expiresAt>now);
   if(sumBmaGrants(live)<required)throw new HttpError(409,"BMA_HOLD_INSUFFICIENT","Not enough available promotional BMA.");
   const allocations=allocateBma(live,required,p.userId).map(({sourceId,sourceKind,credits})=>({sourceId,sourceKind,credits}));
   const bySourceKey=new Map(live.map(g=>[g.sourceKind+":"+g.sourceId,g]));
   const expiry=allocations.reduce((min,a)=>Math.min(min,
    bySourceKey.get(a.sourceKind+":"+a.sourceId)?.expiresAt?.getTime()??Number.MAX_SAFE_INTEGER),
   Math.min(now.getTime()+86_400_000,paid?Number.MAX_SAFE_INTEGER:firstSelected));
   if(expiry<=now.getTime())throw unavailable("The quote schedule or promotional BMA expired.");
   const order=await tx.campaignBmaHold.create({data:{businessId:owned.business.id,campaignId,actorUserId:p.userId,requestKey,
    campaignRevision:input.expectedRevision,quoteDigest:digest,heldBma:required,snapshot,createdAt:now,paymentCapturedAt:paid?now:null,expiresAt:new Date(expiry)},
    include:orderInclude});
   await tx.campaignBmaHoldAllocation.createMany({data:allocations.map(allocation=>({...allocation,holdId:order.id}))});
   await tx.auditEvent.create({data:{actorUserId:p.userId,action:paid?"campaign_bma_payment_captured":"campaign_bma_hold_created",
    resourceType:"campaign_bma_hold",resourceId:order.id,metadata:{campaignId,heldBma:required.toString(),holdOnly:!paid}}});
   return {order,replayed:false};
  });
  return write(res,orderView(result.order),result.replayed?200:201);
 }));
 router.post("/campaign-slots/bma-hold/:campaignId/cancel",validateBody(cancelInput),safe(async(req,res)=>{
  const p=await advertiser(req,db,settings);mutation(req,config,p,settings.secret);noQuery(req);
  const campaignId=uuidFrom(req.params.campaignId),{holdId}=cancelInput.parse(req.body),requestKey=keyFrom(req);
  await takeAuthRateSlot(db,settings,"slot-bma-hold-cancel",p.userId,30,300);
  const result=await transaction(async tx=>{
   await actorCampaign(tx,campaignId,p.userId);
   const previous=await tx.campaignBmaHoldDecision.findUnique({where:{actorUserId_requestKey:{actorUserId:p.userId,requestKey}}});
   if(previous&&(previous.holdId!==holdId||previous.kind!=="CANCELLED"))throw repeated();
   const entry=await tx.campaignBmaHold.findFirst({where:{id:holdId,campaignId,actorUserId:p.userId},include:orderInclude});
   if(!entry)throw absent();
   if(previous)return entry;
   const now=new Date();
   if(entry.paymentCapturedAt&&entry.decisions.some(d=>d.kind==="APPROVED"))throw unavailable("An approved paid campaign can no longer be canceled in checkout.");
   if(!["PENDING_REVIEW","APPROVED_WAITING_FOR_SCREENS"].includes(orderView(entry,now).status))
    throw unavailable("This BMA hold is no longer active.");
   const decision=await tx.campaignBmaHoldDecision.create({data:{holdId,actorUserId:p.userId,requestKey,kind:"CANCELLED",createdAt:now}});
   await tx.auditEvent.create({data:{actorUserId:p.userId,action:"campaign_bma_hold_cancelled",
    resourceType:"campaign_bma_hold",resourceId:entry.id,metadata:{holdOnly:!entry.paymentCapturedAt}}});
   return {...entry,decisions:[...entry.decisions,decision]};
  });
  return write(res,orderView(result));
 }));
 return router;
}
