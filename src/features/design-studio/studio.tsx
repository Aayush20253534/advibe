"use client";

import * as React from "react";
import { Download, ImagePlus, LockKeyhole } from "lucide-react";
import { Button } from "@/components/ui";
import { useAuth } from "@/features/advertiser-live/common";
import { studioProducts } from "./catalogue.mjs";
import { parseStudioDraft, portableDraftMaxBytes } from "./draft.mjs";
import { StudioQuotePlanner } from "./quote-planner";
import { StudioCheckout } from "./studio-checkout";

const SIZE=1000;
const MAX_ARTWORK=4_000_000;
const PNG_SIGNATURE=[137,80,78,71,13,10,26,10];
const label="grid gap-1.5 text-sm font-semibold text-ink";
const input="min-h-10 rounded-lg border border-line bg-white px-3 py-2 text-sm";
type View="blank"|"example";

async function localArtwork(file:File){
 if(file.type!=="image/png"||file.size<33||file.size>MAX_ARTWORK)throw Error("Choose a PNG image up to 4 MB.");
 const header=new Uint8Array(await file.slice(0,33).arrayBuffer());
 const data=new DataView(header.buffer),width=data.getUint32(16),height=data.getUint32(20);
 if(!PNG_SIGNATURE.every((v,i)=>header[i]===v)||data.getUint32(8)!==13||data.getUint32(12)!==0x49484452||
  !width||!height||width>2500||height>2500||width*height>5_000_000)throw Error("Choose a valid PNG under 2,500 pixels per side and 5 megapixels.");
 return createImageBitmap(file);
}

export function DesignStudio(){
 const {business,session}=useAuth();
 if(!business)return null;
 return <StudioWorkspace businessId={business.id} csrfToken={session.csrfToken} key={business.id+":"+session.userId}/>;
}

function StudioWorkspace({businessId,csrfToken}:{businessId:string;csrfToken:string}){
 const [orderRevision,reloadOrders]=React.useReducer((n:number)=>n+1,0);
 const [request,setRequest]=React.useState<{productId:string;view:View;revision:number}>({productId:studioProducts[0]!.id,view:"blank",revision:0});
 const {productId,view,revision}=request;
 function select(productId:string,view:View){setRequest(previous=>({productId,view,revision:previous.revision+1}));}
 const [scale,setScale]=React.useState(75),[offset,setOffset]=React.useState(0);
 const [error,setError]=React.useState("");
 const [artwork,setArtwork]=React.useState<ImageBitmap|null>(null);
 const [source,setSource]=React.useState<File|null>(null);
 const [designName,setDesignName]=React.useState("Untitled concept");
 const [draftNotice,setDraftNotice]=React.useState("");
 const [result,setResult]=React.useState<{revision:number;concept:ImageBitmap|null}|null>(null);
 const concept=result?.revision===revision?result.concept:null;
 const status=result?.revision!==revision?"loading":concept?"ready":"error";
 const canvas=React.useRef<HTMLCanvasElement>(null),fileRun=React.useRef(0);
 const product=studioProducts.find(item=>item.id===productId)??studioProducts[0]!;
 React.useEffect(()=>{
  const control=new AbortController();
  let bitmap:ImageBitmap|undefined;
  void (async()=>{
   try{
    const url="/api/design-studio/"+encodeURIComponent(businessId)+"/"+product.id+"/"+view;
    const response=await fetch(url,{signal:control.signal,cache:"no-store",credentials:"same-origin"});
    if(!response.ok||response.headers.get("content-type")!=="image/webp")throw Error();
    bitmap=await createImageBitmap(await response.blob());
    if(control.signal.aborted){bitmap.close();return;}
    setResult({revision,concept:bitmap});
   }catch{if(!control.signal.aborted)setResult({revision,concept:null});}
  })();
  return ()=>{control.abort();bitmap?.close();};
 },[businessId,product.id,view,revision]);
 React.useEffect(()=>{
  const context=canvas.current?.getContext("2d");
  if(!context||!concept)return;
  context.clearRect(0,0,SIZE,SIZE);
  context.fillStyle="#ffffff";
  context.fillRect(0,0,SIZE,SIZE);
  context.drawImage(concept,0,0,SIZE,SIZE);
  if(!artwork||view!=="blank")return;
  const points=product.polygon.map(([x,y])=>[x*SIZE,y*SIZE] as const);
  const xs=points.map(p=>p[0]),ys=points.map(p=>p[1]);
  const xMin=Math.min(...xs),xMax=Math.max(...xs),yMin=Math.min(...ys),yMax=Math.max(...ys);
  const availableWidth=xMax-xMin,availableHeight=yMax-yMin;
  const fit=Math.min(availableWidth/artwork.width,availableHeight/artwork.height)*scale/100;
  const width=artwork.width*fit,height=artwork.height*fit;
  context.save();context.beginPath();
  for(const [index,[x,y]] of points.entries()){if(index===0)context.moveTo(x,y);else context.lineTo(x,y);}
  context.closePath();context.clip();
  context.drawImage(artwork,(xMin+xMax-width)/2,(yMin+yMax-height)/2+availableHeight*offset/100,width,height);
  context.restore();
 },[concept,artwork,product,scale,offset,view]);
 React.useEffect(()=>()=>artwork?.close(),[artwork]);
 React.useEffect(()=>()=>{fileRun.current++;},[]);

 async function choose(file:File|undefined){
  if(!file)return;
  const run=++fileRun.current;
  setError("");
  try{
   const bitmap=await localArtwork(file);
   if(fileRun.current!==run){bitmap.close();return;}
   setArtwork(bitmap);setSource(file);setDraftNotice("");if(view!=="blank")select(productId,"blank");
  }catch(reason){if(fileRun.current===run)setError(reason instanceof Error?reason.message:"This PNG could not be opened.");}
 }
 async function restore(file:File|undefined){
  if(!file)return;
  const run=++fileRun.current;
  setError("");setDraftNotice("");
  try{
   if(file.size>portableDraftMaxBytes)throw Error("This design file is too large.");
   const saved=parseStudioDraft(await file.text(),businessId);
   const restored=new File([saved.png],"saved-design.png",{type:"image/png"});
   const bitmap=await localArtwork(restored);
   if(fileRun.current!==run){bitmap.close();return;}
   setSource(restored);setArtwork(bitmap);setScale(saved.scale);setOffset(saved.offset);
   setDesignName(saved.name);select(saved.productId,"blank");
   setDraftNotice("Local design restored.");
  }catch(reason){if(fileRun.current===run)setError(reason instanceof Error?reason.message:"Design could not be restored.");}
 }
 function saveDraft(){
  const name=designName.trim();
  if(!source||!name)return;
  const reader=new FileReader(),run=fileRun.current;
  reader.onerror=()=>{if(fileRun.current===run)setError("Design could not be saved.");};
  reader.onload=()=>{
   if(fileRun.current!==run||typeof reader.result!=="string")return;
   const png=reader.result.split(",")[1];
   if(!png)return;
   const json={format:"bma-studio-v1",businessId,productId:product.id,scale,offset,name,png};
   const url=URL.createObjectURL(new Blob([JSON.stringify(json)],{type:"application/json"}));
   const link=document.createElement("a");link.href=url;link.download="blinkmyad-"+product.id+"-design.json";
   link.click();window.setTimeout(()=>URL.revokeObjectURL(url),1000);
   setDraftNotice("Design downloaded to this device. Keep the file private.");
  };
  reader.readAsDataURL(source);
 }
 function download(){
  if(status!=="ready"||!artwork||view!=="blank")return;
  canvas.current?.toBlob(blob=>{
   if(!blob)return;
   const url=URL.createObjectURL(blob);
   const link=document.createElement("a");
   link.href=url;link.download="blinkmyad-"+product.id+"-concept.png";
   link.click();window.setTimeout(()=>URL.revokeObjectURL(url),1000);
  },"image/png");
 }
 return <section className="grid gap-5" aria-label="Private merchandise design studio">
  <div className="rounded-2xl border border-line bg-surface px-5 py-4">
   <p className="flex items-center gap-2 text-xs font-bold uppercase tracking-wide text-signal"><LockKeyhole size={15} aria-hidden/>Private concept workspace</p>
   <p className="mt-1 text-sm text-ink-muted">Try artwork on illustrative products. Your PNG stays on this device. If enabled, you can send a separate price estimate for internal review; no order is placed.</p>
  </div>
  <div className="grid gap-5 lg:grid-cols-[minmax(0,1.3fr)_minmax(17rem,1fr)]">
   <div className="min-w-0 rounded-2xl border border-line bg-surface p-4">
    <div className="flex flex-wrap items-center justify-between gap-2">
     <h2 className="font-heading text-lg font-bold text-ink">Product preview</h2>
     <Button type="button" variant="outline" onClick={()=>select(productId,view==="blank"?"example":"blank")}>
      {view==="blank"?"View example":"Back to my preview"}
     </Button>
    </div>
    <div className="relative mx-auto mt-3 max-w-[32rem] overflow-hidden rounded-xl border border-line bg-white">
     <canvas ref={canvas} height={SIZE} width={SIZE} className="block aspect-square w-full" role="img" aria-label={product.name+" illustrative merchandise concept"}/>
     {status!=="ready"&&<p role="status" className="absolute inset-0 grid place-items-center bg-white p-6 text-center text-sm text-ink-muted">{status==="error"?"Preview unavailable. Refresh after checking your account access.":"Loading the protected product preview…"}</p>}
    </div>
    <p className="mt-3 text-xs text-ink-muted">Illustrative mockup only. Print size, colour, folds, wrap and production specifications require manual review.</p>
   </div>
   <div className="min-w-0 space-y-4 rounded-2xl border border-line bg-surface p-5">
    <h2 className="font-heading text-lg font-bold text-ink">Make it yours</h2>
    <label className={label}>Product concept<select className={input} value={product.id} onChange={e=>select(e.target.value,"blank")}>{studioProducts.map(item=><option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
    <p className="text-sm text-ink-muted">Preview area: {product.print}</p>
    <label className={label}><span className="flex items-center gap-2"><ImagePlus size={16} aria-hidden/>Choose a PNG from this device</span>
     <input className={input} type="file" accept="image/png" onChange={e=>{void choose(e.target.files?.[0]);e.currentTarget.value="";}}/>
    </label>
    {error&&<p role="alert" className="text-sm text-red-700">{error}</p>}
    <label className={label}>Artwork scale ({scale}%)<input type="range" min={25} max={140} value={scale} disabled={!artwork} onChange={e=>setScale(Number(e.target.value))}/></label>
    <label className={label}>Vertical placement<input type="range" min={-40} max={40} value={offset} disabled={!artwork} onChange={e=>setOffset(Number(e.target.value))}/></label>
    <div className="flex flex-wrap gap-2">
     <Button type="button" onClick={download} disabled={!artwork||status!=="ready"||view!=="blank"}><Download size={16} aria-hidden/>Download concept PNG</Button>
     {artwork&&<Button type="button" variant="outline" onClick={()=>{fileRun.current++;setArtwork(null);setSource(null);setError("");setDraftNotice("");}}>Remove artwork</Button>}
    </div>
    <div className="space-y-3 border-t border-line pt-4">
     <h3 className="text-sm font-bold text-ink">Save or restore a design</h3>
     <p className="text-xs text-ink-muted">Design files include your PNG and settings. They stay on this device unless you share them.</p>
     <label className={label}>Design name<input className={input} maxLength={80} value={designName} onChange={e=>setDesignName(e.target.value)}/></label>
     <Button type="button" variant="outline" onClick={saveDraft} disabled={!source||!designName.trim()}>Download design file</Button>
     <label className={label}>Restore a local design file<input className={input} type="file" accept=".json,application/json" onChange={e=>{void restore(e.target.files?.[0]);e.currentTarget.value="";}}/></label>
     {draftNotice&&<p role="status" className="text-sm text-ink-muted">{draftNotice}</p>}
    </div>
   </div>
  </div>
  <StudioQuotePlanner key={product.id} businessId={businessId} productId={product.id} csrfToken={csrfToken} designLabel={designName} onSaved={reloadOrders}/>
  <StudioCheckout key={orderRevision} businessId={businessId} csrfToken={csrfToken}/>
 </section>;
}
