import type {Prisma} from "@prisma/client";

type Tx=Prisma.TransactionClient;
export const PHONE_LOCATION_TTL_MS=15_000;
// A short buffer for the private live player, not permission to start a new slot on stale GPS.
export const LIVE_PHONE_LOCATION_TTL_MS=30_000;
export const PHONE_ORDER_QUEUE_MAX=12;

/** Serialize private-area setup, availability and playback assignment. Never locks public inventory. */
export async function lockPhoneArea(tx:Tx):Promise<void>{
 await tx.$executeRaw`SELECT pg_advisory_xact_lock(1297684353, 31)`;
}

export type Candidate = {id:string;businessId:string;tokenHash:string|null;removedAt:Date|null;
 locationState:string|null;lastCheckInAt:Date|null;testRequestedAt:Date|null;lastAssignedAt:Date|null};

/** Oldest idle assignment wins, with a stable final tie-break. A fresh conservative fix is required. */
export function availablePhones(candidates:readonly Candidate[],busy:ReadonlySet<string>,businessId:string,now:Date){
 const ms=now.getTime();
 return candidates.filter(c=>c.businessId===businessId&&!c.removedAt&&c.tokenHash&&c.locationState==="inside"&&
   c.lastCheckInAt!==null&&c.lastCheckInAt.getTime()<=ms&&ms-c.lastCheckInAt.getTime()<=PHONE_LOCATION_TTL_MS&&
   (!c.testRequestedAt||ms-c.testRequestedAt.getTime()>=45_000)&&!busy.has(c.id))
  .sort((a,b)=>(a.lastAssignedAt?.getTime()??0)-(b.lastAssignedAt?.getTime()??0)||a.id.localeCompare(b.id));
}
