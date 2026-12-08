export type LiveRole="advertiser"|"driver"|"admin";
export type LiveSession={userId:string;role:LiveRole;expiresAt:string;csrfToken:string;advertiserKycApproved?:boolean;driverOnboardingRequired?:boolean;driverOnboardingApproved?:boolean;bmaAccountCode?:string;signupBmaCredits?:number;referralBmaCredits?:number};
export class ApiError extends Error{
 constructor(public status:number,public code:string,message:string,public requestId?:string){super(message);this.name="ApiError";}
}
type Envelope<T>={data:T;meta?:{nextCursor?:string|null;unreadCount?:number}};
const base="/api/backend/";
function serviceUrl(path:string):string{
 if(!path.startsWith("/")||path.startsWith("//")||path.includes("..")||/[#\\]/.test(path))
  throw new ApiError(400,"INVALID_PATH","Invalid service path");
 return base+path.slice(1);
}
async function request(path:string,init:RequestInit={},signal?:AbortSignal):Promise<Response>{
 const url=serviceUrl(path);
 const verifyingScreenshot=init.method==="POST"&&/^\/support\/screenshot-uploads\/[0-9a-f-]{36}\/complete$/i.test(path);
 const reviewingSlotVideo=init.method==="POST"&&/^\/admin\/campaign-slots\/bma-holds\/[0-9a-f-]{36}\/decision$/i.test(path);
 const timeout=AbortSignal.timeout((verifyingScreenshot||reviewingSlotVideo)?50000:15000);
 try{
  return await fetch(url,{...init,credentials:"same-origin",cache:"no-store",
   signal:signal?AbortSignal.any([signal,timeout]):timeout});
 }catch(e){
  if(signal?.aborted)throw e;
  throw new ApiError(503,timeout.aborted?"REQUEST_TIMEOUT":"NETWORK_UNAVAILABLE",
   timeout.aborted?"The service took too long to respond. Try again.":"Could not connect to BlinkMyAd. Try again.");
 }
}
async function envelope<T>(response:Response):Promise<Envelope<T>>{
 let payload:unknown;
 try{payload=await response.json();}catch{
  throw new ApiError(response.ok?502:response.status,"INVALID_RESPONSE","The service returned an unreadable response");
 }
 if(!response.ok){
  const error=(payload as {error?:{code?:string;message?:string}}|null)?.error;
  const requestId=response.headers.get("x-request-id")??"";
  throw new ApiError(response.status,error?.code??"HTTP_ERROR",error?.message??"The operation could not be completed",
   /^[a-f0-9-]{36}$/i.test(requestId)?requestId:undefined);
 }
 if(!payload||typeof payload!=="object"||!("data" in payload))
  throw new ApiError(502,"INVALID_RESPONSE","The service returned an incomplete response");
 return payload as Envelope<T>;
}
// Reuse only published reference data, never account or transaction values.
const publicReferences=new Set(["/public/cities","/public/formats","/public/locations","/public/pilot-city","/public/zones"]);
const ttl=20_000,maxReads=48;
const referenceReads=new Map<string,{payload:Envelope<unknown>;until:number}>();
const pendingReads=new Map<string,{controller:AbortController;promise:Promise<Envelope<unknown>>}>();
let sessionScope:Pick<LiveSession,"userId"|"role"|"expiresAt">|null=null;
let authEpoch=0;
const apiChangeListeners=new Set<(path:string|null)=>void>();
/** Successful writes and session boundaries; no payloads or credentials are published. */
export function subscribeToApiChanges(listener:(path:string|null)=>void){
 apiChangeListeners.add(listener);
 return ()=>{apiChangeListeners.delete(listener);};
}
function invalidateReferenceReads(){
 referenceReads.clear();
 for(const read of pendingReads.values())read.controller.abort();
 pendingReads.clear();
}
export function clearApiReadCache(){
 authEpoch++;sessionScope=null;invalidateReferenceReads();
 for(const listener of apiChangeListeners)listener(null);
}
function borrowRead<T>(promise:Promise<T>,signal?:AbortSignal){
 if(!signal)return promise;
 if(signal.aborted)return Promise.reject(signal.reason);
 return new Promise<T>((resolve,reject)=>{
  const stop=()=>reject(signal.reason);
  signal.addEventListener("abort",stop,{once:true});
  void promise.then(value=>{signal.removeEventListener("abort",stop);resolve(value);},error=>{
   signal.removeEventListener("abort",stop);reject(error);
  });
 });
}
function readEnvelope<T>(path:string,signal?:AbortSignal):Promise<Envelope<T>>{
 const fetchRead=(abort?:AbortSignal)=>request(path,{headers:{Accept:"application/json"}},abort).then(envelope<T>);
 if(signal?.aborted)return Promise.reject(signal.reason);
 const publicData=publicReferences.has(path)||path==="/public/locations?limit=6"||path==="/public/locations?limit=20";
 const privateCatalogue=path==="/campaign-slots/catalogue"&&sessionScope?.role==="advertiser"&&Date.parse(sessionScope.expiresAt)>Date.now();
 if(typeof window==="undefined"||path.length>2048||(!publicData&&!privateCatalogue))return fetchRead(signal);
 const key=publicData?path:authEpoch+":"+path;
 const cached=referenceReads.get(key);
 if(cached&&cached.until>Date.now())return Promise.resolve(structuredClone(cached.payload) as Envelope<T>);
 if(cached)referenceReads.delete(key);
 const shared=pendingReads.get(key);
 if(shared)return borrowRead(shared.promise,signal).then(payload=>structuredClone(payload) as Envelope<T>);
 if(pendingReads.size>=maxReads)return fetchRead(signal);
 const controller=new AbortController();
 const promise=fetchRead(controller.signal).then(payload=>{
  if(publicData&&!controller.signal.aborted){
   if(referenceReads.size>=maxReads){const oldest=referenceReads.keys().next().value;if(oldest)referenceReads.delete(oldest);}
   referenceReads.set(key,{payload,until:Date.now()+ttl});
  }
  return payload;
 });
 pendingReads.set(key,{controller,promise});
 const cleanup=()=>{if(pendingReads.get(key)?.controller===controller)pendingReads.delete(key);};
 void promise.then(cleanup,cleanup);
 return borrowRead(promise,signal).then(payload=>structuredClone(payload));
}
const authChange=/^\/auth\/(?:login|logout(?:-all)?|mfa\/verify|verify)$/;
const referenceChange=/^\/admin\/(?:pilot-city|cities|locations|zones|screens|campaign-slots)(?:\/|$)/;

export async function api<T=unknown>(path:string,options:{
 method?:"GET"|"POST"|"PATCH"|"PUT"|"DELETE";body?:unknown;csrfToken?:string;loginRole?:"advertiser"|"driver";
 idempotencyKey?:string;signal?:AbortSignal;
}={}):Promise<T>{
 const method=options.method??"GET";
 if(method==="GET")return (await readEnvelope<T>(path,options.signal)).data;
 const changeSession=authChange.test(path);
 if(changeSession)clearApiReadCache();
 const headers:Record<string,string>={Accept:"application/json"};
 {
  headers["Content-Type"]="application/json";
  if(options.csrfToken)headers["X-CSRF-Token"]=options.csrfToken;
  if(method==="POST"&&path==="/auth/login"&&options.loginRole)headers["X-Login-Role"]=options.loginRole;
  if(options.idempotencyKey)headers["Idempotency-Key"]=options.idempotencyKey;
 }
 try{
  const response=await request(path,{method,headers,body:JSON.stringify(options.body??{})},options.signal);
  const result=await envelope<T>(response);
  if(referenceChange.test(path))invalidateReferenceReads();
  for(const listener of apiChangeListeners)listener(path);
  return result.data;
 }finally{if(changeSession)clearApiReadCache();}
}
export async function apiPage<T>(path:string,signal?:AbortSignal):Promise<{
 data:T[];meta:{nextCursor?:string|null;unreadCount?:number}}>{
 const payload=await readEnvelope<T[]>(path,signal);
 if(!Array.isArray(payload.data))throw new ApiError(502,"INVALID_RESPONSE","The service returned an invalid record list");
 return {data:payload.data,meta:payload.meta??{}};
}
export function newIdempotencyKey(){return crypto.randomUUID();}
export async function liveSession(signal?:AbortSignal):Promise<LiveSession>{
 const started=authEpoch;
 const session=await api<LiveSession>("/auth/session",{signal}).catch(error=>{
  if(started===authEpoch&&error instanceof ApiError&&error.status===401)clearApiReadCache();
  throw error;
 });
 if(!["admin","driver","advertiser"].includes(session.role)||!session.csrfToken||
    !Number.isFinite(Date.parse(session.expiresAt))||Date.parse(session.expiresAt)<=Date.now())
  throw new ApiError(401,"SESSION_INVALID","Authentication needs renewal");
 if(started===authEpoch&&typeof window!=="undefined"){
  if(sessionScope&&(sessionScope.userId!==session.userId||sessionScope.role!==session.role||sessionScope.expiresAt!==session.expiresAt))clearApiReadCache();
  sessionScope={userId:session.userId,role:session.role,expiresAt:session.expiresAt};
 }
 return session;
}
export async function downloadApiCsv(path:string,filename:string){
 const r=await request(path);
 if(!r.ok)throw new ApiError(r.status,"EXPORT_FAILED","Could not export live records");
 if(!(r.headers.get("content-type")??"").includes("text/csv"))
  throw new ApiError(502,"EXPORT_TYPE_INVALID","Invalid export response");
 const url=URL.createObjectURL(await r.blob());
 try{
  const anchor=document.createElement("a");anchor.href=url;anchor.download=filename;
  document.body.append(anchor);anchor.click();anchor.remove();
 }finally{window.setTimeout(()=>URL.revokeObjectURL(url),1000);}
}
