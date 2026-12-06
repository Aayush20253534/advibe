import type {Prisma} from "@prisma/client";
import {HttpError} from "../../lib/http-error.js";
import {lockScreens} from "../reservations/core.js";

export async function reverseTokenBooking(tx:Prisma.TransactionClient,
 holdId:string,actorUserId:string,reason:string):Promise<string>{
 const items=await tx.reservationHoldItem.findMany({where:{holdId},select:{screenId:true}});
 await lockScreens(tx,items.map(s=>s.screenId));
 const hold=await tx.reservationHold.findUnique({where:{id:holdId},include:{
  tokenRedemption:{include:{reversal:true}},deliveryPlan:{select:{id:true}},
  paymentOrder:{select:{id:true}},
 }});
 const debit=hold?.tokenRedemption;
 if(!hold||!debit||debit.businessId!==hold.businessId)
  throw new HttpError(404,"NOT_FOUND","Token-funded booking unavailable");
 if(debit.reversal)return debit.reversal.id;
 if(hold.state!=="CONFIRMED"||hold.deliveryPlan||hold.paymentOrder)
  throw new HttpError(409,"TOKEN_REVERSAL_NOT_ALLOWED","Only confirmed token bookings before delivery activation can be reversed");
 const now=new Date();
 const reversal=await tx.advertiserTokenReversal.create({data:{redemptionId:debit.id,actorUserId,reason}});
 const released=await tx.reservationHold.updateMany({where:{id:hold.id,state:"CONFIRMED"},
  data:{state:"RELEASED",confirmedAt:null,releasedAt:now}});
 if(released.count!==1)throw new HttpError(409,"HOLD_STATE_CONFLICT","Reservation changed");
 await tx.inventorySlot.deleteMany({where:{holdId:hold.id}});
 await tx.auditEvent.create({data:{actorUserId,action:"tokens.booking_reversed",
  resourceType:"advertiser_token_reversal",resourceId:reversal.id,
  metadata:{holdId,restoredTokens:debit.tokens.toString(),reversedBmaCredits:debit.bmaCredits.toString()}}});
 await tx.outboxEvent.create({data:{aggregateType:"reservation_hold",aggregateId:holdId,
  eventType:"tokens.booking_reversed",payload:{holdId,campaignId:hold.campaignId,restoredTokens:debit.tokens.toString(),reversedBmaCredits:debit.bmaCredits.toString()}}});
 return reversal.id;
}
