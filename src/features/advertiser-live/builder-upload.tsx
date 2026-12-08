"use client";
import * as React from "react";
import Image from "next/image";
import { UploadCloud,FileImage,CheckCircle2,Clock3,X } from "lucide-react";
import { api,newIdempotencyKey } from "@/services/api-client";
import {creativeThumbnailPixels,saveCreativeThumbnail} from "./creative-thumbnail-capture";
import { uploadCloudinaryForm,type CloudinaryUploadFields } from "@/services/cloudinary-upload";
import { message,Notice,type Creative } from "./common";
import { videoSlotError,type SlotDuration } from "./slot-video.mjs";
import "./builder-upload.css";
export type UploadAsset={id:string;state:string;failureCode:string|null};
type Asset=UploadAsset;
export const assetInProcessing=(state:string)=>state==="uploaded"||state==="processing";
type UploadAction="upload"|"status"|"register";
function CreativeProcessingStatus({state}:{state:string}){
 const running=state==="processing";
 const ready=state==="ready";
 if(!running&&!ready&&state!=="uploaded")return null;
 return <div className="bma-creative-processing" role="status" aria-live="polite" aria-atomic="true" data-processing-state={state}>
  <span className="bma-creative-processing-icon" aria-hidden="true">
   {running?<span className="bma-upload-progress-ring"/>:ready?<CheckCircle2 size={19}/>:<Clock3 size={19}/>}
  </span>
  <div><strong>{running?"Processing creative…":ready?"Ready to send for review":"Uploaded · waiting for processing"}</strong>
   <p>{running?"Checking file integrity, scanning for malware, and preparing the media for review.":ready?"Safety and format checks passed. Send it for approval when ready.":"Your file is stored privately. Safety checks haven’t started yet; you can return to this upload in Creative Library."}</p>
  </div>
 </div>;
}
type Intent={assetId:string;uploadUrl:string;requiredHeaders:Record<string,string>;uploadMethod?:"PUT"|"POST";uploadFields?:CloudinaryUploadFields};
export function BuilderUpload({businessId,csrfToken,placement,slotDuration,onCreated,onUploadFailed,onUploaded,existingAsset}:{businessId:string;csrfToken:string;placement:string;slotDuration?:SlotDuration;onCreated:(c:Creative)=>void;onUploadFailed?:()=>void;onUploaded?:(asset:UploadAsset)=>void;existingAsset?:UploadAsset}){
 const [file,setFile]=React.useState<File|null>(null),[preview,setPreview]=React.useState(""),[name,setName]=React.useState(""),[asset,setAsset]=React.useState<Asset|null>(existingAsset??null),[activeAction,setActiveAction]=React.useState<UploadAction|null>(null),[error,setError]=React.useState("");
 const [previewError,setPreviewError]=React.useState(false),[registered,setRegistered]=React.useState(false);
 const [videoMetadata,setVideoMetadata]=React.useState<{url:string;duration:number;width:number;height:number}|null>(null);
 const isVideo=file?.type==="video/mp4";
 const bike=slotDuration!==undefined&&placement.toLowerCase()==="bike_rear";
 const maxBytes=(bike?20:100)*1024*1024;
 const fileError=bike?"Use a vertical 9:16 MP4 up to 20 MB.":"Use PNG, JPEG or MP4 up to 100 MB.";
 const measured=videoMetadata?.url===preview?videoMetadata.duration:null;
 const shapeError=bike&&videoMetadata?.url===preview&&measured!==null&&Number.isFinite(measured)&&
    (!videoMetadata.width||!videoMetadata.height||videoMetadata.width*16!==videoMetadata.height*9)?"Bike Bag ads need a vertical 9:16 video (for example, 1080 × 1920).":null;
 const lengthError=isVideo&&measured!==null?(slotDuration?videoSlotError(measured,slotDuration):!Number.isFinite(measured)||measured<=0||Math.ceil(measured*1000)>=30000?"Use an MP4 shorter than 30 seconds for our available slots.":null):null;
 const durationError=lengthError??shapeError;
 const checkingVideo=isVideo&&measured===null;
 const busy=activeAction!==null;
 const pendingId=asset&&assetInProcessing(asset.state)&&!registered?asset.id:null;
 React.useEffect(()=>{
  if(!pendingId)return;
  const controller=new AbortController();
  let timer:number;
  const began=Date.now();
  async function check(){
   let delay=10_000;
   if(document.visibilityState==="visible"){
    try{
     const updated=await api<Asset>("/creatives/assets/"+pendingId,{signal:controller.signal});
     if(controller.signal.aborted)return;
     setAsset(current=>current?.id===updated.id&&assetInProcessing(current.state)&&
       !(current.state==="processing"&&updated.state==="uploaded")?updated:current);
     if(!assetInProcessing(updated.state))return;
     delay=updated.state==="processing"?2200:Date.now()-began<12_000?3500:12_000;
    }catch{if(controller.signal.aborted)return;}
   }
   if(!controller.signal.aborted&&Date.now()-began<180000)timer=window.setTimeout(check,delay);
  }
  // Start observing promptly after upload, then back off while the worker queue is idle.
  timer=window.setTimeout(check,900);
  return()=>{controller.abort();window.clearTimeout(timer);};
 },[pendingId]);
 const inFlight=React.useRef(false);
 const fileInput=React.useRef<HTMLInputElement>(null);
 const identity=React.useRef(new Map<string,string>());
 function idem(key:string){let id=identity.current.get(key);if(!id){id=newIdempotencyKey();identity.current.set(key,id);}return id;}
 React.useEffect(()=>{if(!preview)return;return()=>URL.revokeObjectURL(preview);},[preview]);
 React.useEffect(()=>{
  if(!preview||!isVideo)return;
  const timer=window.setTimeout(()=>setVideoMetadata(current=>current?.url===preview?current:{url:preview,duration:NaN,width:0,height:0}),12000);
  return()=>window.clearTimeout(timer);
 },[preview,isVideo]);
 function choose(candidate:File|null){
  identity.current.clear();
  const valid=candidate&&(bike?candidate.type==="video/mp4":["image/png","image/jpeg","video/mp4"].includes(candidate.type))&&candidate.size>=16&&candidate.size<=maxBytes;
  const f=valid?candidate:null;
  setFile(f);setAsset(null);setVideoMetadata(null);setPreview(f?URL.createObjectURL(f):"");setPreviewError(false);setRegistered(false);
  setName(f?f.name.replace(/\.[^.]+$/,"").slice(0,180):"");
  setError(candidate&&!valid?fileError:"");
  if(!f&&fileInput.current)fileInput.current.value="";
 }
 async function run(action:UploadAction){
  if(inFlight.current)return;
  inFlight.current=true;setActiveAction(action);setError("");
  try{
   if(action==="upload"){
    if(!file||!(bike?file.type==="video/mp4":["image/png","image/jpeg","video/mp4"].includes(file.type))||file.size<16||file.size>maxBytes)throw Error(fileError);
    if(file.type==="video/mp4"){
     if(measured===null)throw Error("Wait for the video length to be checked.");
     if(durationError)throw Error(durationError);
    }
    const still=creativeThumbnailPixels(file).catch(()=>null);
    const buffer=await file.arrayBuffer();
    const sha256=Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",buffer))).map(b=>b.toString(16).padStart(2,"0")).join("");
    const intent=await api<Intent>("/creatives/upload-intents",{method:"POST",csrfToken,idempotencyKey:newIdempotencyKey(),body:{businessId,contentType:file.type,sizeBytes:file.size,sha256}});
    const target=new URL(intent.uploadUrl);if(target.protocol!=="https:"||target.username||target.password)throw Error("Unsafe storage address.");
    const result=intent.uploadMethod==="POST"?await uploadCloudinaryForm(intent.uploadUrl,intent.uploadFields,file):await fetch(target,{method:"PUT",body:buffer,headers:intent.requiredHeaders,credentials:"omit",redirect:"error",referrerPolicy:"no-referrer",signal:AbortSignal.timeout(180000)});
    if(!result.ok)throw Error("Upload failed. Please try again.");
    const uploaded=await api<Asset>("/creatives/assets/"+intent.assetId+"/complete",{method:"POST",csrfToken,body:{}});
    setAsset(uploaded);onUploaded?.(uploaded);
    // A failed or slow thumbnail never blocks upload/draft/checkout.
    void still.then(rgb=>rgb?saveCreativeThumbnail(uploaded.id,sha256,rgb,csrfToken):undefined).catch(()=>{});
   }else if(action==="status"&&asset)setAsset(await api<Asset>("/creatives/assets/"+asset.id));
   else if(action==="register"&&!registered&&asset?.state==="ready"&&name.trim()){
    if(checkingVideo||durationError)throw Error(durationError??"Wait for the video length to be checked.");
    const c=await api<Creative>("/creatives",{method:"POST",csrfToken,idempotencyKey:idem("register:"+asset.id+":"+name.trim()),body:{businessId,title:name.trim(),placement,mediaAssetId:asset.id}});
    onCreated(c);setRegistered(true);
   }
  }catch(e){setError(message(e));onUploadFailed?.();}finally{inFlight.current=false;setActiveAction(null);}
 }
 return <div className="bma-builder-upload">
  <div className="bma-builder-creative-grid">
   <label className="bma-builder-drop"><UploadCloud size={28} aria-hidden="true"/><strong>{file?"Replace creative file":"Choose a creative file"}</strong><span>{bike?"Vertical 9:16 MP4":"PNG, JPEG or MP4"} · up to {bike?20:100} MB · videos under {slotDuration??30}s</span><input ref={fileInput} type="file" accept={bike?"video/mp4":"image/png,image/jpeg,video/mp4"} aria-label={slotDuration?"Upload campaign creative":"Upload library creative"} disabled={busy} onChange={e=>choose(e.target.files?.[0]??null)}/></label>
   <figure className="bma-builder-creative-preview" aria-label="Creative preview">
    <figcaption><strong>Creative preview</strong><small>Previewed from this device</small></figcaption>
    <div className="bma-builder-preview-stage" data-empty={!preview||previewError}>
     {preview&&!previewError&&file?.type.startsWith("image/")?<Image unoptimized src={preview} alt="Local creative preview" width={640} height={360} onError={()=>setPreviewError(true)}/>:
      preview&&!previewError&&file?.type==="video/mp4"?<video key={preview} src={preview} controls playsInline preload="metadata" aria-label="Local video preview" onLoadedMetadata={e=>setVideoMetadata({url:preview,duration:e.currentTarget.duration,width:e.currentTarget.videoWidth,height:e.currentTarget.videoHeight})} onDurationChange={e=>{if(e.currentTarget.readyState>=1)setVideoMetadata({url:preview,duration:e.currentTarget.duration,width:e.currentTarget.videoWidth,height:e.currentTarget.videoHeight});}} onError={()=>{setPreviewError(true);setVideoMetadata({url:preview,duration:NaN,width:0,height:0});}}/>:
      <div><FileImage size={28} aria-hidden="true"/><p>{previewError?"This file can’t be previewed on this device.":"Choose a file to see it here before uploading."}</p></div>}
    </div>
    {file&&<small className="bma-builder-preview-filename">{file.name}</small>}
   </figure>
   <div className="bma-builder-creative-controls">
    {(file||asset)&&!registered&&<label className="bma-ref-full-label">Creative name<input value={name} maxLength={180} disabled={busy} onChange={e=>setName(e.target.value)}/></label>}
    <div className="bma-builder-upload-actions">
     {!registered&&!asset&&<button type="button" className="bma-ref-btn-primary" disabled={busy||!file||checkingVideo||!!durationError} aria-busy={activeAction==="upload"} onClick={()=>void run("upload")}>{activeAction==="upload"?<><span className="bma-upload-progress-ring" aria-hidden="true"/>Uploading file…</>:"Upload file"}</button>}
     {pendingId&&<button type="button" className="bma-ref-btn-light" disabled={busy} onClick={()=>void run("status")}>{activeAction==="status"?"Checking status…":"Refresh processing status"}</button>}
     {asset?.state==="ready"&&!registered&&<button type="button" className="bma-ref-btn-primary" disabled={busy||!name.trim()||checkingVideo||!!durationError} onClick={()=>void run("register")}>{slotDuration?"Add creative for review":"Send for review"}</button>}
     {file&&<button type="button" className="bma-ref-btn-light" onClick={()=>choose(null)} disabled={busy}><X size={14} aria-hidden="true"/>Clear preview</button>}
    </div>
    {activeAction==="upload"&&<p className="bma-upload-progress-message" role="status">Uploading and verifying your file. Keep this page open.</p>}
    {registered&&<p className="bma-builder-preview-status" role="status"><CheckCircle2 size={16} aria-hidden="true"/> {slotDuration?"Creative added and selected.":"Creative saved to your library."} Review is still required.</p>}
   </div>
  </div>
  {asset&&!registered&&<CreativeProcessingStatus state={asset.state}/>}
  {asset?.state==="rejected"&&<Notice kind="error">This file did not pass processing. Re-export it as a supported file and try again.{asset.failureCode? " Error: "+asset.failureCode+".":""}</Notice>}
  {checkingVideo&&<p role="status" className="bma-ref-footnote">Checking video dimensions and length…</p>}
  {(error||durationError)&&<Notice kind="error">{error||durationError}</Notice>}
  <p className="bma-ref-footnote">Previewing does not upload your file. Files are checked privately before review, and approval is required before campaign submission.</p>
 </div>;
}
