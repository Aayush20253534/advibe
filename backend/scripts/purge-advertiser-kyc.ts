import { PrismaClient } from "@prisma/client";
import { loadDatabaseConfig } from "../src/db/config.js";
import { advertiserVersionRemover,purgeExpiredAdvertiserDocuments } from "../src/modules/kyc/advertiser-retention.js";
if(process.env.ADVERTISER_KYC_RETENTION_SWEEPER_ENABLED!=="true"||process.env.CLOUD_STORAGE_ENABLED!=="true")throw new Error("Explicit storage and retention sweeper approval required");
loadDatabaseConfig();
const remove=advertiserVersionRemover(),db=new PrismaClient();
try{
 await db.$connect();
 const result=await purgeExpiredAdvertiserDocuments(db,remove);
 process.stdout.write(JSON.stringify(result)+"\n");
 if(result.failed)process.exitCode=1;
}finally{await db.$disconnect();}
