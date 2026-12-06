import { cloudinaryStorage, isCloudinaryKey, storageKeyFor } from "../../integrations/cloudinary.js";
import type { PrismaClient } from "@prisma/client";
import { S3Client,ListObjectVersionsCommand,DeleteObjectsCommand } from "@aws-sdk/client-s3";
import { serializableTransaction } from "../../db/transaction.js";

/** Exact-key deletion of all object versions and delete markers; never delete a prefix. */
export function advertiserVersionRemover(){
 const bucket=process.env.KYC_S3_BUCKET,region=process.env.KYC_S3_REGION;
 const cloud=cloudinaryStorage(process.env);
 let client:S3Client|undefined;
 return async(key:string)=>{
  if(isCloudinaryKey(key)){await cloud.remove(key);return;}
  if(!bucket||!region||!(/^[a-z0-9.-]{3,63}$/).test(bucket))throw new Error("Private KYC bucket unavailable");
  client??=new S3Client({region});
  let keyMarker:string|undefined,versionMarker:string|undefined;
  const versions:{Key:string;VersionId:string}[]=[];
  do {
   const page=await client.send(new ListObjectVersionsCommand({Bucket:bucket,Prefix:key,KeyMarker:keyMarker,VersionIdMarker:versionMarker,MaxKeys:1000}));
   for(const entry of [...(page.Versions??[]),...(page.DeleteMarkers??[])]){
    if(entry.Key!==key)continue;
    if(!entry.VersionId)throw new Error("Version identifier missing");
    versions.push({Key:key,VersionId:entry.VersionId});
   }
   if(!page.IsTruncated)break;
   if(!page.NextKeyMarker||page.NextKeyMarker===keyMarker&&page.NextVersionIdMarker===versionMarker)throw new Error("Object listing did not advance");
   keyMarker=page.NextKeyMarker;versionMarker=page.NextVersionIdMarker;
  }while(true);
  for(let i=0;i<versions.length;i+=1000){
   const result=await client.send(new DeleteObjectsCommand({Bucket:bucket,Delete:{Objects:versions.slice(i,i+1000),Quiet:true}}));
   if(result.Errors?.length)throw new Error("Private document version deletion failed");
  }
 };
}

/** Expired receipt records only. A storage failure leaves the DB row retryable. */
export async function purgeExpiredAdvertiserDocuments(db:PrismaClient,removeVersions:(key:string)=>Promise<void>,now=new Date(),limit=100){
 const docs=await db.advertiserDocument.findMany({where:{retentionUntil:{lte:now},uploadExpiresAt:{lte:now}},orderBy:{retentionUntil:"asc"},take:Math.min(500,Math.max(1,limit))});
 let removed=0,failed=0;
 for(const d of docs){
  const expected=storageKeyFor("kyc/advertiser/"+d.userId+"/"+d.id,d.contentType,isCloudinaryKey(d.storageKey)?"cloudinary":"s3");
  if(d.storageKey!==expected){failed++;continue;}
  try{
   await removeVersions(d.storageKey);
   removed+=await serializableTransaction(db,async tx=>{
    const count=await tx.advertiserDocument.deleteMany({where:{id:d.id,retentionUntil:{lte:now},uploadExpiresAt:{lte:now}}});
    if(count.count)await tx.auditEvent.create({data:{action:"advertiser.document_retention_purged",resourceType:"advertiser_document",resourceId:d.id}});
    return count.count;
   });
  }catch{failed++;}
 }
 // Expired contact challenges are short-lived operational secrets, not audit history.
 const contacts=await db.contactChange.deleteMany({where:{expiresAt:{lte:now}}});
 return {removed,failed,expiredContactChallenges:contacts.count};
}
