"use client";
import { StudioBilling } from "@/features/design-studio/studio-billing";
import * as React from "react";
import Image from "next/image";
import Link from "next/link";
import { SlotPlanner } from "./slot-planner";
import { TokenBooking } from "./token-booking";
import { LayoutGrid, List, MapPin, Search, SlidersHorizontal, ArrowRight } from "lucide-react";
import {PublishedAreaMap} from "@/components/public/published-area-map";
import type {CoverageZone} from "@/services/maps-coverage.mjs";
import {api,newIdempotencyKey} from "@/services/api-client";
import {StatusTag,useAuth,useCollection,Panel,Notice,CollectionNotice,Pagination,field,label,primary,secondary,message,money,formatDate,
 type Campaign,type Site,type ScreenFormat,type Quote,type Payment} from "./common";
import {AccountSecurity,BusinessTeam} from "./account-security";
type Inventory={id:string;placement:string;locationId:string;location:string;city:string;zone:string;citySlug:string};
type UserProfile={id:string;displayName:string;email:string;city:string|null;roles:string[];status:string};
type Ticket={id:string;subject:string;description:string;status:string;category:string;businessId:string|null;createdAt:string};
type Notification={id:string;title:string;body:string;kind:string;readAt:string|null;createdAt:string};
const Tag=({name}:{name:string})=><StatusTag value={name}/>;
export function BusinessSettings(){
 const {session,business,businesses,reloadBusinesses}=useAuth();
 const [profile,setProfile]=React.useState<UserProfile|null>(null);
 const [display,setDisplay]=React.useState(""),[city,setCity]=React.useState("");
 const [brand,setBrand]=React.useState(""),[slug,setSlug]=React.useState(""),[brandCity,setBrandCity]=React.useState(""),[legal,setLegal]=React.useState("");
 const [organizationType,setOrganizationType]=React.useState("");
 const [industry,setIndustry]=React.useState(""),[website,setWebsite]=React.useState("");
 const [addressLine,setAddressLine]=React.useState(""),[billingState,setBillingState]=React.useState(""),[postalCode,setPostalCode]=React.useState("");
 const [busy,setBusy]=React.useState(false),[error,setError]=React.useState(""),[success,setSuccess]=React.useState("");
 const [newBusiness,setNewBusiness]=React.useState(false);
 React.useEffect(()=>{let active=true;void api<UserProfile>("/me").then(u=>{if(active){setProfile(u);setDisplay(u.displayName);setCity(u.city??"");}}).catch(e=>{if(active)setError(message(e));});return ()=>{active=false;};},[]);
 React.useEffect(()=>{let active=true;void Promise.resolve().then(()=>{if(active){setBrand(newBusiness?"":business?.displayName??"");setBrandCity(newBusiness?"":business?.city??"");setLegal(newBusiness?"":business?.legalName??"");setOrganizationType(newBusiness?"":business?.organizationType??"");setIndustry(newBusiness?"":business?.industry??"");setWebsite(newBusiness?"":business?.website??"");setAddressLine(newBusiness?"":business?.addressLine??"");setBillingState(newBusiness?"":business?.billingState??"");setPostalCode(newBusiness?"":business?.postalCode??"");}});return ()=>{active=false;};},[business?.id,business?.displayName,business?.city,business?.legalName,business?.organizationType,business?.industry,business?.website,business?.addressLine,business?.billingState,business?.postalCode,newBusiness]);
 async function saveProfile(e:React.FormEvent){
  e.preventDefault();setBusy(true);setError("");setSuccess("");
  try{const saved=await api<UserProfile>("/me",{method:"PATCH",csrfToken:session.csrfToken,
   body:{displayName:display.trim(),city:city.trim()||null}});setProfile(saved);setSuccess("Profile saved.");}
  catch(e){setError(message(e));}finally{setBusy(false);}
 }
 async function saveBusiness(e:React.FormEvent){
  e.preventDefault();setBusy(true);setError("");setSuccess("");
  const metadata={organizationType:organizationType||null,industry:industry.trim()||null,website:website.trim()||null,addressLine:addressLine.trim()||null,billingState:billingState.trim()||null,postalCode:postalCode.trim()||null};
  try{
   if(business&&!newBusiness)await api("/businesses/"+business.id,{method:"PATCH",csrfToken:session.csrfToken,
    body:{displayName:brand.trim(),city:brandCity.trim()||null,legalName:legal.trim()||null,...metadata}});
   else await api("/businesses",{method:"POST",csrfToken:session.csrfToken,
    body:{slug:slug.trim().toLowerCase(),displayName:brand.trim(),city:brandCity.trim(),
     ...(legal.trim()?{legalName:legal.trim()}:{}),...metadata}});
   await reloadBusinesses();setSuccess("Business saved to your account.");setSlug("");setNewBusiness(false);
  }catch(e){setError(message(e));}finally{setBusy(false);}
 }
 return <div className="space-y-5">
  {error&&<Notice kind="error">{error}</Notice>}{success&&<Notice kind="success">{success}</Notice>}
  <nav aria-label="Settings sections" className="flex flex-wrap gap-2 rounded-xl border border-line bg-surface p-3">{[["Company profile","#company"],["Verification","#verification"],["Team","#team"],["Account security","#security"]].map(([title,href])=><a key={href} href={href} className={secondary}>{title}</a>)}</nav>
  <Panel title="Profile" description="Your personal account information.">
   <p className="text-sm text-ink-muted">Signed in as {profile?.email??"…"}</p>
   <form className="grid max-w-xl gap-4" onSubmit={e=>void saveProfile(e)}>
    <label className={label}>Display name<input required maxLength={100} className={field} value={display} onChange={e=>setDisplay(e.target.value)}/></label>
    <label className={label}>City<input maxLength={100} className={field} value={city} onChange={e=>setCity(e.target.value)}/></label>
    <button className={primary} disabled={busy||!profile}>Save profile</button>
   </form>
  </Panel>
  <div id="company" className="scroll-mt-24"><Panel title={business&&!newBusiness?"Edit selected business":"Register business"} action={business&&<button type="button" className={secondary} onClick={()=>setNewBusiness(x=>!x)}>{newBusiness?"Cancel new business":"Add another business"}</button>}>
   <p className="text-sm text-ink-muted">{businesses.length} {businesses.length===1?"business":"businesses"} on this account. There is a limit to how many you can add.</p>
   <form className="grid gap-4 sm:grid-cols-2" onSubmit={e=>void saveBusiness(e)}>
    {(!business||newBusiness)&&<label className={label}>Unique business slug<input required minLength={2} maxLength={100}
      pattern="[a-z0-9]+(-[a-z0-9]+)*" className={field} value={slug} onChange={e=>setSlug(e.target.value.toLowerCase())}
      placeholder="my-business"/></label>}
    <label className={label}>Business name<input required maxLength={160} className={field} value={brand} onChange={e=>setBrand(e.target.value)}/></label>
    <label className={label}>Business city<input required={!business||newBusiness} maxLength={100} className={field} value={brandCity} onChange={e=>setBrandCity(e.target.value)}/></label>
    <label className={label}>Organization type<select aria-label="Organization type" className={field} value={organizationType} onChange={e=>setOrganizationType(e.target.value)}>
     <option value="">Not specified</option>{[["individual","Individual"],["proprietorship","Sole proprietorship"],["firm","Firm / partnership"],["company","Company"],["trust_society","Trust / society / association"],["government","Government organization"],["other","Other"]].map(([value,name])=><option key={value} value={value}>{name}</option>)}
    </select></label>
    <label className={label}>{organizationType==="individual"?"Legal name (optional)":"Registered legal name (optional)"}<input maxLength={220} className={field} value={legal} onChange={e=>setLegal(e.target.value)}/></label>
    <label className={label}>Industry / business category<input maxLength={100} className={field} value={industry} onChange={e=>setIndustry(e.target.value)} placeholder="e.g. Retail"/></label>
    <label className={label}>Website (optional)<input type="url" maxLength={255} className={field} value={website} onChange={e=>setWebsite(e.target.value)} placeholder="https://example.com"/></label>
    <label className={label+" sm:col-span-2"}>Registered or billing address (optional)<textarea rows={2} maxLength={250} className={field} value={addressLine} onChange={e=>setAddressLine(e.target.value)}/></label>
    <label className={label}>Billing state<input maxLength={100} className={field} value={billingState} onChange={e=>setBillingState(e.target.value)}/></label>
    <label className={label}>PIN code<input inputMode="numeric" pattern="[1-9][0-9]{5}" maxLength={6} className={field} value={postalCode} onChange={e=>setPostalCode(e.target.value)} placeholder="6 digits"/></label>
    <p className="text-xs text-ink-muted sm:col-span-2">These are self-declared profile details, not verified KYC evidence. GST, PAN, Aadhaar and banking details are not collected by this form.</p>
    <button className={primary} disabled={busy}>{business&&!newBusiness?"Update selected business":"Register business"}</button>
   </form>
  </Panel></div>
  <div id="verification" className="scroll-mt-24">
   <Panel title="Business verification" description="Verification is a separate, authorized review process.">
    {business&&!newBusiness?<><Tag name={business.verificationStatus}/><p className="text-sm text-ink-muted">The status is recorded by the backend. Editing your self-declared profile does not constitute verification.</p></>:<Notice>Register a business before requesting verification.</Notice>}
    <div className="grid gap-3 sm:grid-cols-2">
     <article className="rounded-lg border border-line p-4"><h3 className="font-semibold">Identity & business documents</h3><p className="mt-2 text-sm text-ink-muted">Required onboarding documents are collected only through the private onboarding workflow. An upload-only approval does not independently verify identity.</p></article>
     <article className="rounded-lg border border-line p-4"><h3 className="font-semibold">Bank details</h3><p className="mt-2 text-sm text-ink-muted">Bank evidence and a masked summary are retained under the onboarding policy. Do not submit bank information through support.</p></article>
    </div>
    <Link href="/advertiser/support" className={secondary}>Ask about verification</Link>
   </Panel>
  </div>
  <div id="team" className="scroll-mt-24">{!newBusiness&&<BusinessTeam/>}</div>
  <AccountSecurity/>
 </div>;
}
const placementCards=[
 {id:"bike_rear",name:"Bike bag screens",art:"bike-rear",status:"Pilot priority"},
 {id:"car_interior",name:"Car interior screens",art:"car-interior",status:"Future concept"},
 {id:"basket",name:"Bike basket displays",art:"basket",status:"Future concept"},
 {id:"auto_interior",name:"Auto interior screens",art:"auto-interior",status:"Future concept"},
 {id:"van",name:"LED vans",art:"van",status:"Future concept"},
 {id:"billboard",name:"Billboards",art:"billboard",status:"Future concept"},
 {id:"bus",name:"Bus seat-back screens",art:"bus",status:"Future concept"},
] as const;
export function Directory({kind}:{kind:"locations"|"ad-formats"}){
 const [search,setSearch]=React.useState("");
 const [query,setQuery]=React.useState("");
 const [zone,setZone]=React.useState("");
 const [placement,setPlacement]=React.useState("");
 const [view,setView]=React.useState<"grid"|"list"|"map">("grid");
 const base="/public/locations?limit=12";
 const filters=(query?"&q="+encodeURIComponent(query):"")+(zone?"&zoneId="+encodeURIComponent(zone):"");
 const sites=useCollection<Site>(kind==="locations"?base+filters:null);
 const zones=useCollection<CoverageZone>(kind==="locations"?"/public/zones":null);
 const formats=useCollection<ScreenFormat>(kind==="ad-formats"?"/public/formats?limit=100":null);
 const inventory=useCollection<Inventory>("/inventory/screens?limit=12"+filters+(placement?"&placement="+encodeURIComponent(placement):""));
 const placementName=(id:string)=>placementCards.find(x=>x.id===id)?.name??"Archived placement";
 return <div className="space-y-5 bma-market">
  <section className="bma-market-hero"><div><span>BLINKMYAD · CITY PILOT</span><h2>{kind==="locations"?"Find the right locations for your campaign.":"Explore our advertising formats."}</h2><p>Compare placement concepts and published locations. Screen listings do not guarantee bookable capacity.</p><Link href="/advertiser/billing">Request a quote <ArrowRight size={16}/></Link></div><Image src="/images/blinkmyad/ad-formats/bike-rear.webp" width={768} height={256} alt="Bike bag advertising concept"/></section>
  {kind==="ad-formats"&&<section className="bma-market-formats" aria-label="Illustrated screen formats">{placementCards.map(item=><article key={item.id} className="bma-market-card"><Image src={"/images/blinkmyad/ad-formats/"+item.art+".webp"} alt={item.name+" illustration"} width={768} height={256}/><div><span className="bma-market-chip">{item.status}</span><h3>{item.name}</h3><p>Concept imagery · actual installation and availability require confirmation.</p></div></article>)}</section>}
  <section className="bma-market-filter">
   <form onSubmit={e=>{e.preventDefault();setQuery(search.trim());}} className="bma-market-search"><Search size={18}/><input aria-label="Search published locations or screens" value={search} onChange={e=>setSearch(e.target.value)} maxLength={100} placeholder="Search locations or areas"/><button className={primary}>Search</button></form>
   <label><SlidersHorizontal size={16}/><span className="sr-only">Filter by placement</span><select className={field} value={placement} onChange={e=>setPlacement(e.target.value)}><option value="">All supported formats</option><option value="bike_rear">Bike bag screens</option><option value="car_interior">Car interior screens</option></select></label>
   {kind==="locations"&&<label><span className="sr-only">Filter by area</span><select className={field} value={zone} onChange={e=>setZone(e.target.value)}><option value="">All published areas</option>{zones.rows.map(z=><option key={z.id} value={z.id}>{z.name}</option>)}</select></label>}
   <button type="button" className={secondary} onClick={()=>{setSearch("");setQuery("");setZone("");setPlacement("");}}>Clear filters</button>
   <div className="bma-market-view" role="group" aria-label="Marketplace view">{(["grid","list",...(kind==="locations"?["map"]:[])] as ("grid"|"list"|"map")[]).map(mode=><button key={mode} type="button" aria-pressed={view===mode} onClick={()=>setView(mode)} title={mode}>{mode==="grid"?<LayoutGrid size={16}/>:mode==="list"?<List size={16}/>:<MapPin size={16}/>}<span>{mode}</span></button>)}</div>
  </section>
  {kind==="locations"&&<Panel title="Published locations" description="Uttar Pradesh · Pilot coverage · published areas only">
   <CollectionNotice busy={sites.busy} error={sites.error} length={sites.rows.length} empty="No published locations match your filters."/>
   {!sites.busy&&!sites.error&&view==="map"&&<><PublishedAreaMap zones={zones.rows} locations={sites.rows}/><p className="text-sm text-ink-muted">Map availability depends on the configured provider. The published-area list remains available below.</p></>}
   <div className={"bma-market-results "+(view==="grid"?"":"bma-market-list")}>{sites.rows.map(s=><article key={s.id} className="bma-market-card"><div><MapPin size={21}/><h3>{s.name}</h3><p>{s.zone} · {s.city}</p><span className="bma-market-chip">Published area</span></div></article>)}</div>
   <Pagination hasPrevious={sites.hasPrevious} busy={sites.busy} next={sites.next} more={sites.more} first={sites.first}/>
  </Panel>}
  {kind==="ad-formats"&&<Panel title="Supported technical formats"><CollectionNotice busy={formats.busy} error={formats.error} length={formats.rows.length}/><div className="grid gap-3 sm:grid-cols-2">{formats.rows.map(f=><div className="bma-market-card" key={f.placement}><div><h3>{placementName(f.placement)}</h3><p>{f.description}</p></div></div>)}</div><Link href="/ad-formats" className={secondary}>Creative specifications</Link></Panel>}
  <Panel title="Screen directory" description="Paired screens assigned to published areas. Listing is not booking availability.">
   <CollectionNotice busy={inventory.busy} error={inventory.error} length={inventory.rows.length} empty="No listed screens match your filters."/>
   <div className={"bma-market-results "+(view==="grid"?"":"bma-market-list")}>{inventory.rows.map(s=>{const art=placementCards.find(p=>p.id===s.placement);return <article key={s.id} className="bma-market-card">{art&&<Image src={"/images/blinkmyad/ad-formats/"+art.art+".webp"} alt="Placement illustration" width={768} height={256}/>}<div><span className="bma-market-chip">Listed · quote required</span><h3>{placementName(s.placement)}</h3><p>{s.location} · {s.zone}, {s.city}</p><Link href="/advertiser/billing">Plan a quote <ArrowRight size={14}/></Link></div></article>})}</div>
   <Pagination hasPrevious={inventory.hasPrevious} busy={inventory.busy} next={inventory.next} more={inventory.more} first={inventory.first}/>
  </Panel>
 </div>;
}
export function MoneyAndQuotes(){
 const {business}=useAuth();
 return <MoneyAndQuotesWorkspace key={business?.id??"none"}/>;
}
type TokenWallet={balanceTokens:string;bookingRedemptionEnabled:boolean};
function AdvertiserTokenWallet({wallet,session}:{wallet:TokenWallet|null;session:{bmaAccountCode?:string;signupBmaCredits?:number;referralBmaCredits?:number}}){
 return <Panel title="Tokens and BMA credits">
   <p className="text-sm text-ink-muted">Admin-issued tokens are separate from your promotional BMA credits. {wallet?.bookingRedemptionEnabled?"Use operating tokens on an eligible quote.":"Booking redemption is not enabled."}</p>
   <dl className="mt-3 grid gap-3 sm:grid-cols-2">
     <div><dt className="text-sm">Admin-issued tokens</dt><dd className="font-semibold">{wallet?.balanceTokens??"Unavailable"}</dd></div>
     <div><dt className="text-sm">Signup BMA credits</dt><dd className="font-semibold">{session.signupBmaCredits??"Unavailable"}</dd></div>
     <div><dt className="text-sm">Referral BMA credits</dt><dd className="font-semibold">{session.referralBmaCredits??"Unavailable"}</dd></div>
     {session.bmaAccountCode&&<div className="sm:col-span-2"><dt className="text-sm">Your account ID and referral code</dt><dd className="break-all font-mono font-semibold">{session.bmaAccountCode}</dd></div>}
   </dl>
 </Panel>;
}
function MoneyAndQuotesWorkspace(){
 const {business,session}=useAuth();
 const campaigns=useCollection<Campaign>(business?"/campaigns?limit=100&businessId="+business.id:null);
 const screens=useCollection<Inventory>(business?"/inventory/screens?limit=100":null);
 const [wallet,setWallet]=React.useState<TokenWallet|null>(null);
 const [walletVersion,bumpWallet]=React.useReducer((n:number)=>n+1,0);
 const businessId=business?.id;
 React.useEffect(()=>{
  if(!businessId)return;
  const c=new AbortController();
  void api<TokenWallet>("/me/token-wallet/"+encodeURIComponent(businessId),{signal:c.signal})
   .then(row=>{if(!c.signal.aborted)setWallet(row);}).catch(()=>{if(!c.signal.aborted)setWallet(null);});
  return ()=>c.abort();
 },[businessId,walletVersion]);
 const [quoteCampaign,setQuoteCampaign]=React.useState("");
 const quotes=useCollection<Quote>(business?"/pricing/quotes?limit=12&businessId="+business.id+(quoteCampaign?"&campaignId="+quoteCampaign:""):null);
 const payments=useCollection<Payment>(business?"/payments?limit=50&businessId="+business.id:null);
 const [campaignId,setCampaignId]=React.useState("");
 const [selected,setSelected]=React.useState<string[]>([]);
 const [discount,setDiscount]=React.useState("");
 const [busy,setBusy]=React.useState(false),[error,setError]=React.useState(""),[success,setSuccess]=React.useState("");

 const chosen=campaigns.rows.find(c=>c.id===campaignId);
 async function quote(e:React.FormEvent){
  e.preventDefault();if(!business||!chosen||!selected.length)return;
  setBusy(true);setError("");setSuccess("");
  try{
   const result=await api<Quote>("/pricing/quotes",{method:"POST",csrfToken:session.csrfToken,
    idempotencyKey:newIdempotencyKey(),body:{
     businessId:business.id,campaignId:chosen.id,screenIds:selected,
     startDate:chosen.startDate,endDate:chosen.endDate,weekdays:chosen.weekdays,
     ...(discount.trim()?{discountCode:discount.trim().toUpperCase()}:{})
    }});
   setSuccess("Quote ready: "+money(result.totalPaise)+", valid until "+formatDate(result.expiresAt)+".");
   quotes.refresh();
  }catch(e){setError(message(e));}finally{setBusy(false);}
 }
 return <div className="space-y-5 bma-phase08">
  <section className="bma-media-hero"><div><span>BLINKMYAD / COMMERCIAL WORKSPACE</span><h2>Plan your investment.</h2><p>Review immutable quotations, pricing assumptions and payment attempts separately.</p></div><Image src="/images/blinkmyad/ad-formats/bike-rear.webp" width={768} height={256} alt="Illustrative advertising screen"/></section>
  {business&&<AdvertiserTokenWallet wallet={wallet} session={session}/>}
  {business&&<StudioBilling key={business.id} businessId={business.id}/>}
  {business&&<SlotPlanner businessId={business.id} campaigns={campaigns.rows} screens={screens.rows} csrfToken={session.csrfToken}/>}
  <Panel title="Request a quote">
   <Notice>A whole-screen-day quote prices one of your saved campaigns on the screens you choose, using current rates and tax. It doesn&apos;t reserve screens or charge you. If something needed for pricing is missing, the request is refused with the reason.</Notice>
   {!business?<Notice kind="warning">Register a business first.</Notice>:<form onSubmit={e=>void quote(e)} className="mt-5 space-y-4">
    <label className={label}>Campaign<select className={field} required value={campaignId} onChange={e=>setCampaignId(e.target.value)}>
     <option value="">Select a saved campaign</option>
     {campaigns.rows.map(c=><option key={c.id} value={c.id}>{c.title} ({c.status})</option>)}
    </select></label>
    {chosen&&<p className="text-xs text-ink-muted">Schedule: {chosen.startDate} to {chosen.endDate}; {chosen.weekdays.length} selected weekdays.</p>}
    <fieldset><legend className={label}>Choose screens</legend>
     <div className="mt-2 grid max-h-64 gap-2 overflow-y-auto rounded-xl border border-line p-3">
      {screens.rows.map(s=><label key={s.id} className="flex gap-3 rounded-lg p-2 text-sm hover:bg-paper">
       <input type="checkbox" checked={selected.includes(s.id)} onChange={e=>setSelected(x=>e.target.checked?[...x,s.id]:x.filter(i=>i!==s.id))}/>
       <span><strong>{s.placement.replaceAll("_"," ")}</strong> · {s.location}, {s.city}</span>
      </label>)}
      {!screens.rows.length&&<p className="text-sm text-ink-muted">No screens are available to quote yet.</p>}
     </div>
    </fieldset>
    <label className={label}>Discount code (optional)<input maxLength={40} value={discount} className={field} onChange={e=>setDiscount(e.target.value)}/></label>
    <button className={primary} disabled={busy||!campaignId||!selected.length}>{busy?"Requesting…":"Request a quote"}</button>
   </form>}
   {screens.error&&<Notice kind="error">{screens.error}</Notice>}
   {campaigns.error&&<Notice kind="error">{campaigns.error}</Notice>}
   {error&&<Notice kind="error">{error}</Notice>}{success&&<Notice kind="success">{success}</Notice>}
  </Panel>
  <Panel title="Your quotes" description="Issued quotations are not charges or confirmed bookings. Expiry status is checked when loaded or refreshed." action={<button className={secondary} onClick={quotes.refresh}>Refresh</button>}>
   <label className={label}>Filter quotations by campaign<select className={field} value={quoteCampaign} onChange={e=>setQuoteCampaign(e.target.value)}><option value="">All campaigns</option>{campaigns.rows.map(c=><option key={c.id} value={c.id}>{c.title}</option>)}</select></label>
   <CollectionNotice busy={quotes.busy} error={quotes.error} length={quotes.rows.length}/>
   <div className="bma-quote-grid">{quotes.rows.map(q=><article className="bma-quote-card" key={q.id}><div className="bma-quote-header"><span>QUOTATION</span><Tag name={q.expired===true?"expired":"issued"}/></div><h3>{q.campaignTitle??"Campaign quotation"}</h3><Link href={"/advertiser/campaigns/"+q.campaignId}>View campaign <ArrowRight size={13}/></Link><div className="bma-quote-amount"><span>Quoted total</span><strong>{money(q.totalPaise)}</strong></div><dl><div><dt>Tax included</dt><dd>{money(q.taxPaise)}</dd></div><div><dt>Selected screens</dt><dd>{q.screenIds.length}</dd></div><div><dt>Expires</dt><dd>{formatDate(q.expiresAt)}</dd></div></dl><p>Quote only · booking and payment tracked separately.</p>{wallet?.bookingRedemptionEnabled&&<TokenBooking quote={q} csrfToken={session.csrfToken} onBalanceChange={bumpWallet}/>}</article>)}</div>
   <Pagination hasPrevious={quotes.hasPrevious} busy={quotes.busy} next={quotes.next} more={quotes.more} first={quotes.first}/>
  </Panel>
  <Panel title="Payment attempts" action={<button className={secondary} onClick={payments.refresh}>Refresh</button>}>
   <CollectionNotice busy={payments.busy} error={payments.error} length={payments.rows.length}/>
   <div className="divide-y divide-line">{payments.rows.map(p=><div key={p.id} className="flex items-center justify-between gap-3 py-3 text-sm">
    <div><p className="font-bold">{money(p.amountPaise)}</p><p className="text-xs text-ink-muted">Payment order {p.orderId}</p></div>
    <Tag name={p.status??p.state??"unknown"}/>
   </div>)}</div>
   <Pagination hasPrevious={payments.hasPrevious} busy={payments.busy} next={payments.next} more={payments.more} first={payments.first}/>
   <Notice kind="warning">Online payment isn&apos;t available here yet. A payment only counts as paid once BlinkMyAd confirms it with the payment provider.</Notice>
  </Panel>
 </div>;
}
export function Reports(){
 const {business}=useAuth();
 const campaigns=useCollection<Campaign>(business?"/campaigns?limit=100&businessId="+business.id:null);
 const payments=useCollection<Payment>("/payments?limit=50");
 const counts=React.useMemo(()=>campaigns.rows.reduce<Record<string,number>>((acc,c)=>{acc[c.status]=(acc[c.status]??0)+1;return acc;},{}),[campaigns.rows]);
 function exportCsv(){
  // Only currently fetched account-scoped campaign rows. Never invent delivery estimates.
  const safe=(v:string)=>'"'+(/^[\s]*[=+@-]/.test(v)?"'"+v:v).replaceAll('"','""')+'"';
  const rows=[["Campaign","Status","Start","End","Revision"],...campaigns.rows.map(c=>[c.title,c.status,c.startDate,c.endDate,String(c.revision)])];
  const csv="\uFEFF"+rows.map(row=>row.map(safe).join(",")).join("\r\n")+"\r\n";
  const link=document.createElement("a"),url=URL.createObjectURL(new Blob([csv],{type:"text/csv;charset=utf-8"}));
  link.href=url;link.download="blinkmyad-advertiser-campaigns.csv";link.click();URL.revokeObjectURL(url);
 }
 return <div className="space-y-5">
  <Notice>These figures count your saved campaigns (up to 100). They don&apos;t estimate reach, impressions, revenue or settlements.</Notice>
  <Panel title="Campaigns by status" action={<button className={secondary} onClick={exportCsv} disabled={!campaigns.rows.length}>Download campaigns as CSV</button>}>
   <CollectionNotice busy={campaigns.busy} error={campaigns.error} length={campaigns.rows.length}/>
   <div className="grid gap-3 sm:grid-cols-3">
    {["draft","submitted","changes_requested","approved","rejected","cancelled"].map(x=><div key={x} className="rounded-lg border border-line p-4">
     <p className="text-xs font-semibold capitalize text-ink-muted">{x.replaceAll("_"," ")}</p>
     <p className="mt-2 text-2xl font-extrabold">{counts[x]??0}</p>
    </div>)}
   </div>
  </Panel>
  <Panel title="Payments">
   <CollectionNotice busy={payments.busy} error={payments.error} length={payments.rows.length}/>
   <p className="text-sm text-ink-muted">{payments.rows.length} recorded payment {payments.rows.length===1?"attempt":"attempts"}. Attempts are not confirmed revenue; only payments confirmed with the provider count.</p>
  </Panel>
 </div>;
}
export function AccountNotifications(){
 const {session}=useAuth();
 const notifications=useCollection<Notification>("/notifications?limit=50");
 const [busy,setBusy]=React.useState(""),[error,setError]=React.useState("");
 async function read(id:string){
  setBusy(id);setError("");
  try{await api("/notifications/"+id+"/read",{method:"POST",csrfToken:session.csrfToken,body:{}});notifications.refresh();}
  catch(e){setError(message(e));}finally{setBusy("");}
 }
 return <Panel title="Your notifications" action={<button className={secondary} onClick={notifications.refresh}>Refresh</button>}>
  <CollectionNotice busy={notifications.busy} error={notifications.error} length={notifications.rows.length}/>
  {error&&<Notice kind="error">{error}</Notice>}
  <div className="divide-y divide-line">{notifications.rows.map(n=><div key={n.id} className="py-4">
   <div className="flex flex-wrap items-start justify-between gap-3"><div>
    <p className="font-bold">{n.title}</p><p className="mt-1 text-sm text-ink-muted">{n.body}</p>
    <p className="mt-2 text-xs text-ink-subtle">{formatDate(n.createdAt)}</p></div>
    {n.readAt?<Tag name="read"/>:<button className={secondary} disabled={busy===n.id} onClick={()=>void read(n.id)}>Mark read</button>}
   </div>
  </div>)}</div><Pagination hasPrevious={notifications.hasPrevious} busy={notifications.busy} next={notifications.next} more={notifications.more} first={notifications.first}/>
 </Panel>;
}
export function AccountSupport(){
 const {business,session}=useAuth();
 const tickets=useCollection<Ticket>("/support/tickets?limit=50");
 const [subject,setSubject]=React.useState(""),[description,setDescription]=React.useState("");
 const [category,setCategory]=React.useState("GENERAL");
 const [selected,setSelected]=React.useState<string|null>(null);
 const [reply,setReply]=React.useState("");
 const [busy,setBusy]=React.useState(false),[error,setError]=React.useState(""),[success,setSuccess]=React.useState("");
 async function create(e:React.FormEvent){
  e.preventDefault();setBusy(true);setError("");setSuccess("");
  try{await api("/support/tickets",{method:"POST",csrfToken:session.csrfToken,
   idempotencyKey:newIdempotencyKey(),body:{category,subject:subject.trim(),description:description.trim(),
    ...(business?{businessId:business.id}:{})}});
   setSubject("");setDescription("");setSuccess("Support ticket submitted.");tickets.refresh();
  }catch(e){setError(message(e));}finally{setBusy(false);}
 }
 async function respond(e:React.FormEvent){
  e.preventDefault();if(!selected)return;setBusy(true);setError("");setSuccess("");
  try{await api("/support/tickets/"+selected+"/messages",{method:"POST",csrfToken:session.csrfToken,
   idempotencyKey:newIdempotencyKey(),body:{body:reply.trim(),visibility:"PUBLIC"}});
   setReply("");setSuccess("Message added to support ticket.");setSelected(null);tickets.refresh();
  }catch(e){setError(message(e));}finally{setBusy(false);}
 }
 return <div className="space-y-5">
  <Panel title="Contact support">
   <form className="max-w-2xl space-y-4" onSubmit={e=>void create(e)}>
    <label className={label}>Category<select className={field} value={category} onChange={e=>setCategory(e.target.value)}>
     <option value="GENERAL">General</option><option value="BILLING">Billing</option>
    </select></label>
    <label className={label}>Subject<input required minLength={5} maxLength={160} className={field} value={subject} onChange={e=>setSubject(e.target.value)}/></label>
    <label className={label}>Describe the issue<textarea required minLength={12} maxLength={2000} rows={4} className={field} value={description} onChange={e=>setDescription(e.target.value)}/></label>
    <button className={primary} disabled={busy}>Send to support</button>
   </form>
   {error&&<Notice kind="error">{error}</Notice>}{success&&<Notice kind="success">{success}</Notice>}
  </Panel>
  <Panel title="Your tickets" action={<button className={secondary} onClick={tickets.refresh}>Refresh</button>}>
   <CollectionNotice busy={tickets.busy} error={tickets.error} length={tickets.rows.length}/>
   <div className="divide-y divide-line">{tickets.rows.map(t=><div key={t.id} className="py-4">
    <div className="flex flex-wrap justify-between gap-3"><div><p className="font-bold">{t.subject}</p>
     <p className="mt-1 text-sm text-ink-muted">{t.description}</p></div><Tag name={t.status}/></div>
    <button className={secondary+" mt-3"} onClick={()=>setSelected(t.id)}>Reply to ticket</button>
    {selected===t.id&&<form onSubmit={e=>void respond(e)} className="mt-4 space-y-3">
     <label className={label}>Message<textarea required maxLength={2000} className={field} rows={3} value={reply} onChange={e=>setReply(e.target.value)}/></label>
     <button className={primary} disabled={busy||!reply.trim()}>Send message</button>
    </form>}
   </div>)}</div><Pagination hasPrevious={tickets.hasPrevious} busy={tickets.busy} next={tickets.next} more={tickets.more} first={tickets.first}/>
  </Panel>
 </div>;
}
