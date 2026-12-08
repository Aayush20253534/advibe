import { createHash } from "node:crypto";
import { HttpError } from "../lib/http-error.js";

export interface UploadTarget {url:string;headers:Record<string,string>;method?:"PUT"|"POST";fields?:Record<string,string>}
const suffix:Record<string,string>={"application/pdf":"pdf","image/jpeg":"jpg","image/png":"png","image/webp":"webp","video/mp4":"mp4"};
const mimeByExt:Record<string,string>={pdf:"application/pdf",jpg:"image/jpeg",png:"image/png",webp:"image/webp",mp4:"video/mp4"};
export const isCloudinaryKey=(key:string)=>key.startsWith("cloudinary/");
export function storageKeyFor(base:string,mime:string,provider=process.env.CLOUD_STORAGE_PROVIDER??"s3"){
 if(provider!=="cloudinary")return base;
 const ext=suffix[mime];if(!ext)throw new HttpError(422,"MEDIA_TYPE_INVALID","Unsupported private file type");
 return "cloudinary/"+base+"."+ext;
}
export function cloudinaryConfig(env:NodeJS.ProcessEnv){
 const name=env.CLOUDINARY_CLOUD_NAME??"",apiKey=env.CLOUDINARY_API_KEY??"",secret=env.CLOUDINARY_API_SECRET??"";
 if(!/^[a-zA-Z0-9_-]{1,80}$/.test(name)||!apiKey.trim()||!secret.trim())throw Error("Cloudinary requires CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY and CLOUDINARY_API_SECRET");
 if(env.CLOUDINARY_PRIVATE_STORAGE_APPROVED!=="true")throw Error("CLOUDINARY_PRIVATE_STORAGE_APPROVED is required after private storage review");
 return {name,apiKey,secret};
}
function keyInfo(key:string){
 if(!/^cloudinary\/(?:kyc|creative-source|creative-processed|support-screenshots)\/[a-zA-Z0-9/_-]+\.(pdf|jpg|png|mp4|webp)$/.test(key))throw new HttpError(422,"STORAGE_KEY_INVALID","Invalid private file key");
 return {id:key,mime:mimeByExt[key.split(".").pop()!]!};
}
function signature(params:Record<string,string>,secret:string){
 return createHash("sha256").update(Object.keys(params).sort().map(k=>k+"="+params[k]).join("&")+secret).digest("hex");
}
function fail(){return new HttpError(503,"PRIVATE_STORAGE_UNAVAILABLE","Private Cloudinary storage unavailable");}
type Info={sizeBytes:number;contentType:string;versionId:string};
export function cloudinaryStorage(env:NodeJS.ProcessEnv=process.env,request:typeof fetch=fetch){
 const config=()=>cloudinaryConfig(env);
 function endpoint(path:string){return "https://api.cloudinary.com/v1_1/"+config().name+path;}
 function signed(params:Record<string,string>){const {apiKey,secret}=config();return {...params,api_key:apiKey,signature:signature(params,secret)};}
 function auth(){const {apiKey,secret}=config();return "Basic "+Buffer.from(apiKey+":"+secret).toString("base64");}
 function fields(key:string,mime:string){
  const info=keyInfo(key);if(info.mime!==mime)throw new HttpError(422,"MEDIA_TYPE_INVALID","Private file type mismatch");
  return signed({public_id:info.id,type:"authenticated",overwrite:"false",backup:"false",timestamp:String(Math.floor(Date.now()/1000))});
 }
 async function head(key:string,timeoutMs=15000,deadline?:AbortSignal):Promise<Info>{
  const {id,mime}=keyInfo(key);
  const r=await request(endpoint("/resources/raw/authenticated/"+encodeURIComponent(id)),{headers:{Authorization:auth()},redirect:"error",signal:deadline?AbortSignal.any([deadline,AbortSignal.timeout(timeoutMs)]):AbortSignal.timeout(timeoutMs)});
  if(!r.ok)throw fail();
  const a=await r.json() as {public_id?:string;resource_type?:string;type?:string;asset_id?:string;version?:number;bytes?:number};
  if(a.public_id!==id||a.resource_type!=="raw"||a.type!=="authenticated"||!a.asset_id||!Number.isSafeInteger(a.version)||!Number.isSafeInteger(a.bytes)||a.bytes!<1)throw fail();
  // Immutable public IDs and overwrite=false; preserve provider asset identity plus version.
  return {sizeBytes:a.bytes!,contentType:mime,versionId:"cloudinary:"+a.asset_id+":"+a.version};
 }
 async function signedRead(key:string,version:string,attachment:boolean,ttl=60,deadline?:AbortSignal){
  const current=await head(key,attachment?15000:3500,deadline);if(current.versionId!==version)throw new HttpError(409,"DOCUMENT_VERSION_CHANGED","Private file version changed");
  const {id}=keyInfo(key);
  // Raw public IDs contain their extension; format is omitted (same as SDK for raw).
  const params=signed({public_id:id,type:"authenticated",timestamp:String(Math.floor(Date.now()/1000)),expires_at:String(Math.floor(Date.now()/1000)+ttl),attachment:String(attachment)});
  return endpoint("/raw/download")+"?"+new URLSearchParams(params).toString();
 }
 async function signedGet(key:string,version:string){
  return signedRead(key,version,true);
 }
 async function signedInlineGet(key:string,version:string,ttl:60|120=60){
  if(!key.startsWith("cloudinary/creative-source/")||!key.endsWith(".mp4"))
   throw new HttpError(422,"MEDIA_TYPE_INVALID","Only the exact private MP4 source can be played");
  return signedRead(key,version,false,ttl);
 }
 async function readVersion(key:string,version:string,maxBytes:number,deadline?:AbortSignal){
  const url=await signedRead(key,version,true,60,deadline);
  const before=await head(key,15000,deadline);if(before.versionId!==version||before.sizeBytes>maxBytes)throw fail();
  const res=await request(url,{redirect:"error",signal:deadline??AbortSignal.timeout(120000)});
  if(!res.ok||!res.body)throw fail();
  const reader=res.body.getReader();const chunks:Buffer[]=[];let size=0;
  try{while(true){const part=await reader.read();if(part.done)break;size+=part.value.byteLength;if(size>maxBytes)throw fail();chunks.push(Buffer.from(part.value));}}finally{await reader.cancel().catch(()=>{});}
  const after=await head(key,15000,deadline);if(after.versionId!==version||size!==before.sizeBytes)throw fail();
  return Buffer.concat(chunks);
 }
 return {
  async signedPut(key:string,mime:string,size:number,seconds:number):Promise<UploadTarget>{
   if(!Number.isSafeInteger(size)||size<1||size>104857600||seconds<1)throw new HttpError(422,"UPLOAD_INVALID","Invalid upload intent");
   return {url:endpoint("/raw/upload"),headers:{},method:"POST",fields:fields(key,mime)};
  },
  head,signedGet,signedInlineGet,readVersion,
  async writeProcessed(key:string,mime:string,bytes:Buffer){
   const form=new FormData();for(const [k,v] of Object.entries(fields(key,mime)))form.append(k,v);
   form.append("file",new Blob([new Uint8Array(bytes)],{type:mime}),"media."+suffix[mime]);
   const result=await request(endpoint("/raw/upload"),{method:"POST",body:form,redirect:"error",signal:AbortSignal.timeout(120000)});
   if(!result.ok)throw fail();
   const info=await head(key);if(info.sizeBytes!==bytes.length)throw fail();
   const saved=await readVersion(key,info.versionId,bytes.length);
   if(!saved.equals(bytes))throw fail();
   return info;
  },
  async remove(key:string){
   const {id}=keyInfo(key);
   // Delete only the exact authenticated asset; backup=false on upload is required.
   const params=signed({public_id:id,type:"authenticated",invalidate:"true",timestamp:String(Math.floor(Date.now()/1000))});
   const r=await request(endpoint("/raw/destroy"),{method:"POST",body:new URLSearchParams(params),redirect:"error",signal:AbortSignal.timeout(15000)});
   if(!r.ok)throw fail();
   const result=await r.json() as {result?:string};
   if(!["ok","not found"].includes(result.result??""))throw fail();
  },
 };
}
