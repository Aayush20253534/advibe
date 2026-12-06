"use client";
import * as React from "react";
import Image from "next/image";
import { UploadCloud,FileImage } from "lucide-react";
import { api,newIdempotencyKey } from "@/services/api-client";
import { uploadCloudinaryForm,type CloudinaryUploadFields } from "@/services/cloudinary-upload";
import { message,Notice,type Creative } from "./common";
type Asset={id:string;state:string;failureCode:string|null};
type Intent={assetId:string;uploadUrl:string;requiredHeaders:Record<string,string>;uploadMethod?:"PUT"|"POST";uploadFields?:CloudinaryUploadFields};
export function BuilderUpload({businessId,csrfToken,placement,onCreated}:{businessId:string;csrfToken:string;placement:string;onCreated:(c:Creative)=>void}){
 const [file,setFile]=React.useState<File|null>(null),[preview,setPreview]=React.useState(""),[name,setName]=React.useState(""),[asset,setAsset]=React.useState<Asset|null>(null),[busy,setBusy]=React.useState(false),[error,setError]=React.useState("");
 const fileInput=React.useRef<HTMLInputElement>(null);
 const identity=React.useRef(new Map<string,string>());
 function idem(key:string){let id=identity.current.get(key);if(!id){id=newIdempotencyKey();identity.current.set(key,id);}return id;}
 React.useEffect(()=>{if(!file)return;const url=URL.createObjectURL(file);setPreview(url);return()=>URL.revokeObjectURL(url);},[file]);
 function choose(f:File|null){setFile(f);setAsset(null);setPreview("");setError("");if(f)setName(f.name.replace(/\.[^.]+$/,"").slice(0,180));}
 async function run(action:"upload"|"status"|"register"){
  if(busy)return;
  setBusy(true);setError("");
  try{
   if(action==="upload"){
    if(!file||!["image/png","image/jpeg","video/mp4"].includes(file.type)||file.size<16||file.size>104857600)throw Error("Use PNG, JPEG or MP4 up to 100 MB.");
    const buffer=await file.arrayBuffer();
    const sha256=Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",buffer))).map(b=>b.toString(16).padStart(2,"0")).join("");
    const intent=await api<Intent>("/creatives/upload-intents",{method:"POST",csrfToken,idempotencyKey:idem("upload:"+sha256),body:{businessId,contentType:file.type,sizeBytes:file.size,sha256}});
    const target=new URL(intent.uploadUrl);if(target.protocol!=="https:"||target.username||target.password)throw Error("Unsafe storage address.");
    const result=intent.uploadMethod==="POST"?await uploadCloudinaryForm(intent.uploadUrl,intent.uploadFields,file):await fetch(target,{method:"PUT",body:buffer,headers:intent.requiredHeaders,credentials:"omit",redirect:"error",referrerPolicy:"no-referrer",signal:AbortSignal.timeout(180000)});
    if(!result.ok)throw Error("Upload failed. Please try again.");
    setAsset(await api<Asset>("/creatives/assets/"+intent.assetId+"/complete",{method:"POST",csrfToken,body:{}}));
   }else if(action==="status"&&asset)setAsset(await api<Asset>("/creatives/assets/"+asset.id));
   else if(action==="register"&&asset?.state==="ready"&&name.trim()){
    const c=await api<Creative>("/creatives",{method:"POST",csrfToken,idempotencyKey:idem("register:"+asset.id+":"+name.trim()),body:{businessId,title:name.trim(),placement,mediaAssetId:asset.id}});
    onCreated(c);choose(null);setName("");if(fileInput.current)fileInput.current.value="";
   }
  }catch(e){setError(message(e));}finally{setBusy(false);}
 }
 return <div className="bma-builder-upload">
  <label className="bma-builder-drop"><UploadCloud size={28}/><strong>{file?file.name:"Choose a creative file"}</strong><span>PNG, JPEG or MP4 · up to 100 MB</span><input ref={fileInput} type="file" accept="image/png,image/jpeg,video/mp4" aria-label="Upload campaign creative" disabled={busy} onChange={e=>choose(e.target.files?.[0]??null)}/></label>
  {file&&<div className="bma-builder-preview">{preview&&file.type.startsWith("image/")?<Image unoptimized src={preview} alt="Local creative preview" width={320} height={180}/>:preview&&file.type==="video/mp4"?<video src={preview} controls preload="metadata" aria-label="Local video preview"/>:<FileImage size={30}/>}<div><strong>Local file preview</strong><small>Not a reviewed or published asset.</small></div></div>}
  {file&&<label className="bma-ref-full-label">Creative name<input value={name} maxLength={180} onChange={e=>setName(e.target.value)}/></label>}
  <div className="bma-builder-upload-actions"><button type="button" className="bma-ref-btn-primary" disabled={busy||!file||!!asset} onClick={()=>void run("upload")}>{busy?"Working…":"Upload file"}</button>{asset&&<><button type="button" className="bma-ref-btn-light" disabled={busy} onClick={()=>void run("status")}>Check processing status</button><span>File status: {asset.state}{asset.failureCode?" · "+asset.failureCode:""}</span></>}{asset?.state==="ready"&&<button type="button" className="bma-ref-btn-primary" disabled={busy||!name.trim()} onClick={()=>void run("register")}>Add creative for review</button>}</div>
  {error&&<Notice kind="error">{error}</Notice>}
  <p className="bma-ref-footnote">Files are uploaded to configured private storage, checked and processed before creative registration. Approval is required before campaign submission.</p>
 </div>;
}
