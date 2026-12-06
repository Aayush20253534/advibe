import { Prisma, type PrismaClient } from "@prisma/client";

const day = 86_400_000;
const MAX_SCREENS = 30;
const MAX_TRIPS = 30;
const MAX_WINDOWS = 30;

/** A bounded, read-only snapshot; no coordinates, device secrets or advertiser details leave the server. */
export function driverOperations(db:PrismaClient,userId:string,now=new Date()){
  return db.$transaction(async tx=>{
    const owner={driverUserId:userId};
    const [screens,trips,windows]=await Promise.all([
      tx.screen.findMany({where:{vehicle:owner},orderBy:[{createdAt:"desc"},{id:"desc"}],take:MAX_SCREENS,
        select:{id:true,state:true,placement:true,vehicle:{select:{model:true}},
          credential:{select:{revokedAt:true,heartbeats:{orderBy:[{receivedAt:"desc"},{id:"desc"}],take:1,
            select:{receivedAt:true}}}}}}),
      tx.tripSession.findMany({where:{vehicle:owner,consent:{driverUserId:userId}},
        orderBy:[{startedAt:"desc"},{id:"desc"}],take:MAX_TRIPS,
        select:{id:true,startedAt:true,endedAt:true,vehicle:{select:{model:true,verification:true}},
          screen:{select:{placement:true,state:true,credential:{select:{revokedAt:true}}}},
          consent:{select:{expiresAt:true,revokedAt:true}},_count:{select:{proofs:true}}}}),
      tx.deliveryWindow.findMany({where:{item:{screen:{vehicle:owner}},
        plan:{hold:{state:"CONFIRMED"}},endsAt:{gt:now},startsAt:{lt:new Date(now.getTime()+30*day)}},
        orderBy:[{startsAt:"asc"},{id:"asc"}],take:MAX_WINDOWS,
        select:{id:true,startsAt:true,endsAt:true,cityTimeZone:true,plan:{select:{state:true}},
          item:{select:{screen:{select:{placement:true,vehicle:{select:{model:true}}}}}}}}),
    ]);
    return {
      asOf:now.toISOString(),
      screens:screens.map(s=>({id:s.id,state:s.state.toLowerCase(),placement:s.placement.toLowerCase(),
        vehicle:s.vehicle.model,lastCheckIn:s.state==="PAIRED"&&!s.credential?.revokedAt
          ? s.credential?.heartbeats[0]?.receivedAt.toISOString()??null : null})),
      trips:trips.map(t=>({id:t.id,startedAt:t.startedAt.toISOString(),endedAt:t.endedAt?.toISOString()??null,
        state:t.endedAt?"ended":
          !t.consent.revokedAt&&t.consent.expiresAt>now&&t.startedAt<=now&&
          t.startedAt.getTime()>=now.getTime()-12*3600000&&t.screen.state==="PAIRED"&&
          t.screen.credential&&!t.screen.credential.revokedAt&&t.vehicle.verification==="APPROVED"?"active":"expired",
        vehicle:t.vehicle.model,placement:t.screen.placement.toLowerCase(),verifiedPlays:t._count.proofs})),
      assignments:windows.map(w=>({id:w.id,startsAt:w.startsAt.toISOString(),endsAt:w.endsAt.toISOString(),
        timeZone:w.cityTimeZone,state:w.plan.state.toLowerCase(),placement:w.item.screen.placement.toLowerCase(),
        vehicle:w.item.screen.vehicle.model})),
    };
  },{isolationLevel:Prisma.TransactionIsolationLevel.RepeatableRead});
}
