import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { canAccessStudio, privateStudioHeaders } from "@/features/design-studio/access.mjs";
import { assetFor } from "@/features/design-studio/catalogue.mjs";

export const dynamic="force-dynamic";
export const runtime="nodejs";

function unavailable(status=404){
 return new Response(null,{status,headers:privateStudioHeaders});
}
export async function GET(request:Request,{params}:{params:Promise<{businessId:string;product:string;view:string}>}){
 const {businessId,product,view}=await params;
 if(request.headers.get("sec-fetch-site")==="cross-site")return unavailable();
 if(!await canAccessStudio(request.headers.get("cookie"),businessId))return unavailable();
 const path=assetFor(product,view);
 if(!path)return unavailable();
 try{
  const asset=await readFile(resolve(process.cwd(),path));
  if(!asset.length||asset.length>1_000_000)return unavailable(503);
  return new Response(new Uint8Array(asset),{headers:{...privateStudioHeaders,"Content-Type":"image/webp"}});
 }catch{return unavailable(503);}
}
