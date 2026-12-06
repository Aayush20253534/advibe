"use client";

import * as React from "react";
import {Button} from "@/components/ui";
import {api,newIdempotencyKey} from "@/services/api-client";

type Variant={id:string;productId:string;label:string;minQuantity:number;maxQuantity:number;unitPaise:number};
type Catalogue={version:string|null;variants:Variant[];requestsEnabled:boolean};
type Estimate={fingerprint:string;version:string;label:string;quantity:number;unitPaise:number;subtotalPaise:number};
type QuoteRequest={id:string;status:"REQUESTED"|"REVIEWED"|"DECLINED";estimate:Estimate;designName:string|null;createdAt:string};
const rupees=new Intl.NumberFormat("en-IN",{style:"currency",currency:"INR"});
const cost=(paise:number)=>rupees.format(paise/100);
const label="grid gap-1.5 text-sm font-semibold text-ink";
const input="min-h-10 w-full rounded-lg border border-line bg-white px-3 py-2 text-sm";
const message=(e:unknown)=>e instanceof Error?e.message:"The operation could not be completed.";
const statuses={REQUESTED:"Awaiting review",REVIEWED:"Reviewed (not an order)",DECLINED:"Declined"};

export function StudioQuotePlanner({businessId,productId,csrfToken}:{businessId:string;productId:string;csrfToken:string}){
 const root="/businesses/"+encodeURIComponent(businessId)+"/studio";
 const [catalogue,setCatalogue]=React.useState<Catalogue|null>(null);
 const [loaded,setLoaded]=React.useState(false);
 const [variantId,setVariant]=React.useState("");
 const [quantity,setQuantity]=React.useState("");
 const [name,setName]=React.useState("");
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
 function invalidate(){setEstimate(null);setSubmitted(false);setError("");setNotice("");submitKey.current=null;}

 async function calculate(e:React.FormEvent<HTMLFormElement>){
  e.preventDefault();
  if(pending.current||!variant||!Number.isInteger(parsed)||parsed<variant.minQuantity||parsed>variant.maxQuantity)return;
  pending.current=true;invalidate();setBusy(true);
  try{setEstimate(await api<Estimate>(root+"/estimate",{method:"POST",body:{variantId,quantity:parsed},csrfToken}));}
  catch(e){setError(message(e));}
  finally{pending.current=false;setBusy(false);}
 }

 async function submit(){
  if(!estimate||!catalogue?.requestsEnabled||pending.current||submitted)return;
  pending.current=true;setBusy(true);setError("");setNotice("");
  const designName=name.trim(),body={variantId,quantity:parsed,fingerprint:estimate.fingerprint,...(designName?{designName}:{})};
  const fingerprint=JSON.stringify(body);
  if(submitKey.current?.input!==fingerprint)submitKey.current={input:fingerprint,key:newIdempotencyKey()};
  try{
   const row=await api<QuoteRequest>(root+"/quote-requests",{method:"POST",body,csrfToken,idempotencyKey:submitKey.current.key});
   setSubmitted(true);setHistory(prior=>[row,...(prior??[]).filter(item=>item.id!==row.id)]);
   setNotice("Estimate sent for internal review. No payment or order was created.");
  }catch(e){setError(message(e));}
  finally{pending.current=false;setBusy(false);}
 }

 return <section className="grid gap-4 rounded-2xl border border-line bg-surface p-5" aria-label="Merchandise estimates">
  <div>
   <h2 className="font-heading text-lg font-bold text-ink">Merchandise estimate</h2>
   <p className="text-sm text-ink-muted">For planning only. No stock, print quality, shipping, tax or fulfillment is confirmed. Your design image is never submitted.</p>
  </div>
  {!loaded?<p role="status" className="text-sm text-ink-muted">Checking estimate availability…</p>:
   !variant?<p className="text-sm text-ink-muted">Estimates are not available for this product yet.</p>:
  <form className="grid gap-3 sm:grid-cols-2" onSubmit={calculate}>
   <label className={label}>Configured variant<select className={input} value={variantId} disabled={busy} onChange={e=>{
    const next=variants.find(v=>v.id===e.target.value);
    if(next){invalidate();setVariant(next.id);setQuantity(String(next.minQuantity));}
   }}>{variants.map(v=><option value={v.id} key={v.id}>{v.label}</option>)}</select></label>
   <label className={label}>Quantity<input className={input} type="number" inputMode="numeric" required min={variant.minQuantity} max={variant.maxQuantity} step={1} value={quantity} disabled={busy} onChange={e=>{invalidate();setQuantity(e.target.value);}}/></label>
   <p className="text-sm text-ink-muted">Allowed quantity: {variant.minQuantity.toLocaleString("en-IN")}–{variant.maxQuantity.toLocaleString("en-IN")}</p>
   <Button type="submit" disabled={busy}>Calculate estimate</Button>
  </form>}
  {estimate&&<div className="grid gap-3 rounded-xl border border-line p-4">
   <p className="font-semibold text-ink">{estimate.label} · {estimate.quantity.toLocaleString("en-IN")} at {cost(estimate.unitPaise)} each</p>
   <p className="text-sm text-ink-muted">Subtotal before tax and delivery: <strong className="text-ink">{cost(estimate.subtotalPaise)}</strong> · Catalogue {estimate.version}</p>
   {catalogue?.requestsEnabled&&!submitted&&<>
    <label className={label}>Design label (optional)<input className={input} maxLength={80} value={name} disabled={busy} onChange={e=>setName(e.target.value)}/></label>
    <Button type="button" onClick={()=>void submit()} disabled={busy}>Request internal quote review</Button>
   </>}
  </div>}
  {catalogue?.requestsEnabled&&<Button type="button" variant="outline" onClick={()=>void fetchHistory()}>Show recent requests</Button>}
  {history&&<ul className="grid gap-2" aria-label="Recent merchandise requests">{history.length===0?<li className="text-sm text-ink-muted">No quote requests yet.</li>:
   history.map(row=><li key={row.id} className="flex flex-wrap justify-between gap-2 rounded-lg border border-line px-3 py-2 text-sm text-ink">
    <span>{row.estimate.label}{row.designName?" · "+row.designName:""} · {cost(row.estimate.subtotalPaise)}</span><span>{statuses[row.status]}</span>
   </li>)}</ul>}
  {notice&&<p role="status" className="text-sm text-ink">{notice}</p>}
  {error&&<p role="alert" className="text-sm text-red-700">{error}</p>}
 </section>;
}
