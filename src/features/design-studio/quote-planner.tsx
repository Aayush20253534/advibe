"use client";

import * as React from "react";
import Link from "next/link";
import {Button} from "@/components/ui";
import {api,newIdempotencyKey} from "@/services/api-client";

type Variant={id:string;productId:string;label:string;minQuantity:number;maxQuantity:number;unitPaise:number};
type Catalogue={version:string|null;variants:Variant[];requestsEnabled:boolean;placeholderPricing?:boolean;publishedAreas?:string[];pilotCity?:{name:string;slug:string}|null};
export type Estimate={fingerprint:string;version:string;productId?:string;label:string;quantity:number;unitPaise:number;subtotalPaise:number;placeholderPricing?:boolean;distribution?:{city:string;citySlug:string;areas:string[]}};
export type QuoteRequest={id:string;status:"REQUESTED"|"REVIEWED"|"DECLINED";estimate:Estimate;designName:string|null;createdAt:string};
const rupees=new Intl.NumberFormat("en-IN",{style:"currency",currency:"INR"});
const cost=(paise:number)=>rupees.format(paise/100);
const label="grid gap-1.5 text-sm font-semibold text-ink";
const input="min-h-10 w-full rounded-lg border border-line bg-white px-3 py-2 text-sm";
const message=(e:unknown)=>e instanceof Error?e.message:"The operation could not be completed.";
const statuses={REQUESTED:"Awaiting review",REVIEWED:"Reviewed (not an order)",DECLINED:"Declined"};

export function StudioQuotePlanner({businessId,productId,csrfToken,designLabel}:{businessId:string;productId:string;csrfToken:string;designLabel:string}){
 const root="/businesses/"+encodeURIComponent(businessId)+"/studio";
 const [catalogue,setCatalogue]=React.useState<Catalogue|null>(null);
 const [loaded,setLoaded]=React.useState(false);
 const [variantId,setVariant]=React.useState("");
 const [quantity,setQuantity]=React.useState("");
 const [name,setName]=React.useState("");
 const [areaText,setAreaText]=React.useState("");
 const [estimate,setEstimate]=React.useState<Estimate|null>(null);
 const [history,setHistory]=React.useState<QuoteRequest[]|null>(null);
 const [submitted,setSubmitted]=React.useState(false);
 const [busy,setBusy]=React.useState(false);
 const [notice,setNotice]=React.useState("");
 const [error,setError]=React.useState("");
 const submitKey=React.useRef<{input:string;key:string}|null>(null);
 const pending=React.useRef(false);

 React.useEffect(()=>{
  const control=new AbortController();
  void api<Catalogue>(root+"/catalogue",{signal:control.signal}).then(data=>{
   if(control.signal.aborted)return;
   setCatalogue(data);
   setLoaded(true);
   const first=data.variants.find(v=>v.productId===productId);
   if(first){setVariant(first.id);setQuantity(String(first.minQuantity));}
  }).catch(()=>{if(!control.signal.aborted)setLoaded(true);});
  return ()=>control.abort();
 },[root,productId]);

 async function fetchHistory(){
  try{setHistory(await api<QuoteRequest[]>(root+"/quote-requests"));}
  catch(e){setError(message(e));}
 }

 const variants=catalogue?.variants.filter(v=>v.productId===productId)??[];
 const variant=variants.find(v=>v.id===variantId);
 const parsed=Number(quantity);
 const areas=areaText.split(/[,\n]/).map(x=>x.trim()).filter(Boolean);
 const areaValid=Boolean(catalogue?.pilotCity&&areas.length>=1&&areas.length<=8&&areas.every(x=>x.length>=2&&x.length<=64));
 function invalidate(){setEstimate(null);setSubmitted(false);setError("");setNotice("");submitKey.current=null;}

 async function calculate(e:React.FormEvent<HTMLFormElement>){
  e.preventDefault();
  if(pending.current||!areaValid||!variant||!Number.isInteger(parsed)||parsed<variant.minQuantity||parsed>variant.maxQuantity)return;
  pending.current=true;invalidate();setBusy(true);
  try{setEstimate(await api<Estimate>(root+"/estimate",{method:"POST",body:{variantId,quantity:parsed,areaNames:areas},csrfToken}));}
  catch(e){setError(message(e));}
  finally{pending.current=false;setBusy(false);}
 }

 async function submit(){
  if(!estimate||!catalogue?.requestsEnabled||pending.current||submitted)return;
  pending.current=true;setBusy(true);setError("");setNotice("");
  const designName=(name.trim()||designLabel.trim()),body={variantId,quantity:parsed,areaNames:areas,fingerprint:estimate.fingerprint,...(designName?{designName}:{})};
  const fingerprint=JSON.stringify(body);
  if(submitKey.current?.input!==fingerprint)submitKey.current={input:fingerprint,key:newIdempotencyKey()};
  try{
   const row=await api<QuoteRequest>(root+"/quote-requests",{method:"POST",body,csrfToken,idempotencyKey:submitKey.current.key});
   setSubmitted(true);setHistory(prior=>[row,...(prior??[]).filter(item=>item.id!==row.id)]);
   setNotice("Saved in Billing for review. This does not place an order or charge you.");
  }catch(e){setError(message(e));}
  finally{pending.current=false;setBusy(false);}
 }

 return <section className="grid gap-4 rounded-2xl border border-line bg-surface p-5" aria-label="Merchandise estimates">
  <div>
   <h2 className="font-heading text-lg font-bold text-ink">Merchandise estimate</h2>
   <p className="text-sm text-ink-muted">Choose your quantity and distribution areas. Prices are planning estimates, not charges. Artwork stays on this device.</p>
  </div>
  {!loaded?<p role="status" className="text-sm text-ink-muted">Checking estimate availability…</p>:
   !variant?<p className="text-sm text-ink-muted">Estimates are not available for this product yet.</p>:
  <form className="grid gap-3 sm:grid-cols-2" onSubmit={calculate}>
   <label className={label}>Configured variant<select className={input} value={variantId} disabled={busy} onChange={e=>{
    const next=variants.find(v=>v.id===e.target.value);
    if(next){invalidate();setVariant(next.id);setQuantity(String(next.minQuantity));}
   }}>{variants.map(v=><option value={v.id} key={v.id}>{v.label}</option>)}</select></label>
   <label className={label}>Quantity<input className={input} type="number" inputMode="numeric" required min={variant.minQuantity} max={variant.maxQuantity} step={1} value={quantity} disabled={busy} onChange={e=>{invalidate();setQuantity(e.target.value);}}/></label>
   {catalogue?.pilotCity?<label className={label+" sm:col-span-2"}>Distribution areas in {catalogue.pilotCity.name}
    <textarea className={input} value={areaText} maxLength={520} disabled={busy} required onChange={e=>{invalidate();setAreaText(e.target.value);}} placeholder="Enter area names separated by commas or new lines" aria-describedby="studio-distribution-help"/>
   </label>:<p role="status" className="text-sm text-ink-muted sm:col-span-2">No active pilot city. Distribution planning is unavailable.</p>}
   {Boolean(catalogue?.publishedAreas?.length)&&<fieldset className="grid gap-2 sm:col-span-2">
    <legend className="text-sm font-semibold text-ink">Choose from published areas</legend>
    <div className="flex flex-wrap gap-2">{[...new Set(catalogue?.publishedAreas)].map(area=>{
     const selected=areas.some(x=>x.toLowerCase()===area.toLowerCase());
     return <Button type="button" variant={selected?"primary":"outline"} size="sm" aria-pressed={selected} key={area} disabled={busy||(!selected&&areas.length>=8)} onClick={()=>{
      invalidate();setAreaText((selected?areas.filter(x=>x.toLowerCase()!==area.toLowerCase()):[...areas,area]).join(", "));
     }}>{area}</Button>;
    })}</div>
   </fieldset>}
   <p id="studio-distribution-help" className="text-sm text-ink-muted sm:col-span-2">Enter 1–8 areas. The quantity is the total across all areas. Requests do not confirm distribution coverage.</p>
   <p className="text-sm text-ink-muted">Allowed quantity: {variant.minQuantity.toLocaleString("en-IN")}–{variant.maxQuantity.toLocaleString("en-IN")}</p>
   <Button type="submit" disabled={busy||!areaValid}>Calculate estimate</Button>
  </form>}
  {estimate&&<div className="grid gap-3 rounded-xl border border-line p-4">
   <p className="font-semibold text-ink">{estimate.label} · {estimate.quantity.toLocaleString("en-IN")} at {cost(estimate.unitPaise)} each</p>
   {estimate.distribution&&<p className="text-sm text-ink-muted">{estimate.distribution.city} · {estimate.distribution.areas.join(", ")}</p>}
   <p className="text-sm text-ink-muted">{estimate.placeholderPricing?"Sample subtotal":"Estimated subtotal"} before tax and delivery: <strong className="text-ink">{cost(estimate.subtotalPaise)}</strong> · Catalogue {estimate.version}</p>
   {catalogue?.requestsEnabled&&!submitted&&<>
    <label className={label}>Design label (optional)<input className={input} maxLength={80} placeholder={designLabel||"Enter a label"} value={name} disabled={busy} onChange={e=>setName(e.target.value)}/></label>
    <Button type="button" onClick={()=>void submit()} disabled={busy}>Save to Billing for review</Button>
   </>}
  </div>}
  {catalogue?.requestsEnabled&&<Button type="button" variant="outline" onClick={()=>void fetchHistory()}>Show recent requests</Button>}
  {history&&<ul className="grid gap-2" aria-label="Recent merchandise requests">{history.length===0?<li className="text-sm text-ink-muted">No quote requests yet.</li>:
   history.map(row=><li key={row.id} className="flex flex-wrap justify-between gap-2 rounded-lg border border-line px-3 py-2 text-sm text-ink">
    <span>{row.estimate.label}{row.designName?" · "+row.designName:""} · {cost(row.estimate.subtotalPaise)}</span><span>{statuses[row.status]}</span>
   </li>)}</ul>}
  {notice&&<div role="status" className="text-sm text-ink">{notice} <Link className="font-semibold text-signal underline" href="/advertiser/billing#studio-billing">View in Billing</Link></div>}
  {error&&<p role="alert" className="text-sm text-red-700">{error}</p>}
 </section>;
}
