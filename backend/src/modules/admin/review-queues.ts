import {Prisma,type PrismaClient} from "@prisma/client";

const limit=100;
type QueueRow={id:string};
const bucket=(rows:QueueRow[])=>({count:Math.min(rows.length,limit),capped:rows.length>limit});

/** Only action-eligible workload totals leave the admin summary endpoint. */
export async function collectReviewQueueSummary(db:PrismaClient){
 const select={id:true} as const;
 const take=limit+1;
 return db.$transaction(async tx=>{
  const [campaigns,creatives,drivers,advertisers]=await Promise.all([
   tx.campaign.findMany({where:{status:"SUBMITTED"},select,take}),
   tx.creative.findMany({where:{approval:"PENDING"},select,take}),
   tx.driverApplication.findMany({where:{state:{in:["SUBMITTED","UNDER_REVIEW"]}},select,take}),
   tx.user.findMany({where:{role:"ADVERTISER",status:"ACTIVE",emailVerifiedAt:{not:null},
    advertiserProfileSavedAt:{not:null},advertiserKycStatus:"UNDER_REVIEW"},select,take}),
  ]);
  return {asOf:new Date().toISOString(),campaigns:bucket(campaigns),creatives:bucket(creatives),
   drivers:bucket(drivers),advertisers:bucket(advertisers)};
 },{isolationLevel:Prisma.TransactionIsolationLevel.RepeatableRead,timeout:5000});
}
