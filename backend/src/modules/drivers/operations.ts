import { createHash } from "node:crypto";
import { Prisma, type PrismaClient } from "@prisma/client";

import { LIVE_PHONE_LOCATION_TTL_MS } from "../phone-pilot/dispatch.js";

const day = 86_400_000;
const MAX_SCREENS = 30;
const MAX_TRIPS = 30;
const MAX_WINDOWS = 30;
const MAX_SAFETY_VEHICLES = 100;


type PhoneAssignmentRow={
  holdId:string; deviceId:string; screenName:string; area:string|null; assignedAt:Date; lastPlayedAt:Date|null;
  active:boolean; confirmedPlays:number; durationComplete:boolean; confirmedMs:bigint;
};

async function phoneAssignments(tx:Prisma.TransactionClient,userId:string,now:Date){
  const oldest=new Date(now.getTime()-30*day);
  const freshness=new Date(now.getTime()-LIVE_PHONE_LOCATION_TTL_MS);
  const rows=await tx.$queryRaw<PhoneAssignmentRow[]>`
    SELECT p."holdId",p."deviceId",d.name AS "screenName",z.name AS area,
      MAX(p."startedAt") AS "assignedAt",MAX(p."deliveredAt") FILTER(WHERE p."deliveredAt"<=${now}) AS "lastPlayedAt",
      BOOL_OR(p.state='running' AND p."leaseExpiresAt">${now} AND p."slotUntil">${now}
        AND d."playerLockedAt" IS NOT NULL AND d."locationState"='inside'
        AND d."areaId"::text=h.snapshot->>'areaId' AND d."lastCheckInAt">=${freshness} AND d."lastCheckInAt"<=${now}) AS active,
      CAST(SUM(CASE WHEN p."deliveredAt"<=${now} AND p."targetPlays" IS NULL AND p.state='delivered' THEN 1
        WHEN p."deliveredAt"<=${now} AND p."targetPlays" IS NOT NULL THEN p."confirmedPlays" ELSE 0 END) AS integer)
        AS "confirmedPlays",
      NOT BOOL_OR(COALESCE(p."deliveredAt"<=${now} AND (p."confirmedPlays">0 OR
        (p."targetPlays" IS NULL AND p.state='delivered')) AND (CASE WHEN p."targetPlays" IS NULL THEN COALESCE(p."legacyClipDurationMs",a."playbackDurationMs",0) ELSE COALESCE(p."clipDurationMs",0) END)<=0,false))
        AS "durationComplete",
      CAST(SUM(CASE WHEN p."deliveredAt"<=${now} AND p."partialPlayMs" IS NOT NULL AND p.state='delivered' THEN p."partialPlayMs"
        WHEN p."deliveredAt"<=${now} AND p."clipDurationMs">0 AND p."targetPlays" IS NOT NULL
        THEN CAST(p."confirmedPlays" AS bigint)*p."clipDurationMs"
        WHEN p."deliveredAt"<=${now} AND p.state='delivered' THEN LEAST(GREATEST(0,COALESCE(p."legacyClipDurationMs",a."playbackDurationMs",0)),GREATEST(0,floor(EXTRACT(EPOCH FROM (p."slotUntil"-p."startedAt"))*1000))::bigint)
        ELSE 0 END) AS bigint) AS "confirmedMs"
    FROM "CampaignSlotPlayback" p
    JOIN "PhonePilotDevice" d ON d.id=p."deviceId" AND d."driverUserId"=p."driverUserId"
    JOIN "CampaignBmaHold" h ON h.id=p."holdId"
    LEFT JOIN "CampaignBmaHoldDecision" a ON a."holdId"=p."holdId" AND a.kind='APPROVED'
    LEFT JOIN "Zone" z ON z.id::text=h.snapshot->>'areaId'
    WHERE p."driverUserId"=${userId}::uuid AND d."removedAt" IS NULL AND d."tokenHash" IS NOT NULL
      AND h."paymentCapturedAt"<=${now} AND p."startedAt">=${oldest} AND p."startedAt"<=${now}
    GROUP BY p."holdId",p."deviceId",d.name,z.name
    ORDER BY active DESC NULLS LAST,"assignedAt" DESC,p."holdId",p."deviceId"
    LIMIT ${MAX_WINDOWS}`;
  return rows.map(r=>({
    id:createHash("sha256").update(r.holdId+":"+r.deviceId).digest("hex").slice(0,24),
    screenName:r.screenName,area:r.area,assignedAt:r.assignedAt.toISOString(),lastPlayedAt:r.lastPlayedAt?.toISOString()??null,
    status:r.active?"in_progress":(r.confirmedPlays||r.confirmedMs>0n)?"played":"unconfirmed",
    confirmedPlays:r.confirmedPlays,deliveredSeconds:r.durationComplete?Number(r.confirmedMs)/1000:null,
  }));
}

/** A bounded, read-only snapshot; no coordinates, device secrets or advertiser details leave the server. */
export function driverOperations(db:PrismaClient,userId:string,now=new Date(),policyVersion:string|null=null){
  return db.$transaction(async tx=>{
    const owner={driverUserId:userId};
    const unwithdrawn={driverUserId:userId,revokedAt:null};
    const open={endedAt:null,consent:{driverUserId:userId}};
    const safetySelect={id:true,model:true,
      gpsConsents:{where:unwithdrawn,orderBy:[{grantedAt:"desc"},{id:"desc"}],take:1,
        select:{purposeVersion:true,expiresAt:true}},
      tripSessions:{where:open,orderBy:[{startedAt:"desc"},{id:"desc"}],take:1,select:{id:true}},
    } satisfies Prisma.VehicleSelect;
    const [screens,trips,windows,safetyVehicles,phone]=await Promise.all([
      tx.screen.findMany({where:{vehicle:owner},orderBy:[{createdAt:"desc"},{id:"desc"}],take:MAX_SCREENS,
        select:{id:true,state:true,placement:true,vehicle:{select:{...safetySelect,verification:true}},
          credential:{select:{revokedAt:true,heartbeats:{orderBy:[{receivedAt:"desc"},{id:"desc"}],take:1,
            select:{receivedAt:true}}}}}}),
      tx.tripSession.findMany({where:{vehicle:owner,consent:{driverUserId:userId}},
        orderBy:[{startedAt:"desc"},{id:"desc"}],take:MAX_TRIPS,
        select:{id:true,startedAt:true,endedAt:true,vehicle:{select:{model:true,verification:true}},
          screen:{select:{placement:true,state:true,credential:{select:{revokedAt:true}}}},
          consent:{select:{purposeVersion:true,expiresAt:true,revokedAt:true}},_count:{select:{proofs:true}}}}),
      tx.deliveryWindow.findMany({where:{item:{screen:{vehicle:owner}},
        plan:{hold:{state:"CONFIRMED"}},endsAt:{gt:now},startsAt:{lt:new Date(now.getTime()+30*day)}},
        orderBy:[{startsAt:"asc"},{id:"asc"}],take:MAX_WINDOWS,
        select:{id:true,startsAt:true,endsAt:true,cityTimeZone:true,plan:{select:{state:true}},
          item:{select:{screen:{select:{placement:true,vehicle:{select:{model:true}}}}}}}}),
      tx.vehicle.findMany({where:{...owner,OR:[{gpsConsents:{some:unwithdrawn}},{tripSessions:{some:open}}]},
        orderBy:[{createdAt:"desc"},{id:"desc"}],take:MAX_SAFETY_VEHICLES+1,select:safetySelect}),
      phoneAssignments(tx,userId,now),
    ]);
    // Deduplicate vehicles: the newest eligible screen is preferred, but an
    // already-open trip and withdrawal controls survive loss of eligibility.
    const controls=new Map<string,{vehicleId:string;vehicle:string;screenId:string|null;openTripId:string|null;
      consent:{purposeVersion:string;expiresAt:string}|null}>();
    function addVehicle(v:Prisma.VehicleGetPayload<{select:typeof safetySelect}>,screenId:string|null){
      const previous=controls.get(v.id),grant=v.gpsConsents[0];
      if(previous){
        if(!previous.screenId&&screenId)previous.screenId=screenId;
      }else{
        controls.set(v.id,{vehicleId:v.id,vehicle:v.model,screenId,
          openTripId:v.tripSessions[0]?.id??null,
          consent:grant?{purposeVersion:grant.purposeVersion,expiresAt:grant.expiresAt.toISOString()}:null});
      }
    }
    // Prioritize privacy controls even if a vehicle no longer has a linked screen.
    for(const v of safetyVehicles.slice(0,MAX_SAFETY_VEHICLES))addVehicle(v,null);
    for(const s of screens){
      const eligible=s.state==="PAIRED"&&s.credential&&!s.credential.revokedAt&&s.vehicle.verification==="APPROVED";
      addVehicle(s.vehicle,eligible?s.id:null);
    }
    return {
      gps:{purposeVersion:policyVersion,vehicles:[...controls.values()],truncated:safetyVehicles.length>MAX_SAFETY_VEHICLES},
      asOf:now.toISOString(),
      screens:screens.map(s=>({id:s.id,state:s.state.toLowerCase(),placement:s.placement.toLowerCase(),
        vehicle:s.vehicle.model,lastCheckIn:s.state==="PAIRED"&&!s.credential?.revokedAt
          ? s.credential?.heartbeats[0]?.receivedAt.toISOString()??null : null})),
      trips:trips.map(t=>({id:t.id,startedAt:t.startedAt.toISOString(),endedAt:t.endedAt?.toISOString()??null,
        state:t.endedAt?"ended":
          t.consent.purposeVersion===policyVersion&&!t.consent.revokedAt&&t.consent.expiresAt>now&&t.startedAt<=now&&
          t.startedAt.getTime()>=now.getTime()-12*3600000&&t.screen.state==="PAIRED"&&
          t.screen.credential&&!t.screen.credential.revokedAt&&t.vehicle.verification==="APPROVED"?"active":"expired",
        vehicle:t.vehicle.model,placement:t.screen.placement.toLowerCase(),verifiedPlays:t._count.proofs})),
      phoneAssignments:phone,
      assignments:windows.map(w=>({id:w.id,startsAt:w.startsAt.toISOString(),endsAt:w.endsAt.toISOString(),
        timeZone:w.cityTimeZone,state:w.plan.state.toLowerCase(),placement:w.item.screen.placement.toLowerCase(),
        vehicle:w.item.screen.vehicle.model})),
    };
  },{isolationLevel:Prisma.TransactionIsolationLevel.RepeatableRead});
}
