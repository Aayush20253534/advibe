"use client";

import * as React from "react";
import { MapPin, X } from "lucide-react";
import { api } from "@/services/api-client";
import { mapsAreaPinEmbedUrl } from "@/services/maps-embed.mjs";
import "./campaign-delivery-map.css";

type Area={area:string;city:string;center:{lat:number;lng:number};lastPlayedBucket:string};
type Progress={bookedSlots:number;completedSlots:number;slotSeconds:number;confirmedPlays?:number;creditedAirtimeMs?:number};
type DeliveryMap={progress?:Progress;campaignId:string;freshness:"empty"|"recent"|"stale";lookbackDays:number;areas:Area[]};
const date=new Intl.DateTimeFormat("en-IN",{
 dateStyle:"medium",timeStyle:"short",timeZone:"Asia/Kolkata",
});
const areaKey=(area:Area)=>JSON.stringify([area.area,area.city,area.center]);

export function CampaignDeliveryMap({id,title,onClose}:{id:string;title:string;onClose:()=>void}){
 const dialog=React.useRef<HTMLDialogElement>(null);
 const titleId=React.useId();
 const [report,setReport]=React.useState<DeliveryMap|null>(null);
 const [error,setError]=React.useState(false);
 const [revision,retry]=React.useReducer(n=>n+1,0);
 const [selected,select]=React.useState("");
 const [mapsOpen,setMapsOpen]=React.useState(false);

 React.useEffect(()=>{
  const element=dialog.current;
  if(element&&!element.open)element.showModal();
 },[]);
 React.useEffect(()=>{
  const controller=new AbortController();
  let timer:ReturnType<typeof setTimeout>;
  const load=async()=>{
   try{
    const next=await api<DeliveryMap>("/campaigns/"+encodeURIComponent(id)+"/delivery-map",{signal:controller.signal});
    if(next.campaignId!==id||!Array.isArray(next.areas))throw new Error("Delivery data unavailable");
    if(!controller.signal.aborted){setReport(next);setError(false);}
   }catch{
    if(!controller.signal.aborted){setError(true);setReport(null);}
   }finally{
    if(!controller.signal.aborted)timer=setTimeout(load,60_000);
   }
  };
  void load();
  return ()=>{controller.abort();clearTimeout(timer);};
 },[id,revision]);

 const area=report?.areas.find(a=>areaKey(a)===selected)??report?.areas[0];
 const mapUrl=area&&mapsAreaPinEmbedUrl(process.env.NEXT_PUBLIC_GOOGLE_MAPS_EMBED_KEY,area.center.lat,
  area.center.lng,process.env.NEXT_PUBLIC_GOOGLE_MAPS_ENABLED);
 return <dialog ref={dialog} className="bma-delivery-map" aria-labelledby={titleId} onClose={onClose}>
  <div className="bma-delivery-content">
   <header>
    <div><span className="bma-delivery-eyebrow"><MapPin size={15} aria-hidden="true"/> Campaign delivery</span>
     <h2 id={titleId}>{title}</h2></div>
    <button type="button" aria-label="Close delivery map" className="bma-delivery-close"
     onClick={()=>dialog.current?.close()}><X size={19} aria-hidden="true"/></button>
   </header>
   {report?.progress&&<div className="bma-delivery-latest" role="status">
    <strong>{report.progress.completedSlots.toLocaleString("en-IN")} of {report.progress.bookedSlots.toLocaleString("en-IN")} slots completed</strong>
    <span>{report.progress.slotSeconds} seconds booked per slot · counted after playback is confirmed</span>
    {report.progress.confirmedPlays!==undefined&&report.progress.creditedAirtimeMs!==undefined&&<span>
     {report.progress.confirmedPlays.toLocaleString("en-IN")} confirmed plays · {(report.progress.creditedAirtimeMs/1000).toLocaleString("en-IN",{maximumFractionDigits:1})} of {(report.progress.bookedSlots*report.progress.slotSeconds).toLocaleString("en-IN")} seconds credited
    </span>}
   </div>}
   {error?<div className="bma-delivery-empty" role="status">Delivery area data is unavailable.
    <button type="button" onClick={retry}>Retry</button></div>:
   !report?<p className="bma-delivery-empty" role="status">Loading verified delivery areas…</p>:
   !area?<p className="bma-delivery-empty" role="status">No verified playback in published areas in the last {report.lookbackDays} days. Approval alone doesn’t mean the ad has played.</p>:<>
    <div className="bma-delivery-latest" data-recent={report.freshness==="recent"} role="status">
     <strong>{report.freshness==="recent"?"Recent playback":"Last verified playback · not live"}</strong>
     <span>{report.areas[0].area}, {report.areas[0].city} · {date.format(new Date(report.areas[0].lastPlayedBucket))} IST (approx.)</span>
    </div>
    <p className="bma-delivery-note">Areas are ordered by their latest verified playback over the last {report.lookbackDays} days. The pin marks the verified delivery area’s center, not the screen’s current position or route.</p>
    <label className="bma-delivery-picker">Delivery area
     <select value={areaKey(area)} onChange={event=>select(event.target.value)}>
      {report.areas.map(item=><option value={areaKey(item)} key={areaKey(item)}>
       {item.area}, {item.city} · {date.format(new Date(item.lastPlayedBucket))} IST
      </option>)}
     </select>
    </label>
    {mapUrl?(mapsOpen?<iframe title={`Google Maps: ${area.area}, ${area.city} (verified area pin)`}
      src={mapUrl} loading="lazy" referrerPolicy="strict-origin-when-cross-origin"/>:
     <div className="bma-delivery-empty">
      <span>Loading the map connects to Google Maps.</span>
      <button type="button" onClick={()=>setMapsOpen(true)}>Load Google Maps</button>
     </div>):<p className="bma-delivery-empty">The Google Maps view is not configured. Verified areas are listed above.</p>}
   </>}
  </div>
 </dialog>;
}
