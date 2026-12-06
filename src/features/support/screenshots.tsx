"use client";

import * as React from "react";
import { ImagePlus, Paperclip, X } from "lucide-react";
import { api } from "@/services/api-client";
import { uploadCloudinaryForm, type CloudinaryUploadFields } from "@/services/cloudinary-upload";

export const maxScreenshotBytes=20*1024*1024;
const formats:Record<string,string>={"image/png":"PNG","image/jpeg":"JPEG","image/webp":"WebP"};
export type ScreenshotSummary={contentType:string;sizeBytes:number};
type UploadIntent={id:string;uploadUrl:string;headers:Record<string,string>;uploadMethod:"POST"|"PUT";uploadFields?:CloudinaryUploadFields};
export type ScreenshotDraft={file:File;intent?:UploadIntent;uploaded?:boolean;verified?:boolean};

export function checkScreenshot(file:File):string|null{
 return !formats[file.type]?"Choose a PNG, JPEG, or WebP screenshot."
  :file.size<16||file.size>maxScreenshotBytes?"Choose a screenshot no larger than 20 MB.":null;
}
function safeHttps(value:string):URL{
 const url=new URL(value);
 if(url.protocol!=="https:"||url.username||url.password||url.hash)throw new Error("The screenshot service returned an invalid address.");
 return url;
}
export async function prepareSupportScreenshot(draft:ScreenshotDraft,businessId:string,csrfToken:string,progress:(step:string)=>void):Promise<string>{
 if(draft.verified&&draft.intent)return draft.intent.id;
 const validation=checkScreenshot(draft.file);
 if(validation)throw Error(validation);
 if(!draft.intent){
  progress("Preparing screenshot…");
  draft.intent=await api<UploadIntent>("/support/screenshot-uploads",{method:"POST",csrfToken,
   body:{businessId,contentType:draft.file.type,sizeBytes:draft.file.size}});
 }
 if(!draft.uploaded){
  progress("Uploading screenshot…");
  const target=safeHttps(draft.intent.uploadUrl);
  const attempt=draft.intent.uploadMethod==="POST"
   ?await uploadCloudinaryForm(target.href,draft.intent.uploadFields,draft.file)
   :await fetch(target,{method:"PUT",body:draft.file,headers:draft.intent.headers,credentials:"omit",
    referrerPolicy:"no-referrer",redirect:"error",signal:AbortSignal.timeout(180000)});
  if(!attempt.ok){draft.intent=undefined;throw Error("The screenshot could not be uploaded. Try again or remove it.");}
  draft.uploaded=true;
 }
 progress("Verifying screenshot…");
 await api("/support/screenshot-uploads/"+encodeURIComponent(draft.intent.id)+"/complete",{method:"POST",csrfToken,body:{}});
 draft.verified=true;
 return draft.intent.id;
}
export function ScreenshotPicker({value,disabled,onChange}:{value:File|null;disabled:boolean;onChange:(file:File|null)=>void}){
 const input=React.useRef<HTMLInputElement>(null);
 return <div className="grid min-w-0 grid-cols-1 gap-2 rounded-xl border border-line bg-paper p-4">
  <label className="grid min-w-0 grid-cols-1 gap-1 text-sm font-semibold text-ink">
   <span className="flex flex-wrap items-center gap-2"><ImagePlus size={17} aria-hidden="true"/> Screenshot <span className="text-xs font-normal text-ink-muted">Optional</span></span>
   <span className="text-xs font-normal text-ink-muted">PNG, JPEG or WebP · up to 20 MB. Crop or redact passwords, OTPs, and payment details before attaching.</span>
   <input className="w-full min-w-0 max-w-full text-sm file:me-3 file:rounded-lg file:border-0 file:bg-surface file:px-3 file:py-2 file:text-sm file:font-semibold" ref={input} type="file" aria-label="Attach issue screenshot" disabled={disabled}
    accept="image/png,image/jpeg,image/webp" onChange={event=>{const file=event.target.files?.[0];event.target.value="";if(file)onChange(file);}}/>
  </label>
  {value&&<div className="flex flex-wrap items-center gap-2 text-sm"><span className="min-w-0 break-all text-ink-muted">{value.name}</span>
   <button className="inline-flex items-center gap-1 font-semibold text-signal hover:underline" type="button" disabled={disabled}
    onClick={()=>{if(input.current)input.current.value="";onChange(null);}}><X size={15} aria-hidden="true"/> Remove screenshot</button>
  </div>}
 </div>;
}
export function SupportScreenshotLink({ticketId,screenshot}:{ticketId:string;screenshot:ScreenshotSummary}){
 const [url,setUrl]=React.useState(""),[busy,setBusy]=React.useState(false),[error,setError]=React.useState("");
 React.useEffect(()=>{
  if(!url)return;
  const timer=window.setTimeout(()=>setUrl(""),50000);
  return ()=>window.clearTimeout(timer);
 },[url]);
 async function requestDownload(){
  if(busy)return;
  setBusy(true);setError("");
  try{
   const data=await api<{url:string}>("/support/tickets/"+encodeURIComponent(ticketId)+"/screenshot");
   setUrl(safeHttps(data.url).href);
  }catch(e){setError(e instanceof Error?e.message:"Screenshot unavailable.");}finally{setBusy(false);}
 }
 const size=screenshot.sizeBytes>=1024*1024?(screenshot.sizeBytes/(1024*1024)).toFixed(1)+" MB":Math.ceil(screenshot.sizeBytes/1024)+" KB";
 return <div className="mt-2 flex flex-wrap items-center gap-2 text-sm">
  <span className="flex items-center gap-1.5 text-ink-muted"><Paperclip size={14} aria-hidden="true"/> {formats[screenshot.contentType]??"Image"} screenshot · {size}</span>
  {url?<a className="font-semibold text-signal underline" href={url} rel="noopener noreferrer" referrerPolicy="no-referrer" target="_blank">Download screenshot</a>:
   <button className="font-semibold text-signal underline" type="button" onClick={()=>void requestDownload()} disabled={busy}>{busy?"Preparing link…":"Get screenshot"}</button>}
  {error&&<span role="alert" className="text-red-700">{error}</span>}
 </div>;
}
