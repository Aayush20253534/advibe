"use client";

import * as React from "react";
import { Activity, RefreshCw } from "lucide-react";
import { api } from "@/services/api-client";
import { message } from "./common";

type Duration=10|15|30;
type Capacity={
 areaId:string;date:string;durationSeconds:Duration;screenCount:number;screenBasis:"paired"|"planned";
 totalSeconds:number;heldSeconds:number;exclusiveSeconds:number;remainingSeconds:number;totalSlots:number;remainingSlots:number;updatedAt:string;
};
type Snapshot={key:string;data:Capacity|null;error:string};
const count=(n:number)=>n.toLocaleString("en-IN");
const dateLabel=new Intl.DateTimeFormat("en-IN",{weekday:"short",day:"numeric",month:"short",year:"numeric",timeZone:"Asia/Kolkata"});
const timeLabel=new Intl.DateTimeFormat("en-IN",{hour:"numeric",minute:"2-digit",second:"2-digit",timeZone:"Asia/Kolkata"});
const formatDate=(date:string)=>dateLabel.format(new Date(date+"T00:00:00+05:30"));

export function LiveSlotAvailability({areaId,areaName,duration,dates,requestedSlots=null}:{
 areaId:string|null;areaName:string|null;duration:Duration|null;dates:string[];requestedSlots?:number|null;
}){
 const [chosenDate,setChosenDate]=React.useState("");
 const [snapshot,setSnapshot]=React.useState<Snapshot|null>(null);
 const [pendingKey,setPendingKey]=React.useState("");
 const id=React.useId();
 const refresh=React.useRef<(()=>void)|null>(null);
 const date=dates.includes(chosenDate)?chosenDate:dates[0]??"";
 const key=areaId&&date&&duration?[areaId,date,duration].join("|"):"";
 const view=snapshot?.key===key?snapshot:null;
 const pending=pendingKey===key;
 React.useEffect(()=>{
  if(!key||!areaId||!duration)return;
  const qs=new URLSearchParams({areaId,date,durationSeconds:String(duration)});
  let active=true;
  let request:AbortController|null=null;
  function pause(){
   request?.abort();
   request=null;
   setPendingKey(current=>current===key?"":current);
  }
  function update(){
   if(!active||request||document.hidden)return;
   const controller=new AbortController();
   request=controller;
   setPendingKey(key);
   void api<Capacity>("/campaign-slots/availability?"+qs,{signal:controller.signal}).then(data=>{
    if(!active||controller.signal.aborted)return;
    if(!data||data.areaId!==areaId||data.date!==date||data.durationSeconds!==duration)
     throw Error("The server returned an unexpected day or area.");
    setSnapshot({key,data,error:""});
   }).catch(e=>{
    if(!active||controller.signal.aborted)return;
    setSnapshot(previous=>({key,data:previous?.key===key?previous.data:null,error:message(e)}));
   }).finally(()=>{
    if(active&&request===controller){request=null;setPendingKey(current=>current===key?"":current);}
   });
  }
  function visibilityChanged(){if(document.hidden)pause();else update();}
  refresh.current=update;
  update();
  const timer=window.setInterval(update,15_000);
  document.addEventListener("visibilitychange",visibilityChanged);
  window.addEventListener("focus",update);
  return ()=>{
   active=false;request?.abort();
   refresh.current=null;
   window.clearInterval(timer);
   document.removeEventListener("visibilitychange",visibilityChanged);
   window.removeEventListener("focus",update);
  };
 },[areaId,date,duration,key]);
 const data=view?.data;
 const lastUpdate=data&&new Date(data.updatedAt);
 const freshTime=lastUpdate&&Number.isFinite(lastUpdate.getTime())?timeLabel.format(lastUpdate):null;
 return <section className="bma-slot-live" aria-labelledby={id}>
  <div className="bma-slot-live-head">
   <div className="bma-slot-live-title"><Activity size={18} aria-hidden="true"/><div><h3 id={id}>Live slot capacity</h3><p>{areaName&&duration?areaName+" · "+duration+"-second slots":"Choose an area and ad duration"}</p></div></div>
   {key&&<button type="button" className="bma-ref-btn-light" onClick={()=>refresh.current?.()} disabled={pending}><RefreshCw size={14} aria-hidden="true"/> Refresh capacity</button>}
  </div>
  {!key?<p className="bma-slot-live-note">{!areaId||!duration?"Select an area, ad duration and active campaign date to check capacity.":"Choose campaign dates and active weekdays to check capacity."}</p>:<>
   <label className="bma-slot-live-date">Availability date<select value={date} onChange={e=>setChosenDate(e.target.value)}>{dates.map(day=><option key={day} value={day}>{formatDate(day)}</option>)}</select></label>
   {data?<>
    <dl className="bma-slot-live-metrics"><div><dt>Remaining slots</dt><dd>{count(data.remainingSlots)}</dd></div><div><dt>Total slots</dt><dd>{count(data.totalSlots)}</dd></div></dl>
    {requestedSlots!==null&&<p className="bma-slot-live-note"><strong>{count(Math.min(requestedSlots,data.remainingSlots))} of {count(data.remainingSlots)} remaining slots</strong> fit your plan on this day{requestedSlots>data.remainingSlots?" ("+count(requestedSlots)+" requested)":""}.</p>}
    <p className="bma-slot-live-note">Remaining slots already account for current holds and existing reservations. BlinkMyAd assigns screens within the selected area.</p>
    {data.screenBasis==="planned"&&<p className="bma-slot-live-note">These figures use planned capacity, not paired screen inventory.</p>}
    <p className="bma-slot-live-note">{view.error?(freshTime?"Last successful check "+freshTime+" IST. Could not refresh; figures may be out of date.":"Could not refresh; figures may be out of date."):(freshTime?"Checked "+freshTime+" IST · refreshes while this tab is open.":"Refreshes while this tab is open.")} This is not a booking guarantee.</p>
   </>:<p className="bma-slot-live-note" role="status">{view?.error&&!pending?"Capacity could not be checked. Use Refresh capacity to try again.":"Checking capacity for the selected date…"}</p>}
  </>}
 </section>;
}
