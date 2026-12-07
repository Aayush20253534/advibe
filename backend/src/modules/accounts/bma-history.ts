import {Prisma,type PrismaClient} from "@prisma/client";
import {z} from "zod";
import {HttpError} from "../../lib/http-error.js";

const cursorSchema=z.tuple([z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/).refine(value=>Number.isFinite(Date.parse(value))),z.string().regex(/^[a-f0-9]{32}$/)]);
const inputSchema=z.strictObject({cursor:z.string().max(160).optional(),limit:z.coerce.number().int().min(1).max(50).default(25)});
type HistoryRow={id:string;occurredAt:string;kind:string;amount:string;expiresAt:Date|null};
function parseCursor(encoded:string|undefined){
 if(!encoded)return null;
 try{return cursorSchema.parse(JSON.parse(Buffer.from(encoded,"base64url").toString("utf8")));}
 catch{throw new HttpError(400,"INVALID_CURSOR","The BMA history page cursor is invalid.");}
}

/** Read evidence already written by the wallet, never reconstruct or mutate the current spendable balance. */
export async function listBmaHistory(db:PrismaClient,userId:string,query:unknown){
 const parsed=inputSchema.safeParse(query);
 if(!parsed.success)throw new HttpError(400,"INVALID_QUERY","Use a BMA history page size between 1 and 50.");
 const {limit,cursor}=parsed.data;
 const previous=parseCursor(cursor);
 const boundary=previous?Prisma.sql`WHERE (at,id) < (${previous[0]}::timestamptz,${previous[1]})`:Prisma.empty;
 const rows=await db.$queryRaw<HistoryRow[]>`
 WITH events(kind, source, at, amount, expires) AS (
   SELECT 'signup', "userId", "createdAt", credits::bigint, "expiresAt" FROM "BmaSignupCredit" WHERE "userId"=${userId}::uuid
   UNION ALL SELECT 'referral_sent', "referredUserId", "createdAt", credits, "expiresAt"
     FROM "BmaReferralAward" WHERE "referrerUserId"=${userId}::uuid AND credits>0
   UNION ALL SELECT 'referral_used', "referredUserId", "createdAt", "receiverCredits", "expiresAt"
     FROM "BmaReferralAward" WHERE "referredUserId"=${userId}::uuid AND "receiverCredits">0
   UNION ALL SELECT CASE WHEN delta>0 THEN 'admin_grant' ELSE 'admin_deduction' END, id, "createdAt", delta,"expiresAt"
     FROM "BmaAdminAdjustment" WHERE "targetUserId"=${userId}::uuid
   UNION ALL SELECT 'campaign_booking', id, "createdAt", -"bmaCredits", NULL
     FROM "AdvertiserTokenRedemption" WHERE "actorUserId"=${userId}::uuid AND "bmaCredits">0
   UNION ALL SELECT 'campaign_reversal', r.id, r."createdAt", b."bmaCredits", NULL
     FROM "AdvertiserTokenReversal" r JOIN "AdvertiserTokenRedemption" b ON r."redemptionId"=b.id
     WHERE b."actorUserId"=${userId}::uuid AND b."bmaCredits">0
   UNION ALL SELECT CASE WHEN "paymentCapturedAt" IS NULL THEN 'slot_hold' ELSE 'slot_payment' END,
      id, "createdAt", CASE WHEN "paymentCapturedAt" IS NULL THEN "heldBma" ELSE -"heldBma" END,
      CASE WHEN "paymentCapturedAt" IS NULL THEN "expiresAt" ELSE NULL END
     FROM "CampaignBmaHold" WHERE "actorUserId"=${userId}::uuid
   UNION ALL SELECT CASE WHEN h."paymentCapturedAt" IS NULL THEN 'slot_released' ELSE 'slot_refund' END,
      d.id, d."createdAt", h."heldBma",NULL
     FROM "CampaignBmaHoldDecision" d JOIN "CampaignBmaHold" h ON d."holdId"=h.id
     WHERE h."actorUserId"=${userId}::uuid AND d.kind IN ('CANCELLED','REJECTED')
   UNION ALL SELECT CASE WHEN h."paymentCapturedAt" IS NULL THEN 'slot_expired' ELSE 'slot_refund' END,
      h.id, h."expiresAt", h."heldBma",NULL
     FROM "CampaignBmaHold" h WHERE h."actorUserId"=${userId}::uuid AND h."expiresAt"<=CURRENT_TIMESTAMP
       AND NOT EXISTS (SELECT 1 FROM "CampaignBmaHoldDecision" d WHERE d."holdId"=h.id AND
        (d.kind IN ('CANCELLED','REJECTED') OR (h."paymentCapturedAt" IS NOT NULL AND d.kind='APPROVED')))
   UNION ALL SELECT 'studio_payment', id, "createdAt", -credits,NULL
     FROM "StudioBmaPayment" WHERE "actorUserId"=${userId}::uuid
   UNION ALL SELECT 'phone_pilot_hold', id, "createdAt", amount,"expiresAt"
     FROM "PhonePilotOrder" WHERE "userId"=${userId}::uuid AND mode='live'
   UNION ALL SELECT 'phone_pilot_payment', id, "deliveredAt", -amount,NULL
     FROM "PhonePilotOrder" WHERE "userId"=${userId}::uuid AND mode='live' AND state='delivered' AND "deliveredAt" IS NOT NULL
   UNION ALL SELECT 'phone_pilot_released', id, "cancelledAt", amount,NULL
     FROM "PhonePilotOrder" WHERE "userId"=${userId}::uuid AND mode='live' AND state='cancelled' AND "cancelledAt" IS NOT NULL
   UNION ALL SELECT 'phone_pilot_expired', id, LEAST("expiresAt","leaseExpiresAt"), amount,NULL
     FROM "PhonePilotOrder" WHERE "userId"=${userId}::uuid AND mode='live'
       AND state IN ('processing','scheduled','running') AND LEAST("expiresAt","leaseExpiresAt")<=CURRENT_TIMESTAMP
 ), entries AS (
   SELECT kind, md5(kind || ':' || source::text || ':' || ${userId}::text) AS id, at, amount, expires FROM events
 )
 SELECT id, to_char(at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS "occurredAt",
   kind, amount::text, expires AS "expiresAt" FROM entries
 ${boundary} ORDER BY at DESC,id DESC LIMIT ${limit+1}`;
 const data=rows.slice(0,limit);
 const last=data.at(-1);
 const nextCursor=last&&rows.length>limit?Buffer.from(JSON.stringify([last.occurredAt,last.id])).toString("base64url"):null;
 return {data,meta:{nextCursor,limit}};
}
