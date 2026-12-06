"use client";

import * as React from "react";
import Image from "next/image";
import {CircleAlert,FileImage,ImagePlus,Megaphone} from "lucide-react";
import {api} from "@/services/api-client";
import {message,useAuth} from "./common";
import {creativeThumbnailPixels,creativeThumbnailUpdated,saveCreativeThumbnail} from "./creative-thumbnail-capture";

type Preview={png:string|null;canAdd:boolean};
export function CampaignCreativeThumbnail({assetId}:{assetId?:string|null}){
 return assetId?<PrivateThumbnail key={assetId} assetId={assetId}/>:<Megaphone size={19} aria-hidden="true"/>;
}
function PrivateThumbnail({assetId}:{assetId:string}){
 const {session}=useAuth();
 const slot=React.useRef<HTMLSpanElement>(null);
 const [visible,setVisible]=React.useState(false);
 const [preview,setPreview]=React.useState<Preview|null>(null);
 const [version,refresh]=React.useReducer((n:number)=>n+1,0);
 const [busy,setBusy]=React.useState(false),[error,setError]=React.useState("");
 const fileInput=React.useRef<HTMLInputElement>(null);
 React.useEffect(()=>{
  const node=slot.current;
  if(!node)return;
  if(typeof globalThis.IntersectionObserver!=="function"){const t=globalThis.setTimeout(()=>setVisible(true),0);return()=>window.clearTimeout(t);}
  const observer=new IntersectionObserver(entries=>{
   if(entries.some(entry=>entry.isIntersecting)){observer.disconnect();setVisible(true);}
  },{rootMargin:"160px"});
  observer.observe(node);
  return()=>observer.disconnect();
 },[]);
 React.useEffect(()=>{
  if(!visible)return;
  const controller=new AbortController();
  void api<Preview>("/creatives/assets/"+encodeURIComponent(assetId)+"/thumbnail",{signal:controller.signal})
   .then(data=>{if(!controller.signal.aborted)setPreview(data);})
   .catch(()=>{if(!controller.signal.aborted)setPreview(null);});
  const updated=(event:Event)=>{if(event instanceof CustomEvent&&event.detail===assetId)refresh();};
  window.addEventListener(creativeThumbnailUpdated,updated);
  return()=>{controller.abort();window.removeEventListener(creativeThumbnailUpdated,updated);};
 },[assetId,visible,version]);
 async function add(file:File|null){
  if(!file||busy)return;
  setBusy(true);setError("");
  try{
   if(!["video/mp4","image/png","image/jpeg"].includes(file.type)||file.size<16||file.size>104857600)
    throw Error("Select the original MP4, PNG, or JPEG file (up to 100 MB).");
   const [digest,rgb]=await Promise.all([
    file.arrayBuffer().then(bytes=>crypto.subtle.digest("SHA-256",bytes)),
    creativeThumbnailPixels(file),
   ]);
   const sha256=Array.from(new Uint8Array(digest),b=>b.toString(16).padStart(2,"0")).join("");
   await saveCreativeThumbnail(assetId,sha256,rgb,session.csrfToken);
  }catch(e){setError(message(e));}
  finally{setBusy(false);if(fileInput.current)fileInput.current.value="";}
 }
 const png=preview?.png;
 const imageSrc=typeof png==="string"&&png.startsWith("iVBORw0KGgo")&&png.length<=30000&&/^[A-Za-z0-9+/=]+$/.test(png)? "data:image/png;base64,"+png:null;
 return <span ref={slot} className="relative flex size-full items-center justify-center">
  {imageSrc?<Image unoptimized src={imageSrc} alt="Uploaded creative preview" width={96} height={72} className="bma-ref-thumb"/>:
   preview?.canAdd?<><button type="button" aria-label="Add preview from original creative" aria-busy={busy} disabled={busy}
    title={error||"Add a preview by selecting the exact original file. The original isn’t uploaded again."}
    onClick={()=>fileInput.current?.click()} className="flex size-full items-center justify-center rounded-md hover:bg-blue-100 focus-visible:ring-2 focus-visible:ring-blue-600">
     {error?<CircleAlert size={18} className="text-red-700" aria-hidden="true"/>:<ImagePlus size={18} aria-hidden="true"/>}
    </button>
    <input hidden ref={fileInput} accept="video/mp4,image/png,image/jpeg" type="file" aria-label="Original creative file for preview" onChange={e=>void add(e.target.files?.[0]??null)}/>
    {error&&<span role="alert" className="sr-only">{error}</span>}
   </>:<FileImage size={18} aria-label="No creative preview available"/>}
 </span>;
}
