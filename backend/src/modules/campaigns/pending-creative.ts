import type { Prisma } from "@prisma/client";
import { HttpError } from "../../lib/http-error.js";

type Tx=Prisma.TransactionClient;
export type PendingCreativeReceipt={assetId:string;version:string;sha256:string};
export function pendingReceipt(value:unknown):PendingCreativeReceipt|null{
 if(!value||typeof value!=="object"||Array.isArray(value))return null;
 const s=value as Record<string,unknown>,r=s.pendingCreative;
 if(!r||typeof r!=="object"||Array.isArray(r))return null;
 const p=r as Record<string,unknown>;
 return typeof p.assetId==="string"&&typeof p.version==="string"&&typeof p.sha256==="string"
  ?{assetId:p.assetId,version:p.version,sha256:p.sha256}:null;
}

export async function loadPendingCreative(tx:Tx,businessId:string,assetId:string,{allowRejected=false,videoOnly=false}={}):Promise<PendingCreativeReceipt|null>{
 const a=await tx.mediaAsset.findFirst({where:{id:assetId,businessId,
  state:{in:allowRejected?["UPLOADED","PROCESSING","READY","REJECTED"]:["UPLOADED","PROCESSING","READY"]},
  mimeType:videoOnly?"video/mp4":{in:["image/png","image/jpeg","video/mp4"]},uploadedAt:{not:null}},
  select:{id:true,sourceVersionId:true,expectedSha256:true}});
 if(!a?.sourceVersionId||a.sourceVersionId==="null"||! /^[a-f0-9]{64}$/.test(a.expectedSha256))return null;
 return {assetId:a.id,version:a.sourceVersionId,sha256:a.expectedSha256};
}

export async function assertPendingCreative(tx:Tx,businessId:string,assetId:string|undefined,hasSlotPlan:boolean){
 if(!assetId)return;
 if(!hasSlotPlan||!await loadPendingCreative(tx,businessId,assetId,{allowRejected:true}))
  throw new HttpError(422,"CREATIVE_UPLOAD_REQUIRED","Choose a completed private upload from this business for the slot plan.");
}
