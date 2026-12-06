import type {Prisma} from "@prisma/client";
import {HttpError} from "../../lib/http-error.js";
import {dateString} from "../pricing/schemas.js";
import {assertReservationEligible,lockScreens} from "../reservations/core.js";
import {quoteBmaBooking} from "./policy.js";
import {allocateBma,bmaCreditGrants,sumBmaGrants} from "./bma-balance.js";

type Tx=Prisma.TransactionClient;

export async function availableTokens(tx:Tx,businessId:string):Promise<bigint>{
 const grants=await tx.advertiserTokenGrant.aggregate({where:{businessId},_sum:{tokens:true}});
 const debits=await tx.advertiserTokenRedemption.aggregate({where:{businessId,reversal:{is:null}},_sum:{tokens:true}});
 const studioDebits=await tx.studioTokenPayment.aggregate({where:{quote:{request:{businessId}}},_sum:{tokens:true}});
 return (grants._sum.tokens??0n)-(debits._sum.tokens??0n)-(studioDebits._sum.tokens??0n);
}

/** Run inside the existing serialized idempotency transaction. */
export async function redeemHoldTokens(tx:Tx, input:{
 holdId:string;businessId:string;userId:string;rate:bigint;expectedTokens:bigint;expectedBmaCredits:bigint;useBma:boolean;pilotOnly:boolean;
}):Promise<string>{
 const initial=await tx.reservationHoldItem.findMany({where:{holdId:input.holdId},select:{screenId:true}});
 await lockScreens(tx,initial.map(i=>i.screenId));
 const member=await tx.businessMembership.findUnique({where:{businessId_userId:{
  businessId:input.businessId,userId:input.userId}},include:{business:true}});
 const h=await tx.reservationHold.findUnique({where:{id:input.holdId},include:{
  items:true,quote:true,paymentOrder:{select:{id:true}},tokenRedemption:{include:{reversal:true}},
 }});
 if(!h||h.businessId!==input.businessId||!member||member.revokedAt||
  member.business.archivedAt||!["OWNER","MANAGER"].includes(member.role))
  throw new HttpError(404,"NOT_FOUND","Reservation unavailable");
 if(h.tokenRedemption){
  if(h.state!=="CONFIRMED"||h.tokenRedemption.reversal||h.tokenRedemption.businessId!==input.businessId||
   h.tokenRedemption.tokens!==input.expectedTokens||h.tokenRedemption.bmaCredits!==input.expectedBmaCredits)
   throw new HttpError(409,"TOKEN_REDEMPTION_CONFLICT","Reservation already settled");
  return h.tokenRedemption.id;
 }
 const now=new Date();
 if(h.state!=="HELD"||h.expiresAt<=now||h.paymentOrder||!h.items.length||h.quote.currency!=="INR")
  throw new HttpError(409,"RESERVATION_NOT_PAYABLE","Active hold with no online payment order required");
 const screenIds=[...new Set(h.items.map(i=>i.screenId))];
 const {campaign,quote,dates}=await assertReservationEligible(tx,h.campaignId,h.quoteId,screenIds,now,input.pilotOnly);
 if(campaign.ownerBusinessId!==h.businessId||quote.businessId!==h.businessId)
  throw new HttpError(409,"TOKEN_BOOKING_MISMATCH","Booking quote and business must match");
 const slotKey=(s:{screenId:string;serviceDate:Date})=>s.screenId+":"+dateString(s.serviceDate);
 const expected=new Set(screenIds.flatMap(screenId=>dates.map(serviceDate=>slotKey({screenId,serviceDate}))));
 const slots=await tx.inventorySlot.findMany({where:{holdId:h.id}});
 if(h.items.length!==expected.size||h.items.some(i=>!expected.has(slotKey(i)))||
  slots.length!==expected.size||slots.some(i=>!expected.has(slotKey(i))))
  throw new HttpError(409,"TOKEN_CAPACITY_MISSING","Held capacity has changed");
 // The serializable transaction reads both eligibility and prior allocations; concurrent spends
 // sharing the same account cannot commit against the same grant, even across businesses.
 const grants=input.useBma?await bmaCreditGrants(tx,input.userId):[];
 const {tokens,bmaCredits}=quoteBmaBooking(quote.totalPaise,input.rate,sumBmaGrants(grants));
 if(tokens!==input.expectedTokens||bmaCredits!==input.expectedBmaCredits)
  throw new HttpError(409,"TOKEN_PRICE_CHANGED","Review the current balance and booking price before confirming");
 if(tokens>0n&&await availableTokens(tx,h.businessId)<tokens)
  throw new HttpError(409,"INSUFFICIENT_TOKENS","Not enough operating tokens for this booking");
 const confirmedAt=new Date();
 const eligibleGrants=grants.filter(grant=>!grant.expiresAt||grant.expiresAt>confirmedAt);
 if(sumBmaGrants(eligibleGrants)<bmaCredits)
  throw new HttpError(409,"TOKEN_PRICE_CHANGED","BMA credits expired. Review the current booking price");
 const moved=await tx.reservationHold.updateMany({where:{id:h.id,state:"HELD",expiresAt:{gt:confirmedAt}},
  data:{state:"CONFIRMED",confirmedAt}});
 if(moved.count!==1||quote.expiresAt<=confirmedAt)
  throw new HttpError(409,"RESERVATION_NOT_PAYABLE","Hold or quote expired before confirmation");
 const debit=await tx.advertiserTokenRedemption.create({data:{holdId:h.id,businessId:h.businessId,
  actorUserId:input.userId,tokens,bmaCredits,quoteTotalPaise:quote.totalPaise,quotePaisePerToken:input.rate}});
 if(bmaCredits>0n){
  const data=allocateBma(eligibleGrants,bmaCredits,input.userId).map(spend=>({...spend,redemptionId:debit.id}));
  await tx.bmaCreditSpend.createMany({data});
 }
 await tx.auditEvent.create({data:{actorUserId:input.userId,action:"tokens.booking_confirmed",
  resourceType:"advertiser_token_redemption",resourceId:debit.id,metadata:{bmaCredits:bmaCredits.toString()}}});
 await tx.outboxEvent.create({data:{aggregateType:"reservation_hold",aggregateId:h.id,
  eventType:"tokens.booking_confirmed",payload:{holdId:h.id,campaignId:h.campaignId,tokens:tokens.toString(),bmaCredits:bmaCredits.toString()}}});
 return debit.id;
}
