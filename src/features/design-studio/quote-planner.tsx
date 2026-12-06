"use client";

import * as React from "react";
import Link from "next/link";
import {Button} from "@/components/ui";
import {api,ApiError,newIdempotencyKey} from "@/services/api-client";
import type {StudioFinalQuote} from "./studio-checkout";

type Variant={id:string;productId:string;label:string;minQuantity:number;maxQuantity:number;unitPaise:number};
type Area={id:string;name:string};
type DistributionCity={id:string;name:string;slug:string;zones:Area[]};
type Catalogue={version:string|null;variants:Variant[];requestsEnabled:boolean;distributionCities?:DistributionCity[]};
export type Estimate={fingerprint:string;version:string;productId?:string;label:string;quantity:number;unitPaise:number;subtotalPaise:number;placeholderPricing?:boolean;distribution?:{city:string;citySlug:string;areas:string[];cityId?:string;areaIds?:string[]}};
export type QuoteRequest={id:string;status:"REQUESTED"|"REVIEWED"|"DECLINED";estimate:Estimate;designName:string|null;createdAt:string;finalQuote?:StudioFinalQuote|null};
const rupees=new Intl.NumberFormat("en-IN",{style:"currency",currency:"INR"});
const cost=(paise:number)=>rupees.format(paise/100);
const label="grid gap-1.5 text-sm font-semibold text-ink";
const input="min-h-10 w-full rounded-lg border border-line bg-white px-3 py-2 text-sm";
const message=(e:unknown)=>e instanceof Error?e.message:"The operation could not be completed.";

export function StudioQuotePlanner({businessId,productId,csrfToken,designLabel,hasLocalArtwork,onSaved}:{businessId:string;productId:string;csrfToken:string;designLabel:string;hasLocalArtwork:boolean;onSaved:(requestId:string)=>void}){
 const root="/businesses/"+encodeURIComponent(businessId)+"/studio";
 const [catalogue,setCatalogue]=React.useState<Catalogue|null>(null);
 const [loaded,setLoaded]=React.useState(false);
 const [variantId,setVariant]=React.useState("");
 const [quantity,setQuantity]=React.useState("");
 const [name,setName]=React.useState("");
 const [cityId,setCityId]=React.useState("");
 const [areaIds,setAreaIds]=React.useState<string[]>([]);
 const [areaSearch,setAreaSearch]=React.useState("");
 const [catalogueRefresh,setCatalogueRefresh]=React.useState(0);
 const [catalogueFailed,setCatalogueFailed]=React.useState(false);
 const [catalogueOutdated,setCatalogueOutdated]=React.useState(false);
 const [estimate,setEstimate]=React.useState<Estimate|null>(null);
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
   setCatalogueFailed(false);
   setLoaded(true);
   const city=data.distributionCities?.find(city=>city.zones.length)??data.distributionCities?.[0];
   setCityId(city?.id??"");
   setAreaIds([]);
   setAreaSearch("");
   const first=data.variants.find(v=>v.productId===productId);
   if(first){setVariant(first.id);setQuantity(String(first.minQuantity));}
  }).catch(()=>{if(!control.signal.aborted){setCatalogueFailed(true);setLoaded(true);}});
  return ()=>control.abort();
 },[root,productId,catalogueRefresh]);

 const variants=catalogue?.variants.filter(v=>v.productId===productId)??[];
 const variant=variants.find(v=>v.id===variantId);
 const parsed=Number(quantity);
 const cities=catalogue?.distributionCities??[];
 const city=cities.find(item=>item.id===cityId);
 const selectedAreas=areaIds.map(id=>city?.zones.find(zone=>zone.id===id)).filter((area):area is Area=>Boolean(area));
 const areaValid=Boolean(city&&areaIds.length>=1&&areaIds.length<=8&&areaIds.length===selectedAreas.length&&!catalogueOutdated);
 const search=areaSearch.trim().normalize("NFKC").toLocaleLowerCase("en-IN");
 const visibleAreas=city?.zones.filter(zone=>zone.name.normalize("NFKC").toLocaleLowerCase("en-IN").includes(search))??[];
 function invalidate(){setEstimate(null);setSubmitted(false);setError("");setNotice("");submitKey.current=null;}
 function refreshCatalogue(){invalidate();setCatalogueOutdated(false);setLoaded(false);setCatalogueRefresh(n=>n+1);}
 function toggleArea(id:string){
  invalidate();
  setAreaIds(existing=>existing.includes(id)?existing.filter(item=>item!==id):
   existing.length<8?[...existing,id]:existing);
 }
 function handleError(e:unknown){
  if(e instanceof ApiError&&e.code==="STUDIO_AREAS_UNAVAILABLE"){
   invalidate();setCatalogueOutdated(true);
  }
  if(e instanceof ApiError&&e.code==="STUDIO_ESTIMATE_CHANGED")
   invalidate();
  setError(message(e));
 }

 async function calculate(e:React.FormEvent<HTMLFormElement>){
  e.preventDefault();
  if(pending.current||!areaValid||!variant||!Number.isInteger(parsed)||parsed<variant.minQuantity||parsed>variant.maxQuantity)return;
  pending.current=true;invalidate();setBusy(true);
  try{setEstimate(await api<Estimate>(root+"/estimate",{method:"POST",body:{variantId,quantity:parsed,cityId,areaIds},csrfToken}));}
  catch(e){handleError(e);}
  finally{pending.current=false;setBusy(false);}
 }

 async function submit(){
  if(!estimate||!areaValid||!hasLocalArtwork||!catalogue?.requestsEnabled||pending.current||submitted)return;
  pending.current=true;setBusy(true);setError("");setNotice("");
  const designName=(name.trim()||designLabel.trim()),body={variantId,quantity:parsed,cityId,areaIds,fingerprint:estimate.fingerprint,...(designName?{designName}:{})};
  const fingerprint=JSON.stringify(body);
  if(submitKey.current?.input!==fingerprint)submitKey.current={input:fingerprint,key:newIdempotencyKey()};
  try{
   const request=await api<QuoteRequest>(root+"/quote-requests",{method:"POST",body,csrfToken,idempotencyKey:submitKey.current.key});
   setSubmitted(true);onSaved(request.id);
   setNotice("Request saved for review. Your artwork was not sent. No order or payment has been made.");
  }catch(e){handleError(e);}
  finally{pending.current=false;setBusy(false);}
 }

 return <section id="studio-estimate" className="grid scroll-mt-28 gap-4 rounded-2xl border border-line bg-surface p-5" aria-label="Merchandise estimates">
  <div>
   <h2 className="font-heading text-lg font-bold text-ink">Merchandise estimate</h2>
   <p className="text-sm text-ink-muted">Choose at least 1,000 units and one or more published distribution areas. Estimates aren’t charges. Your artwork stays on this device.</p>
  </div>
  {!loaded?<p role="status" className="text-sm text-ink-muted">Checking estimate availability…</p>:
   catalogueFailed?<div className="flex flex-wrap items-center gap-3">
    <p role="alert" className="text-sm text-red-700">The distribution catalogue could not be loaded.</p>
    <Button type="button" variant="outline" size="sm" onClick={refreshCatalogue}>Retry</Button>
   </div>:
   !variant?<p className="text-sm text-ink-muted">Estimates are not available for this product yet.</p>:
  <form className="grid gap-3 sm:grid-cols-2" onSubmit={calculate}>
   <label className={label}>Configured variant<select className={input} value={variantId} disabled={busy} onChange={e=>{
    const next=variants.find(v=>v.id===e.target.value);
    if(next){invalidate();setVariant(next.id);setQuantity(String(next.minQuantity));}
   }}>{variants.map(v=><option value={v.id} key={v.id}>{v.label}</option>)}</select></label>
   <label className={label}>Quantity<input className={input} type="number" inputMode="numeric" required min={variant.minQuantity} max={variant.maxQuantity} step={1} value={quantity} disabled={busy} onChange={e=>{invalidate();setQuantity(e.target.value);}}/></label>
   {cities.length>0?<label className={label+" sm:col-span-2"}>Distribution city
    <select className={input} value={cityId} disabled={busy||catalogueOutdated} onChange={e=>{
     invalidate();setCityId(e.target.value);setAreaIds([]);setAreaSearch("");
    }} aria-describedby="studio-distribution-help">
     {cities.map(item=><option key={item.id} value={item.id}>{item.name}{item.zones.length?"":" · No Studio areas"}</option>)}
    </select>
   </label>:<p role="status" className="text-sm text-ink-muted sm:col-span-2">No distribution cities are published yet.</p>}
   {city&&city.zones.length===0&&<p role="status" className="text-sm text-ink-muted sm:col-span-2">
    No distribution areas are published for Studio in {city.name} yet. Choose another available city or check back later.
   </p>}
   {city&&city.zones.length>0&&<div className="grid gap-2 sm:col-span-2">
    <details className="rounded-lg border border-line bg-white">
     <summary className="cursor-pointer rounded-lg px-3 py-2 text-sm font-semibold text-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-signal">
      Distribution areas · {areaIds.length} of 8 selected
     </summary>
     <fieldset className="grid gap-2 border-t border-line p-3" disabled={busy||catalogueOutdated} aria-describedby="studio-distribution-help">
      <legend className="sr-only">Choose areas in {city.name}</legend>
      <label className={label}>Search areas in {city.name}
       <input className={input} value={areaSearch} type="search" maxLength={120} onChange={e=>setAreaSearch(e.target.value)} placeholder="Search published areas" />
      </label>
      <div className="max-h-56 overflow-y-auto">
       {!visibleAreas.length&&<p role="status" className="p-2 text-sm text-ink-muted">No areas match your search.</p>}
       {visibleAreas.map(area=>{
        const checked=areaIds.includes(area.id);
        return <label key={area.id} className="flex min-h-10 items-center gap-3 rounded-md px-2 text-sm text-ink hover:bg-surface">
         <input type="checkbox" className="size-4 accent-current" checked={checked} disabled={!checked&&areaIds.length>=8} onChange={()=>toggleArea(area.id)}/>
         <span>{area.name}</span>
        </label>;
       })}
      </div>
     </fieldset>
    </details>
    {selectedAreas.length>0&&<ul className="flex flex-wrap gap-2" aria-label="Selected distribution areas">
     {selectedAreas.map(area=><li key={area.id}>
      <Button type="button" variant="outline" size="sm" disabled={busy||catalogueOutdated} aria-label={"Remove "+area.name} onClick={()=>toggleArea(area.id)}>{area.name} <span aria-hidden="true">×</span></Button>
     </li>)}
    </ul>}
   </div>}
   <p id="studio-distribution-help" className="text-sm text-ink-muted sm:col-span-2">Choose 1–8 areas published for Studio in one city. Quantity is the total across all selected areas. A quote request does not guarantee distribution coverage.</p>
   {catalogueOutdated&&<Button type="button" variant="outline" onClick={refreshCatalogue}>Refresh distribution areas</Button>}
   <p className="text-sm text-ink-muted">Allowed quantity: {variant.minQuantity.toLocaleString("en-IN")}–{variant.maxQuantity.toLocaleString("en-IN")}</p>
   <Button type="submit" disabled={busy||!areaValid}>Calculate estimate</Button>
  </form>}
  {estimate&&<div className="grid gap-3 rounded-xl border border-line p-4">
   <p className="font-semibold text-ink">{estimate.label} · {estimate.quantity.toLocaleString("en-IN")} at {cost(estimate.unitPaise)} each</p>
   {estimate.distribution&&<p className="text-sm text-ink-muted">{estimate.distribution.city} · {estimate.distribution.areas.join(", ")}</p>}
   <p className="text-sm text-ink-muted">{estimate.placeholderPricing?"Sample subtotal":"Estimated subtotal"} before tax and delivery: <strong className="text-ink">{cost(estimate.subtotalPaise)}</strong> · Catalogue {estimate.version}</p>
   {catalogue?.requestsEnabled&&!submitted&&<>
    <label className={label}>Design label (optional)<input className={input} maxLength={80} placeholder={designLabel||"Enter a label"} value={name} disabled={busy} onChange={e=>setName(e.target.value)}/></label>
    <p className="text-sm text-ink-muted">{hasLocalArtwork?"Your local preview is ready. Request the quote first, then use the separate private artwork handoff so the Studio team can confirm it.":"Choose a PNG for your private product preview above before requesting a final quote."}</p>
    <Button type="button" onClick={()=>void submit()} disabled={busy||!hasLocalArtwork}>Request final quote</Button>
   </>}
  </div>}
  {notice&&<div role="status" className="text-sm text-ink">{notice} <Link className="font-semibold text-signal underline" href="#studio-orders">View Studio requests</Link></div>}
  {error&&<p role="alert" className="text-sm text-red-700">{error}</p>}
 </section>;
}
