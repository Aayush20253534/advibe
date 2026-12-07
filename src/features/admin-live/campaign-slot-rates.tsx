"use client";

import * as React from "react";
import Link from "next/link";
import {Clock3,MonitorCheck} from "lucide-react";
import {ADMIN_ROOT} from "@/lib/admin-paths.mjs";
import {usePilotCity} from "@/services/pilot-city";
import {PricingSecurityNotice,type PricingSecurity} from "./pricing-security";
import {ActionResult,Alert,api,Card,Confirm,date,explain,FetchState,label,line,primary,rupees,secondary,useAction,useRows} from "./common";

import {conflictingSlotRate,maxSlotRatePaise,parseSlotRatePaise,slotDurations,type SlotDuration} from "./campaign-slot-rate-values";

const endpoint="/admin/campaign-slots/rates";

type Rate={areaId:string;durationSeconds:SlotDuration;pricePaise:number|string;updatedAt:string};
type City={id:string;name:string;state:string};
type Area={id:string;cityId:string;name:string;state:string};


export function CampaignSlotRates({security}:{security:PricingSecurity}){
 const {canWrite}=security;
 const cities=useRows<City>("/admin/cities"),areas=useRows<Area>("/admin/zones");
 const action=useAction(),pilot=usePilotCity();
 const [version,setVersion]=React.useState(0);
 const [result,setResult]=React.useState<{version:number;rows:Rate[];error:string}|null>(null);
 const [cityChoice,setCityId]=React.useState(""),[areaChoice,setAreaId]=React.useState("");
 const [edition,setEdition]=React.useState<{duration:SlotDuration;amount:string}|null>(null);
 const [review,setReview]=React.useState<{areaId:string;areaName:string;durationSeconds:SlotDuration;pricePaise:number}|null>(null);
 const pending=React.useRef(false);
 React.useEffect(()=>{
  const controller=new AbortController();
  void api<{rates:Rate[]}>(endpoint,{signal:controller.signal}).then(data=>{
   if(!controller.signal.aborted)setResult({version,rows:data.rates,error:""});
  }).catch(e=>{
   if(!controller.signal.aborted)setResult({version,rows:[],error:explain(e)});
  });
  return ()=>controller.abort();
 },[version]);

 const cityOptions=cities.rows.filter(city=>city.state==="published");
 const cityId=cityOptions.find(city=>city.id===cityChoice)?.id??cityOptions.find(city=>city.id===pilot.city?.id)?.id??cityOptions[0]?.id??"";
 const areaOptions=areas.rows.filter(area=>area.cityId===cityId&&area.state==="published").sort((a,b)=>a.name.localeCompare(b.name));
 const area=areaOptions.find(area=>area.id===areaChoice)??areaOptions[0];
 const areaId=area?.id??"";
 const rateLoading=result?.version!==version;
 const ready=Boolean(area&&!rateLoading&&!result?.error);
 const amount=edition?parseSlotRatePaise(edition.amount):null;
 const areaRates=result?.rows.filter(row=>row.areaId===areaId)??[];
 const conflictingRate=amount!==null&&edition?conflictingSlotRate(areaRates,edition.duration,amount):undefined;
 const valid=amount!==null&&!conflictingRate;
 const fieldHint=conflictingRate&&edition
  ?`This rate must be ${conflictingRate.durationSeconds<edition.duration?"at most":"at least"} ${rupees(conflictingRate.pricePaise)} because of the configured ${conflictingRate.durationSeconds}-second rate.`
  :amount!==null?rupees(amount)+" per slot":"Enter 100 to 10,00,00,000 paise in multiples of 100 (whole rupees).";
 const chooseArea=()=>{setEdition(null);action.clear();};
 function refresh(){cities.refresh();areas.refresh();setVersion(n=>n+1);}
 async function save(){
  if(!review||pending.current||!canWrite)return;
  pending.current=true;
  try{
   const {areaId,durationSeconds,pricePaise}=review;
   const ok=await action.mutate(endpoint,"PUT",{areaId,durationSeconds,pricePaise},"Campaign slot rate saved.");
   setReview(null);
   if(ok){setEdition(null);setVersion(n=>n+1);}
  }finally{pending.current=false;}
 }
 return <Card title="Campaign slot rates" tools={<button type="button" className={secondary} onClick={refresh} disabled={rateLoading||action.busy}>Refresh slot rates</button>}>
  <div className="grid gap-3">
   <p className="max-w-3xl text-sm text-ink-muted">The price per 10-, 15-, or 30-second slot is set by published area. A longer slot cannot cost more per play than a shorter slot.</p>
   <div className="flex items-start gap-2 text-xs">
    <MonitorCheck className="size-4 shrink-0 text-signal" aria-hidden="true"/>
    <p className="text-sm text-ink-muted">Rates do not add inventory. Manage screen assignments in <Link className="font-semibold text-ink underline underline-offset-2" href={ADMIN_ROOT+"/screens"}>Screens and devices</Link>.</p>
   </div>
   <PricingSecurityNotice security={security}/>
   <FetchState state={{...cities,rows:cityOptions}} empty="Publish a city before configuring area rates."/>
   {cities.error?null:<div className="grid gap-4 sm:grid-cols-2">
    <label className={label}>Published city
     <select className={line} value={cityId} disabled={cities.loading||action.busy} onChange={event=>{
      setCityId(event.currentTarget.value);setAreaId("");chooseArea();
     }}>
      <option value="">Choose a city</option>
      {cityOptions.map(city=><option key={city.id} value={city.id}>{city.name}</option>)}
     </select>
    </label>
    <label className={label}>Published area
     <select className={line} value={areaId} disabled={!cityId||!areaOptions.length||areas.loading||action.busy} onChange={event=>{
      setAreaId(event.currentTarget.value);chooseArea();
     }}>
      <option value="">Choose an area</option>
      {areaOptions.map(area=><option key={area.id} value={area.id}>{area.name}</option>)}
     </select>
    </label>
   </div>}
   {areas.error&&<Alert type="error">{areas.error}</Alert>}
   {cityId&&!areas.loading&&!areas.error&&!areaOptions.length&&<p className="text-sm text-ink-muted">No published areas in this city.</p>}
   {rateLoading&&<p role="status" className="text-sm text-ink-muted">Loading campaign slot rates…</p>}
   {!rateLoading&&result?.error&&<Alert type="error">{result.error}</Alert>}
   {ready&&area&&<div className="grid gap-4">
    <h3 className="font-semibold text-ink">Current rates for {area.name}</h3>
    <ul className="grid gap-3 sm:grid-cols-3" aria-label={"Rates for "+area.name}>
     {slotDurations.map(duration=>{
      const rate=areaRates.find(row=>row.durationSeconds===duration);
      return <li key={duration} className="grid content-start gap-3 rounded-xl border border-line bg-paper p-4">
       <p className="flex items-center gap-2 text-sm font-semibold text-ink"><Clock3 className="size-4 text-ink-muted" aria-hidden="true"/>{duration} seconds</p>
       <p className="text-lg font-semibold tabular-nums text-ink">{rate?rupees(rate.pricePaise):"Not configured"}</p>
       {rate&&<p className="text-xs text-ink-muted">{new Intl.NumberFormat("en-IN").format(Number(rate.pricePaise))} paise per slot · Updated {date(rate.updatedAt)}</p>}
       {canWrite&&<button type="button" className={secondary+" justify-self-start"} disabled={action.busy} aria-pressed={edition?.duration===duration} aria-label={(rate?"Edit ":"Set ")+duration+"-second slot rate"} onClick={()=>{
        action.clear();setEdition({duration,amount:rate?String(rate.pricePaise):""});
       }}>{rate?"Edit rate":"Set rate"}</button>}
      </li>;
     })}
    </ul>
    {edition&&canWrite&&<form key={edition.duration} className="grid gap-3 rounded-xl border border-line p-4 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-end" onSubmit={event=>{
     event.preventDefault();
     if(valid&&!action.busy)setReview({areaId:area.id,areaName:area.name,durationSeconds:edition.duration,pricePaise:amount});
    }}>
     <label className={label}>{edition.duration}-second slot price in paise
      <input className={line} type="number" inputMode="numeric" step={100} min={100} max={maxSlotRatePaise} required value={edition.amount} disabled={action.busy}
       onChange={event=>setEdition({...edition,amount:event.currentTarget.value})}
       aria-describedby="campaign-slot-rate-preview"/>
      <span id="campaign-slot-rate-preview" className={"block text-xs font-normal "+(conflictingRate?"text-red-700":"text-ink-muted")}>{fieldHint}</span>
     </label>
     <div className="flex flex-wrap gap-2">
      <button className={primary} type="submit" disabled={!valid||action.busy}>Review rate</button>
      <button className={secondary} type="button" disabled={action.busy} onClick={()=>{setEdition(null);action.clear();}}>Cancel</button>
     </div>
    </form>}
   </div>}
   <ActionResult state={action}/>
   <Confirm open={!!review} onOpenChange={open=>{if(!open&&!action.busy)setReview(null);}}
    title="Save campaign slot rate?" description="The new rate applies to future quotes. Existing bookings keep their original price. This change is recorded in the audit log."
    confirmLabel="Save rate" busy={action.busy} onConfirm={()=>void save()}>
    {review&&<p className="text-sm font-semibold text-ink">{review.areaName} · {review.durationSeconds} seconds · {rupees(review.pricePaise)} per slot</p>}
   </Confirm>
  </div>
 </Card>;
}
