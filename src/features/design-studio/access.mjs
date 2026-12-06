import {backendOrigin} from "../../services/api-route-policy.mjs";
import {readBoundedBody,sessionCookies} from "../../services/relay-boundaries.mjs";

const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const privateStudioHeaders=Object.freeze({
 "Cache-Control":"private, no-store, max-age=0",
 "X-Robots-Tag":"noindex, nofollow",
 "X-Content-Type-Options":"nosniff",
 "Cross-Origin-Resource-Policy":"same-origin",
});
async function readApproved(origin,path,headers,network){
 const signal=AbortSignal.timeout(6000);
 const response=await network(origin+"/api/v1/"+path,{headers,redirect:"manual",cache:"no-store",signal});
 if(!response.ok||!response.headers.get("content-type")?.includes("application/json")){
  await response.body?.cancel().catch(()=>{});
  return null;
 }
 const bytes=await readBoundedBody(response.body,65536,signal);
 return JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(bytes))?.data??null;
}

/** Revalidate browser session and active tenant against the existing backend on each request. */
export async function canAccessStudio(rawCookie, businessId, network=fetch, env=process.env){
 if(businessId!==null&&(typeof businessId!=="string"||!uuid.test(businessId)))return false;
 const origin=backendOrigin(env.ADVIBE_BACKEND_ORIGIN,env.NODE_ENV==="production");
 const cookie=sessionCookies(rawCookie);
 if(!origin||!cookie)return false;
 const headers={Accept:"application/json",Cookie:cookie};
 try{
  const session=await readApproved(origin,"auth/session",headers,network);
  if(session?.role!=="advertiser"||session.advertiserKycApproved!==true||
     !Number.isFinite(Date.parse(session.expiresAt))||Date.parse(session.expiresAt)<=Date.now())return false;
  if(businessId!==null){
    const business=await readApproved(origin,"businesses/"+businessId,headers,network);
    return business?.id===businessId;
  }
  const businesses=await readApproved(origin,"businesses?limit=1",headers,network);
  return Array.isArray(businesses)&&businesses.some(b=>typeof b?.id==="string"&&uuid.test(b.id));
 }catch{return false;}
}
