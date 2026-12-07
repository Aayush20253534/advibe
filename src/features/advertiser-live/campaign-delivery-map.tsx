"use client";

import * as React from "react";
import { MapPin, X } from "lucide-react";
import { api } from "@/services/api-client";
import { mapsAreaPinEmbedUrl } from "@/services/maps-embed.mjs";
import "./campaign-delivery-map.css";

type Area={area:string;city:string;center:{lat:number;lng:number};lastPlayedBucket:string};
type Progress={bookedSlots:number;completedSlots:number;slotSeconds:number;confirmedPlays?:number;creditedAirtimeMs?:number};
type TrailPoint={lat:number;lng:number;time:string};
type Trail={lookbackHours:number;lastSampleAt:string|null;segments:TrailPoint[][]};
type DeliveryMap={trail?:Trail;progress?:Progress;campaignId:string;freshness:"empty"|"recent"|"stale";lookbackDays:number;areas:Area[]};
const date=new Intl.DateTimeFormat("en-IN",{
 dateStyle:"medium",timeStyle:"short",timeZone:"Asia/Kolkata",
});
const areaKey=(area:Area)=>JSON.stringify([area.area,area.city,area.center]);

function ScreenTrail({trail}:{trail?:Trail}){
 const segments=trail?.segments.map(segment=>segment.filter(p=>Number.isFinite(p.lat)&&Number.isFinite(p.lng)&&
  Math.abs(p.lat)<=90&&Math.abs(p.lng)<=180)).filter(segment=>segment.length)??[];
 const points=segments.flat();
 if(!points.length)return <p className="bma-delivery-note">No screen trail recorded yet. It appears only when the paired screen shares its approximate location during playback.</p>;
 const lat0=points[0].lat,lng0=points[0].lng,cos=Math.cos(lat0*Math.PI/180);
 const meters=({lat,lng}:TrailPoint)=>[(lng-lng0)*cos*111_320,(lat-lat0)*111_320] as const;
 const xs=points.map(p=>meters(p)[0]),ys=points.map(p=>meters(p)[1]);
 const left=Math.min(...xs),right=Math.max(...xs),bottom=Math.min(...ys),top=Math.max(...ys);
 const scale=Math.min(550/Math.max(200,right-left),190/Math.max(200,top-bottom));
 const project=(p:TrailPoint)=>{
  const [x,y]=meters(p);
  return [290+(x-(left+right)/2)*scale,110-(y-(bottom+top)/2)*scale] as const;
 };
 const [x,y]=project(points.reduce((a,b)=>a.time>b.time?a:b));
 const stamp=trail?.lastSampleAt?new Date(trail.lastSampleAt):null;
 const latest=stamp&&Number.isFinite(+stamp)?date.format(stamp)+" IST":null;
 return <section className="bma-delivery-trail" aria-label="Approximate screen playback trail">
  <h3>Screen playback trail</h3>
  <p className="bma-delivery-note">Approximate movement during shared playback only. Gaps are not connected, and a stationary screen may show just one point. This is separate from the Google area map.</p>
  <svg role="img" aria-label="Playback movement diagram with latest point highlighted" viewBox="0 0 580 220">
   <path d="M20 110H560M290 20V200" stroke="#cfe1f7" strokeDasharray="4 6"/>
   {segments.map((segment,index)=><g key={segment[0].time+index}>
    {segment.length>1&&<polyline points={segment.map(p=>project(p).join(",")).join(" ")} fill="none" stroke="#2164cf" strokeWidth="3" strokeLinejoin="round"/>}
    {segment.map((p,i)=>{const [px,py]=project(p);return <circle key={p.time+i} cx={px} cy={py} r="3" fill="#2164cf"/>;})}
   </g>)}
   <circle cx={x} cy={y} r="8" fill="#fff" stroke="#1a61cd" strokeWidth="3"/>
   <circle cx={x} cy={y} r="3" fill="#1a61cd"/>
  </svg>
  {latest&&<p className="bma-delivery-note">Last sample: {latest} · up to {trail?.lookbackHours} hours shown</p>}
 </section>;
}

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
   let interval=60_000;
   try{
    const next=await api<DeliveryMap>("/campaigns/"+encodeURIComponent(id)+"/delivery-map",{signal:controller.signal});
    if(next.campaignId!==id||!Array.isArray(next.areas))throw new Error("Delivery data unavailable");
    if(next.progress)interval=12_000;
    if(!controller.signal.aborted){setReport(next);setError(false);}
   }catch{
    if(!controller.signal.aborted){setError(true);setReport(null);}
   }finally{
    if(!controller.signal.aborted)timer=setTimeout(load,interval);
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
     {report.progress.confirmedPlays.toLocaleString("en-IN")} confirmed plays · {(report.progress.creditedAirtimeMs/1000).toLocaleString("en-IN",{maximumFractionDigits:1})} of {(report.progress.bookedSlots*report.progress.slotSeconds).toLocaleString("en-IN")} seconds credited · {(report.progress.creditedAirtimeMs/(report.progress.slotSeconds*1000)).toLocaleString("en-IN",{maximumFractionDigits:2})} slots used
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
    {report.progress&&<ScreenTrail trail={report.trail}/>}
   </>}
  </div>
 </dialog>;
}
