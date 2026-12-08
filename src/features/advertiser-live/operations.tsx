"use client";
import {advertiserSupportCategories,supportCategoryLabel,type AdvertiserSupportCategory} from "@/data/support-categories";
import {BmaAccountDetails,useBmaWallet} from "./bma-wallet";
import {AdvertiserPhonePilot} from "./phone-pilot";
import {BmaTransactionHistory} from "./bma-history";
import { StudioBilling } from "@/features/design-studio/studio-billing";
import * as React from "react";
import Image from "next/image";
import Link from "next/link";
import { LayoutGrid, List, Search, ArrowRight } from "lucide-react";
import {api,newIdempotencyKey} from "@/services/api-client";
import {checkScreenshot,prepareSupportScreenshot,ScreenshotPicker,SupportScreenshotLink,type ScreenshotDraft,type ScreenshotSummary} from "@/features/support/screenshots";
import {StatusTag,useAuth,useCollection,Panel,Notice,CollectionNotice,Pagination,field,label,primary,secondary,message,money,formatDate,
 type ScreenFormat,type Payment} from "./common";
import {advertiserPlacementCatalogue} from "./placement-catalogue";
import {AccountSecurity,BusinessTeam} from "./account-security";
import {AdvertiserProfilePhoto} from "./profile-avatar";
type Inventory={id:string;placement:string;locationId:string;location:string;city:string;zone:string;citySlug:string};
type UserProfile={id:string;displayName:string;email:string;city:string|null;roles:string[];status:string};
type Ticket={id:string;subject:string;description:string;status:string;category:string;businessId:string|null;createdAt:string;screenshot?:ScreenshotSummary|null};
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
  <nav aria-label="Settings sections" className="flex flex-wrap gap-2 rounded-xl border border-line bg-surface p-3">{[["Business profile","#company"],["Verification","#verification"],["Team","#team"],["Account security","#security"]].map(([title,href])=><a key={href} href={href} className={secondary}>{title}</a>)}</nav>
  <Panel title="Profile" description="Your personal account information.">
   <AdvertiserProfilePhoto csrfToken={session.csrfToken}/>
   <p className="text-sm text-ink-muted">Signed in as {profile?.email??"…"}</p>
   <form className="grid max-w-xl gap-4" onSubmit={e=>void saveProfile(e)}>
    <label className={label}>Display name<input required maxLength={100} className={field} value={display} onChange={e=>setDisplay(e.target.value)}/></label>
    <label className={label}>City<input maxLength={100} className={field} value={city} onChange={e=>setCity(e.target.value)}/></label>
    <button className={primary} disabled={busy||!profile}>Save profile</button>
   </form>
  </Panel>
  <div id="company" className="scroll-mt-24"><Panel title={business&&!newBusiness?"Business profile":"Register business"} description="The legal business name appears in your dashboard greeting." action={business&&<button type="button" className={secondary} onClick={()=>setNewBusiness(x=>!x)}>{newBusiness?"Cancel new business":"Add another business"}</button>}>
   <p className="text-sm text-ink-muted">{businesses.length} {businesses.length===1?"business":"businesses"} on this account. There is a limit to how many you can add.</p>
   <form className="grid gap-4 sm:grid-cols-2" onSubmit={e=>void saveBusiness(e)}>
    {(!business||newBusiness)&&<label className={label}>Unique business slug<input required minLength={2} maxLength={100}
      pattern="[a-z0-9]+(-[a-z0-9]+)*" className={field} value={slug} onChange={e=>setSlug(e.target.value.toLowerCase())}
      placeholder="my-business"/></label>}
    <label className={label}>Business display name<input required maxLength={160} className={field} value={brand} autoComplete="organization" onChange={e=>setBrand(e.target.value)}/></label>
    <label className={label}>Business city<input required={!business||newBusiness} maxLength={100} className={field} value={brandCity} onChange={e=>setBrandCity(e.target.value)}/></label>
    <label className={label}>Organization type<select aria-label="Organization type" className={field} value={organizationType} onChange={e=>setOrganizationType(e.target.value)}>
     <option value="">Not specified</option>{[["individual","Individual"],["proprietorship","Sole proprietorship"],["firm","Firm / partnership"],["company","Company"],["trust_society","Trust / society / association"],["government","Government organization"],["other","Other"]].map(([value,name])=><option key={value} value={value}>{name}</option>)}
    </select></label>
    <label className={label}>Legal business name (optional)<input maxLength={220} className={field} value={legal} onChange={e=>setLegal(e.target.value)}/></label>
    <label className={label}>Industry / business category<input maxLength={100} className={field} value={industry} onChange={e=>setIndustry(e.target.value)} placeholder="e.g. Retail"/></label>
    <label className={label}>Website (optional)<input type="url" maxLength={255} className={field} value={website} onChange={e=>setWebsite(e.target.value)} placeholder="https://example.com"/></label>
    <label className={label+" sm:col-span-2"}>Registered or billing address (optional)<textarea rows={2} maxLength={250} className={field} value={addressLine} onChange={e=>setAddressLine(e.target.value)}/></label>
    <label className={label}>Billing state<input maxLength={100} className={field} value={billingState} onChange={e=>setBillingState(e.target.value)}/></label>
    <label className={label}>PIN code<input inputMode="numeric" pattern="[1-9][0-9]{5}" maxLength={6} className={field} value={postalCode} onChange={e=>setPostalCode(e.target.value)} placeholder="6 digits"/></label>
    <p className="text-xs text-ink-muted sm:col-span-2">These are self-declared profile details, not verified KYC evidence. GST, PAN, Aadhaar and banking details are not collected by this form.</p>
    <button className={primary} disabled={busy}>{business&&!newBusiness?"Update selected business":"Register business"}</button>
   </form>
  </Panel></div>
  <BmaAccountDetails csrfToken={session.csrfToken}/>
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
export function Directory(){
 const [search,setSearch]=React.useState("");
 const [query,setQuery]=React.useState("");
 const [view,setView]=React.useState<"grid"|"list">("grid");
 const filters=query?"&q="+encodeURIComponent(query):"";
 const formats=useCollection<ScreenFormat>("/public/formats?limit=100");
 const bikeBagFormats=formats.rows.filter(format=>format.placement==="bike_rear");
 const inventory=useCollection<Inventory>("/inventory/screens?limit=12&placement=bike_rear"+filters);
 const bikeBagInventory=inventory.rows.filter(screen=>screen.placement==="bike_rear");
 const placementName=(id:string)=>advertiserPlacementCatalogue.find(x=>x.id===id)?.name??"Archived placement";
 return <div className="space-y-5 bma-market">
  <section className="bma-market-hero"><div><span>BLINKMYAD · CITY PILOT</span><h2>Explore our advertising formats.</h2><p>Compare placement concepts and published locations. Screen listings do not guarantee bookable capacity.</p><Link href="/advertiser/create-campaign">Request a quote <ArrowRight size={16}/></Link></div><Image src="/images/blinkmyad/ad-formats/bike-bag-portrait.webp" width={768} height={256} alt="Bike bag advertising concept"/></section>
  <section className="bma-market-formats" aria-label="Illustrated screen formats">{advertiserPlacementCatalogue.map(item=><article key={item.id} className="bma-market-card"><Image src={item.image} alt={item.name+" illustration"} width={768} height={256}/><div><span className="bma-market-chip">{item.status}</span><h3>{item.name}</h3><p>Concept imagery · actual installation and availability require confirmation.</p></div></article>)}</section>
  <section className="bma-market-filter">
   <form onSubmit={e=>{e.preventDefault();setQuery(search.trim());}} className="bma-market-search"><Search size={18}/><input aria-label="Search published locations or screens" value={search} onChange={e=>setSearch(e.target.value)} maxLength={100} placeholder="Search locations or areas"/><button className={primary}>Search</button></form>
   <button type="button" className={secondary} onClick={()=>{setSearch("");setQuery("");}}>Clear filters</button>
   <div className="bma-market-view" role="group" aria-label="Marketplace view">{(["grid","list"] as const).map(mode=><button key={mode} type="button" aria-pressed={view===mode} onClick={()=>setView(mode)} title={mode}>{mode==="grid"?<LayoutGrid size={16}/>:<List size={16}/>}<span>{mode}</span></button>)}</div>
  </section>
  <Panel title="Supported technical formats" description="Bike Bag is the only format currently available for campaign requests."><CollectionNotice busy={formats.busy} error={formats.error} length={bikeBagFormats.length}/><div className="grid gap-3 sm:grid-cols-2">{bikeBagFormats.map(f=><div className="bma-market-card" key={f.placement}><div><h3>{placementName(f.placement)}</h3><p>{f.description}</p></div></div>)}</div><Link href="/ad-formats" className={secondary}>Creative specifications</Link></Panel>
  <Panel title="Screen directory" description="Paired Bike Bag screens assigned to published areas. Listing is not booking availability.">
   <CollectionNotice busy={inventory.busy} error={inventory.error} length={bikeBagInventory.length} empty="No listed Bike Bag screens match your search."/>
   <div className={"bma-market-results "+(view==="grid"?"":"bma-market-list")}>{bikeBagInventory.map(s=>{const art=advertiserPlacementCatalogue.find(p=>p.id===s.placement);return <article key={s.id} className="bma-market-card">{art&&<Image src={art.image} alt="Placement illustration" width={768} height={256}/>}<div><span className="bma-market-chip">Listed · quote required</span><h3>{placementName(s.placement)}</h3><p>{s.location} · {s.zone}, {s.city}</p><Link href="/advertiser/create-campaign">Plan a quote <ArrowRight size={14}/></Link></div></article>})}</div>
   <Pagination hasPrevious={inventory.hasPrevious} busy={inventory.busy} next={inventory.next} more={inventory.more} first={inventory.first}/>
  </Panel>
 </div>;
}
export function MoneyAndQuotes(){
 const {business}=useAuth();
 return <MoneyAndQuotesWorkspace key={business?.id??"none"}/>;
}
type TokenWallet={availableFundsPaise?:string|null};
function AdvertiserTokenWallet({wallet}:{wallet:TokenWallet|null}){
 const bma=useBmaWallet();
 return <Panel title="Available balances">
  <dl className="grid gap-3 sm:grid-cols-2">
   <div className="rounded-xl border border-line p-4"><dt className="text-sm font-medium">Available Funds</dt><dd className="break-all text-2xl font-bold tabular-nums">{wallet?.availableFundsPaise!=null?money(wallet.availableFundsPaise):"—"}</dd><small className="text-ink-muted">{wallet?.availableFundsPaise!=null?"Admin-added funds for eligible bookings. Not withdrawable.":"Rupee balance unavailable."}</small></div>
   <div className="rounded-xl border border-line bg-blue-50/60 p-4"><dt className="text-sm font-medium">Available BMA</dt><dd className="break-all text-2xl font-bold tabular-nums">{bma?Number(bma.balance).toLocaleString("en-IN")+" BMA":"—"}</dd><p className="text-sm text-ink-muted">1 BMA = ₹1 toward eligible campaigns and approved Studio quotes. Separate from Available Funds; not withdrawable.</p></div>
  </dl>
  {bma?.accountId&&<p className="break-all text-sm">Your referral code: <code>{bma.accountId}</code></p>}
 </Panel>;
}
type CampaignBooking={id:string;campaignId:string;campaignTitle:string;tokens:string;bmaCredits:string;
 quoteTotalPaise:string;status:"confirmed"|"reversed";createdAt:string;reversedAt:string|null};

function MoneyAndQuotesWorkspace(){
 const {business}=useAuth();
 const [wallet,setWallet]=React.useState<TokenWallet|null>(null);
 const businessId=business?.id;
 React.useEffect(()=>{
  if(!businessId)return;
  const controller=new AbortController();
  void api<TokenWallet>("/me/token-wallet/"+encodeURIComponent(businessId),{signal:controller.signal})
   .then(row=>{if(!controller.signal.aborted)setWallet(row);}).catch(()=>{if(!controller.signal.aborted)setWallet(null);});
  return ()=>controller.abort();
 },[businessId]);
 const businessQuery=businessId?"?limit=25&businessId="+encodeURIComponent(businessId):null;
 const payments=useCollection<Payment>(businessQuery?"/payments"+businessQuery:null);
 const bookings=useCollection<CampaignBooking>(businessQuery?"/payments/campaign-bookings"+businessQuery:null);
 if(!businessId)return <div className="space-y-5"><AdvertiserTokenWallet wallet={null}/><BmaTransactionHistory/><Notice kind="warning">Select a business to see its rupee payments and booking receipts.</Notice></div>;
 return <div className="space-y-5 bma-phase08">
  <section className="bma-media-hero"><div><span>BLINKMYAD / BILLING HISTORY</span><h2>Payments, all in one place.</h2><p>Review campaign bookings, payment records, and Studio orders for this business. Complete checkout in the campaign or Design Studio itself.</p></div><Image src="/images/blinkmyad/ad-formats/bike-bag-portrait.webp" width={768} height={256} alt="Illustrative advertising screen"/></section>
  <AdvertiserTokenWallet wallet={wallet}/>
  <BmaTransactionHistory/>
  <AdvertiserPhonePilot view="billing"/>
  <Panel title="Campaign booking receipts" description="Confirmed token and BMA bookings, including any reversals." action={<button type="button" className={secondary} onClick={bookings.refresh}>Refresh bookings</button>}>
   <CollectionNotice busy={bookings.busy} error={bookings.error} length={bookings.rows.length} empty="No campaign booking receipts for this business yet."/>
   <div className="divide-y divide-line">{bookings.rows.map(r=><article key={r.id} className="flex flex-wrap items-center justify-between gap-3 py-4 text-sm">
    <div className="min-w-0"><Link href={"/advertiser/campaigns/"+r.campaignId} className="break-words font-bold text-signal hover:underline">{r.campaignTitle}</Link>
     <p className="text-ink-muted">{formatDate(r.createdAt)}{r.reversedAt?" · Reversed "+formatDate(r.reversedAt):""}</p>
     <p className="text-xs text-ink-muted">{r.tokens} operating tokens · {r.bmaCredits} BMA</p></div>
    <div className="flex items-center gap-3"><div><p className="font-semibold">{money(r.quoteTotalPaise)}</p><p className="text-xs text-ink-muted">Booking value</p></div><Tag name={r.status}/></div>
   </article>)}</div>
   <Pagination hasPrevious={bookings.hasPrevious} busy={bookings.busy} next={bookings.next} more={bookings.more} first={bookings.first}/>
  </Panel>
  <Panel title="Online payment records" description="Provider payment attempts and their verified status. A pending attempt is not a paid receipt." action={<button type="button" className={secondary} onClick={payments.refresh}>Refresh payments</button>}>
   <CollectionNotice busy={payments.busy} error={payments.error} length={payments.rows.length} empty="No online payment records for this business yet."/>
   <div className="divide-y divide-line">{payments.rows.map(p=><article key={p.id} className="flex flex-wrap items-center justify-between gap-3 py-4 text-sm">
    <div className="min-w-0">{p.campaignId&&p.campaignTitle&&<Link href={"/advertiser/campaigns/"+p.campaignId} className="break-words font-bold text-signal hover:underline">{p.campaignTitle}</Link>}
     <p className="font-bold">{money(p.amountPaise)}</p><p className="break-all text-xs text-ink-muted">Payment order {p.orderId}</p>
     {p.verifiedAt&&<p className="text-xs text-ink-muted">{formatDate(p.verifiedAt)}</p>}</div>
    <Tag name={p.status??p.state??"unknown"}/>
   </article>)}</div>
   <Pagination hasPrevious={payments.hasPrevious} busy={payments.busy} next={payments.next} more={payments.more} first={payments.first}/>
  </Panel>
  <StudioBilling businessId={businessId}/>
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
 const [file,setFile]=React.useState<File|null>(null),[progress,setProgress]=React.useState("");
 const attachment=React.useRef<{businessId:string;draft:ScreenshotDraft}|null>(null);
 const submission=React.useRef<{payload:string;key:string}|null>(null);
 const createInFlight=React.useRef(false);
 function chooseScreenshot(next:File|null){
  attachment.current=null;
  const invalid=next?checkScreenshot(next):null;
  setError(invalid??"");setFile(invalid?null:next);
 }
 const [category,setCategory]=React.useState<AdvertiserSupportCategory>("GENERAL");
 const [selected,setSelected]=React.useState<string|null>(null);
 const [reply,setReply]=React.useState("");
 const [busy,setBusy]=React.useState(false),[error,setError]=React.useState(""),[success,setSuccess]=React.useState("");
 async function create(e:React.FormEvent){
  e.preventDefault();if(busy||createInFlight.current)return;
  createInFlight.current=true;setBusy(true);setError("");setSuccess("");
  try{
   let screenshotId:string|undefined;
   if(file){
    if(!business)throw Error("Select a business before attaching a screenshot.");
    if(attachment.current?.draft.file!==file||attachment.current.businessId!==business.id)
     attachment.current={businessId:business.id,draft:{file}};
    screenshotId=await prepareSupportScreenshot(attachment.current.draft,business.id,session.csrfToken,setProgress);
   }
   const body={category,subject:subject.trim(),description:description.trim(),
    ...(business?{businessId:business.id}:{}),...(screenshotId?{screenshotId}:{})};
   const payload=JSON.stringify(body);
   if(submission.current?.payload!==payload)submission.current={payload,key:newIdempotencyKey()};
   setProgress("Sending ticket…");
   await api("/support/tickets",{method:"POST",csrfToken:session.csrfToken,idempotencyKey:submission.current.key,body});
   setSubject("");setDescription("");setFile(null);attachment.current=null;submission.current=null;
   setSuccess("Support ticket submitted.");tickets.refresh();
  }catch(e){setError(message(e));}finally{setProgress("");setBusy(false);createInFlight.current=false;}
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
    <label className={label}>Category<select className={field} value={category} onChange={e=>setCategory(e.target.value as AdvertiserSupportCategory)}>
     {advertiserSupportCategories.map(([id,caption])=><option key={id} value={id}>{caption}</option>)}
    </select></label>
    <label className={label}>Subject<input required minLength={5} maxLength={160} className={field} value={subject} onChange={e=>setSubject(e.target.value)}/></label>
    <label className={label}>Describe the issue<textarea required minLength={12} maxLength={2000} rows={4} className={field} value={description} onChange={e=>setDescription(e.target.value)}/></label>
    <ScreenshotPicker value={file} disabled={busy} onChange={chooseScreenshot}/>
    <button className={primary} disabled={busy}>Send to support</button>
    {progress&&<p role="status" className="text-sm text-ink-muted">{progress}</p>}
   </form>
   {error&&<Notice kind="error">{error}</Notice>}{success&&<Notice kind="success">{success}</Notice>}
  </Panel>
  <Panel title="Your tickets" action={<button className={secondary} onClick={tickets.refresh}>Refresh</button>}>
   <CollectionNotice busy={tickets.busy} error={tickets.error} length={tickets.rows.length}/>
   <div className="divide-y divide-line">{tickets.rows.map(t=><div key={t.id} className="py-4">
    <div className="flex flex-wrap justify-between gap-3"><div><p className="font-bold">{t.subject}</p>
     <p className="mt-1 text-xs font-medium text-ink-muted">{supportCategoryLabel(t.category)}</p>
     <p className="mt-1 text-sm text-ink-muted">{t.description}</p></div><Tag name={t.status}/></div>
    {t.screenshot&&<SupportScreenshotLink ticketId={t.id} screenshot={t.screenshot}/>}
    <button className={secondary+" mt-3"} onClick={()=>setSelected(t.id)}>Reply to ticket</button>
    {selected===t.id&&<form onSubmit={e=>void respond(e)} className="mt-4 space-y-3">
     <label className={label}>Message<textarea required maxLength={2000} className={field} rows={3} value={reply} onChange={e=>setReply(e.target.value)}/></label>
     <button className={primary} disabled={busy||!reply.trim()}>Send message</button>
    </form>}
   </div>)}</div><Pagination hasPrevious={tickets.hasPrevious} busy={tickets.busy} next={tickets.next} more={tickets.more} first={tickets.first}/>
  </Panel>
 </div>;
}
