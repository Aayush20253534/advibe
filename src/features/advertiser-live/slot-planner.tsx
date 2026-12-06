"use client";
import * as React from "react";
import { Calculator, Clock3, Layers3 } from "lucide-react";
import { api } from "@/services/api-client";
import { field,label,primary,Notice,Panel,money,message,type Campaign } from "./common";
type Screen={id:string;placement:string;location:string;city:string};
type Preview={bookable:false;screenDays:number;selectedDays:number;screenCount:number;legacyBlockedDays:number;capacity:{usableSeconds:number;requestedSecondsPerScreenDay:number;maxPlaysPerScreenDay:number;maxIdenticalCampaigns:number;fits:boolean};totals:{subtotalPaise:number;taxPaise:number;totalPaise:number}};
export function SlotPlanner({businessId,campaigns,screens,csrfToken}:{businessId:string;campaigns:Campaign[];screens:Screen[];csrfToken:string}){
 const [campaignId,setCampaignId]=React.useState("");
 const [selected,setSelected]=React.useState<string[]>([]);
 const [duration,setDuration]=React.useState("15");
 const [plays,setPlays]=React.useState("100");
 const [minutes,setMinutes]=React.useState("600");
 const [reserve,setReserve]=React.useState("0");
 const [rate,setRate]=React.useState("");
 const [tax,setTax]=React.useState("");
 const [response,setResponse]=React.useState<{key:string;data:Preview}|null>(null);
 const [error,setError]=React.useState("");
 const [busy,setBusy]=React.useState(false);
 const requestId=React.useRef(0);
 const chosen=campaigns.find(c=>c.id===campaignId);
 const key=JSON.stringify([businessId,campaignId,chosen?.startDate,chosen?.endDate,chosen?.weekdays,selected,duration,plays,minutes,reserve,rate,tax]);
 const data=response?.key===key?response.data:null;
 async function calculate(e:React.FormEvent){
  e.preventDefault();if(!chosen||!selected.length||busy||!rate.trim()||!tax.trim())return;
  const seq=++requestId.current;setBusy(true);setError("");setResponse(null);
  try{
   const paise=Math.round(Number(rate)*100),taxBps=Math.round(Number(tax)*100);
   const result=await api<Preview>("/pricing/slot-preview",{method:"POST",csrfToken,body:{businessId,screenIds:selected,startDate:chosen.startDate,endDate:chosen.endDate,weekdays:chosen.weekdays,durationSeconds:Number(duration),playsPerDay:Number(plays),operatingMinutes:Number(minutes),reservedMinutes:Number(reserve),ratePaisePerPlay:paise,taxBps}});
   if(seq===requestId.current)setResponse({key,data:result});
  }catch(e){if(seq===requestId.current)setError(message(e));}finally{if(seq===requestId.current)setBusy(false);}
 }
 return <Panel title="Shared-slot planning calculator" description="Preview a theoretical rotation before requesting a whole-screen-day quotation.">
  <div className="bma-slot-intro"><Calculator size={26}/><div><strong>Build a campaign scenario</strong><p>All operating hours, plays, rate and tax below are assumptions, not approved commercial terms. This calculator never reserves screens or creates a payable quote.</p></div></div>
  <form onSubmit={e=>void calculate(e)} className="space-y-4">
   <label className={label}>Saved campaign<select required className={field} value={campaignId} onChange={e=>setCampaignId(e.target.value)}><option value="">Select a campaign</option>{campaigns.map(c=><option key={c.id} value={c.id}>{c.title}</option>)}</select></label>
   <fieldset><legend className={label}>Screens for scenario</legend><div className="bma-slot-screens">{screens.map(s=><label key={s.id}><input type="checkbox" checked={selected.includes(s.id)} onChange={e=>setSelected(v=>e.target.checked?[...v,s.id]:v.filter(id=>id!==s.id))}/><span>{s.placement.replaceAll("_"," ")} · {s.location}</span></label>)}{!screens.length&&<p>No listed screens.</p>}</div></fieldset>
   <div className="bma-slot-inputs">
    <label className={label}>Ad duration<select className={field} value={duration} onChange={e=>setDuration(e.target.value)}>{[10,15,30].map(s=><option key={s} value={s}>{s} seconds</option>)}</select></label>
    <label className={label}>Plays / screen / day<input className={field} type="number" min="1" max="8640" required value={plays} onChange={e=>setPlays(e.target.value)}/></label>
    <label className={label}>Operating minutes / day<input className={field} type="number" min="1" max="1440" required value={minutes} onChange={e=>setMinutes(e.target.value)}/></label>
    <label className={label}>Excluded minutes / day<input className={field} type="number" min="0" max={minutes} required value={reserve} onChange={e=>setReserve(e.target.value)}/></label>
    <label className={label}>Assumed rate per play (₹)<input className={field} type="number" min="0" max="10000" step=".01" required placeholder="Enter your assumption" value={rate} onChange={e=>setRate(e.target.value)}/></label>
    <label className={label}>Assumed tax (%)<input className={field} type="number" min="0" max="100" step=".01" required placeholder="Enter your assumption" value={tax} onChange={e=>setTax(e.target.value)}/></label>
   </div>
   <button className={primary} disabled={busy||!chosen||!selected.length||!rate.trim()||!tax.trim()}>{busy?"Calculating…":"Calculate planning scenario"}</button>
  </form>
  {error&&<Notice kind="error">{error}</Notice>}
  {data&&<div className="space-y-3" aria-live="polite"><div className="bma-slot-metrics"><div><Clock3 size={20}/><span>Theoretical plays / screen / day</span><strong>{data.capacity.maxPlaysPerScreenDay.toLocaleString("en-IN")}</strong></div><div><Layers3 size={20}/><span>Identical campaign rotations</span><strong>{data.capacity.maxIdenticalCampaigns.toLocaleString("en-IN")}</strong></div><div><Calculator size={20}/><span>Scenario total including assumed tax</span><strong>{money(data.totals.totalPaise)}</strong></div></div>
   <Notice kind={data.capacity.fits&&data.legacyBlockedDays===0?"info":"warning"}>{data.capacity.fits?"Requested plays fit the assumed operating window.":"Requested plays exceed the assumed daily capacity."} {data.legacyBlockedDays} of {data.screenDays} selected screen-days have existing active exclusive allocations. No availability or delivery is promised.</Notice>
   <div className="bma-slot-breakdown"><span>Assumed subtotal <b>{money(data.totals.subtotalPaise)}</b></span><span>Assumed tax <b>{money(data.totals.taxPaise)}</b></span><span>Total <b>{money(data.totals.totalPaise)}</b></span></div>
   <p className="text-xs text-ink-muted">Not a quote. Shared bookings are not enabled. Existing screen-day bookings retain priority and their original financial terms.</p></div>}
 </Panel>;
}
