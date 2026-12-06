import { Prisma, type PrismaClient } from "@prisma/client";

const day = 86_400_000;
const MAX_SCREENS = 30;
const MAX_TRIPS = 30;
const MAX_WINDOWS = 30;
const MAX_SAFETY_VEHICLES = 100;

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
    const [screens,trips,windows,safetyVehicles]=await Promise.all([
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
      assignments:windows.map(w=>({id:w.id,startsAt:w.startsAt.toISOString(),endsAt:w.endsAt.toISOString(),
        timeZone:w.cityTimeZone,state:w.plan.state.toLowerCase(),placement:w.item.screen.placement.toLowerCase(),
        vehicle:w.item.screen.vehicle.model})),
    };
  },{isolationLevel:Prisma.TransactionIsolationLevel.RepeatableRead});
}
