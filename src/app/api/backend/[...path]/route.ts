import {NextRequest,NextResponse} from "next/server";
import {allowedApiPath,backendOrigin} from "@/services/api-route-policy.mjs";
import {BodyLimitError,readBoundedBody,sessionCookies,isSessionSetCookie,phonePairCookieName} from "@/services/relay-boundaries.mjs";
import {matchesRequestedLoginRole} from "@/services/login-role-guard.mjs";
export const dynamic="force-dynamic";
export const runtime="nodejs";
export const maxDuration=60;
const NO_STORE="private, no-store, max-age=0";
function relayError(status:number,code:string,message?:string){
 return NextResponse.json({error:{code,...(message?{message}:{})}},
  {status,headers:{"Cache-Control":NO_STORE}});
}
type Params={params:Promise<{path:string[]}>};
async function proxy(req:NextRequest,{params}:Params){
 const base=backendOrigin(process.env.ADVIBE_BACKEND_ORIGIN,
  process.env.NODE_ENV==="production");
 if(!base)return relayError(503,"BACKEND_NOT_CONFIGURED","Live backend has not been configured");
 const path=(await params).path,method=req.method;
 if(!allowedApiPath(path,method,{driverGpsControls:process.env.ADVIBE_DRIVER_GPS_CONTROLS==="true"})||req.nextUrl.search.length>2048)
  return relayError(404,"PATH_FORBIDDEN","API route unavailable");
 if(method!=="GET"){
  const origin=req.headers.get("origin");
  const site=req.headers.get("sec-fetch-site");
  if(site==="cross-site"||origin!==req.nextUrl.origin)
   return relayError(403,"ORIGIN_REQUIRED","Same-origin request required");
  if(req.headers.get("content-type")?.split(";")[0]?.trim()!=="application/json")
   return relayError(415,"JSON_REQUIRED","JSON required");
 }
 // Screenshot bytes never pass through this relay; verification reads the private object server-side.
 const verifyingScreenshot=method==="POST"&&/^support\/screenshot-uploads\/[0-9a-f-]{36}\/complete$/i.test(path.join("/"));
 const reviewingSlotVideo=method==="POST"&&/^admin\/campaign-slots\/bma-holds\/[0-9a-f-]{36}\/decision$/i.test(path.join("/"));
 const signal=AbortSignal.any([req.signal,AbortSignal.timeout((verifyingScreenshot||reviewingSlotVideo)?45000:12000)]);
 const source=req.headers.get("content-length");
 if(method!=="GET"&&source&&(!/^\d+$/.test(source)||Number(source)>65536))
  return relayError(413,"BODY_TOO_LARGE");
 let body:string|undefined;
 if(method!=="GET"){
  try{
   body=new TextDecoder("utf-8",{fatal:true}).decode(await readBoundedBody(req.body,65536,signal));
   JSON.parse(body);
  }catch(error){
   const status=error instanceof BodyLimitError?413:signal.aborted?408:400;
   const code=status===413?"BODY_TOO_LARGE":status===408?"REQUEST_TIMEOUT":"INVALID_JSON";
   return relayError(status,code);
  }
 }
 const headers=new Headers({Accept:"application/json"});
 if(method!=="GET"){
  headers.set("Content-Type","application/json");
  headers.set("Origin",req.nextUrl.origin);
  if(req.headers.has("x-csrf-token"))headers.set("X-CSRF-Token",req.headers.get("x-csrf-token")!);
  if(req.headers.has("idempotency-key"))headers.set("Idempotency-Key",req.headers.get("idempotency-key")!);
  // Only this vetted hint may cross the relay; all other client headers stay stripped.
  if(path.join("/")==="auth/login"){
   const loginRole=req.headers.get("x-login-role");
   if(loginRole==="advertiser"||loginRole==="driver")headers.set("X-Login-Role",loginRole);
  }
 }
 const cookie=sessionCookies(req.headers.get("cookie"),method==="GET"&&path.join("/")==="phone-pilot/player");
 if(cookie)headers.set("Cookie",cookie);
 try{
  const upstream=await fetch(base+"/api/v1/"+path.join("/")+req.nextUrl.search,{
   method,headers,body,cache:"no-store",redirect:"manual",signal,
  });
  if(upstream.status>=300&&upstream.status<400){
   void upstream.body?.cancel().catch(()=>{});
   return relayError(502,"UPSTREAM_REDIRECT_DENIED");
  }
  const type=upstream.headers.get("content-type")??"";
  if(!type.includes("application/json")&&!type.includes("text/csv")){
   void upstream.body?.cancel().catch(()=>{});
   return relayError(502,"UPSTREAM_CONTENT_INVALID");
  }
  let bytes:Uint8Array<ArrayBuffer>;
  try{bytes=await readBoundedBody(upstream.body,2_000_000,signal);}catch(error){
   if(error instanceof BodyLimitError)
    return relayError(502,"UPSTREAM_RESPONSE_TOO_LARGE");
   throw error;
  }
  // A legacy backend can ignore X-Login-Role. Reject a mismatched login before
  // forwarding its session cookie, rather than relying on a client redirect.
  const requestedLoginRole=method==="POST"&&path.join("/")==="auth/login"
   ?req.headers.get("x-login-role"):null;
  if(!matchesRequestedLoginRole(requestedLoginRole,upstream.status,bytes))
   return relayError(403,"ACCOUNT_ROLE_MISMATCH",
    "This account does not match the selected account type. Choose the correct sign-in tab.");
  const response=new NextResponse(bytes,{status:upstream.status,headers:{
   "Content-Type":type,"Cache-Control":NO_STORE,"X-Content-Type-Options":"nosniff",
   ...(upstream.headers.get("content-disposition")?
     {"Content-Disposition":upstream.headers.get("content-disposition")!}:{})}});
  const allowPhonePair=upstream.status===201&&method==="POST"&&path.join("/")==="phone-pilot/player/pair";
 for(const cookie of upstream.headers.getSetCookie())
  if(isSessionSetCookie(cookie)||(allowPhonePair&&cookie.startsWith(phonePairCookieName+"=")))
   response.headers.append("Set-Cookie",cookie);
  const requestId=upstream.headers.get("x-request-id"),retryAfter=upstream.headers.get("retry-after");
  if(requestId&&/^[0-9a-f-]{36}$/i.test(requestId))response.headers.set("X-Request-ID",requestId);
  if(retryAfter&&/^\d{1,6}$/.test(retryAfter))response.headers.set("Retry-After",retryAfter);
  return response;
 }catch{
  return relayError(503,"BACKEND_UNAVAILABLE","The live service is unavailable; no demo data has been substituted");
 }
}
export const GET=proxy;
export const POST=proxy;
export const PATCH=proxy;
export const PUT=proxy;
export const DELETE=proxy;
