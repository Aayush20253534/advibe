"use client";
import * as React from "react";
import { ArrowRight, Calculator, CalendarDays, Check, Clock3, Layers3, MapPin, ShieldCheck } from "lucide-react";
import { api } from "@/services/api-client";
import { field,label,primary,Notice,Panel,money,message,type Campaign } from "./common";
type Screen={id:string;placement:string;location:string;city:string};
type Preview={bookable:false;screenDays:number;selectedDays:number;screenCount:number;legacyBlockedDays:number;capacity:{usableSeconds:number;requestedSecondsPerScreenDay:number;maxPlaysPerScreenDay:number;maxIdenticalCampaigns:number;fits:boolean};totals:{subtotalPaise:number;taxPaise:number;totalPaise:number}};
const whole=(n:number)=>n.toLocaleString("en-IN");
function SectionTitle({number,title,detail}:{number:string;title:string;detail:string}){return <div className="bma-slot-section-title"><span>{number}</span><div><h3>{title}</h3><p>{detail}</p></div></div>;}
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
 const [failure,setFailure]=React.useState<{key:string;message:string}|null>(null);
 const [busy,setBusy]=React.useState(false);
 const requestId=React.useRef(0);
 const chosen=campaigns.find(c=>c.id===campaignId);
 const visibleSelected=selected.filter(id=>screens.some(s=>s.id===id));
 const key=JSON.stringify([businessId,campaignId,chosen?.startDate,chosen?.endDate,chosen?.weekdays,visibleSelected,duration,plays,minutes,reserve,rate,tax]);
 const data=response?.key===key?response.data:null;
 const error=failure?.key===key?failure.message:"";
 const valid=!!chosen&&visibleSelected.length>0&&rate.trim()!==""&&tax.trim()!=="";
 const usable=Math.max(0,(Number(minutes)-Number(reserve))*60);
 const theoretical=Math.floor(usable/Number(duration));
 const requested=Number(plays)*Number(duration);
 const share=usable>0?Math.min(100,Math.max(0,requested/usable*100)):0;
 async function calculate(e:React.FormEvent){
  e.preventDefault();if(!chosen||!valid||busy)return;
  const seq=++requestId.current;setBusy(true);setFailure(null);setResponse(null);
  try{
   const paise=Math.round(Number(rate)*100),taxBps=Math.round(Number(tax)*100);
   const result=await api<Preview>("/pricing/slot-preview",{method:"POST",csrfToken,body:{businessId,screenIds:visibleSelected,startDate:chosen.startDate,endDate:chosen.endDate,weekdays:chosen.weekdays,durationSeconds:Number(duration),playsPerDay:Number(plays),operatingMinutes:Number(minutes),reservedMinutes:Number(reserve),ratePaisePerPlay:paise,taxBps}});
   if(seq===requestId.current)setResponse({key,data:result});
  }catch(e){if(seq===requestId.current)setFailure({key,message:message(e)});}finally{if(seq===requestId.current)setBusy(false);}
 }
 return <Panel title="Shared-slot planning" description="Design a rotation scenario, compare capacity and understand the estimated cost.">
  <div className="bma-slot-intro"><div className="bma-slot-intro-copy"><span className="bma-slot-eyebrow">BLINKMYAD / CAMPAIGN PLANNING</span><h3>Make every second count.</h3><p>Compare ad lengths and daily play targets across your selected screens before requesting a quotation.</p></div><div className="bma-slot-intro-art" aria-hidden="true"><Layers3 size={46} strokeWidth={1.2}/><span>10s · 15s · 30s</span></div><div className="bma-slot-mode"><ShieldCheck size={15}/> Planning only</div></div>
  <div className="bma-slot-workspace">
  <form onSubmit={e=>void calculate(e)} className="bma-slot-form">
   <section className="bma-slot-section"><SectionTitle number="01" title="Campaign & inventory" detail="Choose the campaign and the screens to include."/>
   <label className={label}>Saved campaign<select required className={field} value={campaignId} onChange={e=>setCampaignId(e.target.value)}><option value="">Select a campaign</option>{campaigns.map(c=><option key={c.id} value={c.id}>{c.title}</option>)}</select></label>
   {chosen&&<div className="bma-slot-calendar"><CalendarDays size={16}/><span>{chosen.startDate} — {chosen.endDate}</span></div>}
   <fieldset><legend className={label}>Screens for scenario <span className="bma-slot-count">{visibleSelected.length} selected</span></legend><div className="bma-slot-screens">{screens.map(s=><label key={s.id} className={visibleSelected.includes(s.id)?"is-selected":""}><input type="checkbox" checked={visibleSelected.includes(s.id)} onChange={e=>setSelected(v=>e.target.checked?[...new Set([...v,s.id])]:v.filter(id=>id!==s.id))}/><MapPin size={16} aria-hidden="true"/><span><strong>{s.placement.replaceAll("_"," ")}</strong><small>{s.location} · {s.city}</small></span></label>)}{!screens.length&&<p>No listed screens available for planning.</p>}</div></fieldset></section>
   <section className="bma-slot-section"><SectionTitle number="02" title="Configure rotation" detail="Set the theoretical play frequency and operating window."/>
   <fieldset><legend className={label}>Ad duration</legend><div className="bma-slot-duration">{["10","15","30"].map(s=><label key={s} className={duration===s?"is-selected":""}><input type="radio" name="slot-duration" value={s} checked={duration===s} onChange={()=>setDuration(s)}/><Clock3 size={19}/><strong>{s}<small> sec</small></strong><span>{s==="10"?"Short creative":s==="15"?"Standard creative":"Extended creative"}</span>{duration===s&&<Check size={16} className="bma-slot-check"/>}</label>)}</div></fieldset>
   <div className="bma-slot-inputs">
    <label className={label}>Plays / screen / day<input className={field} type="number" min="1" max="8640" required value={plays} onChange={e=>setPlays(e.target.value)}/></label>
    <label className={label}>Operating minutes / day<input className={field} type="number" min="1" max="1440" required value={minutes} onChange={e=>setMinutes(e.target.value)}/></label>
    <label className={label}>Excluded minutes / day<input className={field} type="number" min="0" max={minutes} required value={reserve} onChange={e=>setReserve(e.target.value)}/></label>
   </div></section>
   <section className="bma-slot-section"><SectionTitle number="03" title="Budget assumptions" detail="Enter hypothetical rates; no approved commercial terms are implied."/><div className="bma-slot-inputs bma-slot-money-inputs">
    <label className={label}>Assumed rate per play (₹)<input className={field} type="number" min="0" max="10000" step=".01" required placeholder="Enter rate" value={rate} onChange={e=>setRate(e.target.value)}/></label>
    <label className={label}>Assumed tax (%)<input className={field} type="number" min="0" max="100" step=".01" required placeholder="Enter tax" value={tax} onChange={e=>setTax(e.target.value)}/></label>
   </div></section>
   <button className={primary+" bma-slot-calculate"} disabled={busy||!valid}>{busy?"Calculating…":"Calculate planning scenario"}<ArrowRight size={17} aria-hidden="true"/></button>
   {error&&<Notice kind="error">{error}</Notice>}
  </form>
  <aside className="bma-slot-summary" aria-label="Scenario summary"><div className="bma-slot-summary-head"><Calculator size={23}/><div><span>SCENARIO SUMMARY</span><h3>Your estimated rotation</h3></div></div>
   <div className="bma-slot-capacity"><span>Theoretical plays per screen / day</span><strong>{whole(theoretical)}</strong><small>Based on your assumptions, before existing reservations.</small></div>
   <div className="bma-slot-utilization"><div><span>Daily capacity requested</span><b>{usable>0?Math.round(requested/usable*100)+"%":"—"}</b></div><div role="meter" aria-label="Theoretical capacity utilization" aria-valuemin={0} aria-valuemax={100} aria-valuenow={share} className="bma-slot-meter"><i style={{width:share+"%"}}/></div><small>{whole(requested)} of {whole(usable)} seconds</small></div>
   <div className="bma-slot-mini"><div><span>Selected screens</span><strong>{visibleSelected.length}</strong></div><div><span>Ad length</span><strong>{duration}s</strong></div></div>
   {data?<div className="bma-slot-result" aria-live="polite"><span className="bma-slot-result-tag"><Check size={14}/> Calculated scenario</span><div className="bma-slot-breakdown"><span>Screen-days <b>{whole(data.screenDays)}</b></span><span>Identical campaign rotations <b>{whole(data.capacity.maxIdenticalCampaigns)}</b></span><span>Assumed subtotal <b>{money(data.totals.subtotalPaise)}</b></span><span>Assumed tax <b>{money(data.totals.taxPaise)}</b></span></div><div className="bma-slot-total"><span>Scenario total incl. assumed tax</span><strong>{money(data.totals.totalPaise)}</strong></div><Notice kind={data.capacity.fits&&data.legacyBlockedDays===0?"info":"warning"}>{data.capacity.fits?"Requested plays fit the assumed window.":"Requested plays exceed assumed capacity."} {data.legacyBlockedDays} of {data.screenDays} screen-days have existing exclusive allocations. No availability is promised.</Notice></div>:<div className="bma-slot-summary-empty"><strong>{busy?"Calculating scenario…":"No server estimate yet"}</strong><p>Complete all fields and calculate to view the cost and existing allocation conflicts.</p></div>}
   <p className="bma-slot-disclaimer"><ShieldCheck size={16}/> Not a quote or reservation. Shared bookings are not enabled in production.</p>
  </aside></div>
 </Panel>;
}
