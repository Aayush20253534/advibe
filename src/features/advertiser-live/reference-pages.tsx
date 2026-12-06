"use client";

import { pilotCity } from "@/config/brand";
import * as React from "react";
import Image from "next/image";
import Link from "next/link";
import {
  ArrowRight, BarChart3, CheckCircle2, ChevronRight,
  Clock3, FileImage, Layers3, MapPin, Megaphone, Pencil, Play,
  Search, Upload
} from "lucide-react";
import {DashboardGrid,DataTable,FilterBar,ImageCard,Kpi,PortalState,WithRail} from "./foundation";
import {
  useAuth,useCollection,formatDate,Notice,message,money,
  type Campaign,type Creative,type Site
} from "./common";

import {api} from "@/services/api-client";

const formats=[
 {id:"bike_rear",label:"Bike LED screens",src:"/images/blinkmyad/ad-formats/bike-rear.webp",desc:"Bike-mounted displays"},
 {id:"car_interior",label:"In-car screens",src:"/images/blinkmyad/ad-formats/car-interior.webp",desc:"Passenger facing"},
] as const;
function formatOf(placement:string|undefined){
 return formats.find(f=>f.id===placement);
}
function FormatPreview({placement}:{placement:string}){
 const format=formatOf(placement);
 return format?<Image src={format.src} width={180} height={100} alt={"Format illustration: "+format.label}/>:null;
}
function Status({value}:{value:string}){
 const labels:Record<string,string>={draft:"Draft",submitted:"In review",changes_requested:"Changes requested",approved:"Approved",rejected:"Rejected",cancelled:"Cancelled"};
 return <span className="bma-ref-status" data-status={value}>{labels[value]??value.replaceAll("_"," ")}</span>;
}
function QuickActions(){
 const links=[
  {href:"/advertiser/create-campaign",title:"Create new campaign",sub:"Plan your next campaign",icon:Megaphone},
  {href:"/advertiser/creatives",title:"Upload media",sub:"Prepare images or videos",icon:Upload},
  {href:"/advertiser/ad-formats",title:"Explore ad formats",sub:"Choose your placement",icon:Layers3},
  {href:"/advertiser/locations",title:"Explore locations",sub:"See published areas",icon:MapPin}
 ];
 return <div className="bma-ref-section bma-ref-quick-actions"><h2>Quick Actions</h2>
 {links.map(item=><Link key={item.href} className="bma-ref-quick-link" href={item.href}>
  <span><item.icon size={18} aria-hidden="true"/></span><span><strong>{item.title}</strong><small>{item.sub}</small></span>
  <ChevronRight size={14} aria-hidden="true"/></Link>)}</div>;
}
function CampaignRows({rows,creatives,extended=false}:{rows:Campaign[];creatives:Creative[];extended?:boolean}){
 return <DataTable label="Campaign records" columns={["Campaign","Format","Schedule",...(extended?["Planning budget","Preferred screens"]:[]),"Status","Actions"]}>
 {rows.map(row=>{
  const creative=row.creative??creatives.find(c=>c.id===row.creativeId);
  const format=formatOf(creative?.placement);
  return <tr key={row.id}>
   <td><div className="bma-ref-title-cell">{format&&<Image src={format.src} alt="" width={53} height={46} className="bma-ref-thumb"/>}
    <span><Link href={"/advertiser/campaigns/"+row.id}><strong>{row.title}</strong></Link><small>{creative?.title??"Creative not available"}</small></span></div></td>
   <td>{format?.label??(creative?.placement&&["auto_rear","auto_side","car_rear","helmet"].includes(creative.placement)?"Archived placement":"Not available")}</td>
   <td style={{whiteSpace:"nowrap"}}>{formatDate(row.startDate)}<small style={{display:"block",marginTop:3,color:"#8293a9"}}>to {formatDate(row.endDate)}</small></td>
   {extended&&<><td>{row.planning?.budgetPaise!=null?money(row.planning.budgetPaise):"Not set"}<small className="bma-campaign-note">Not spend</small></td><td>{row.planning?.screenIds?.length??0}<small className="bma-campaign-note">Not reserved</small></td></>}
   <td><Status value={row.status}/></td>
   <td><Link href={"/advertiser/campaigns/"+row.id} title={"View "+row.title}>{["draft","changes_requested"].includes(row.status)?<Pencil size={15} aria-hidden="true"/>:<ChevronRight size={16} aria-hidden="true"/>}<span className="sr-only">View campaign details for {row.title}</span></Link></td>
  </tr>;
 })}</DataTable>;
}
type DashboardSummary={
 businessId:string;asOf:string;timezone:string;
 metrics:{campaigns:number;inReview:number;approved:number;readyCreatives:number};
 statusCounts?:Record<string,number>;
 activity:{day:string;count:number}[];
 topFormats:{placement:string;count:number}[];
 recentCampaigns:(Campaign&{creative:Creative})[];
 recentCreatives:Creative[];
 coverage:{city:string;publishedLocations:number;zones:number};
};
function useDashboardSummary(businessId:string|undefined){
 const [revision,setRevision]=React.useState(0);
 const key=businessId?businessId+"|"+revision:"";
 const [response,setResponse]=React.useState<{key:string;data:DashboardSummary|null;error:string}>({key:"",data:null,error:""});
 React.useEffect(()=>{
  if(!businessId)return;
  const controller=new AbortController();let active=true;
  void api<DashboardSummary>("/reports/dashboard?businessId="+encodeURIComponent(businessId),{signal:controller.signal})
   .then(data=>{
    if(!data||data.businessId!==businessId||!data.metrics||!Array.isArray(data.activity)||!Array.isArray(data.recentCampaigns)||!Array.isArray(data.recentCreatives)||!Array.isArray(data.topFormats)||!data.coverage)throw Error("Dashboard data unavailable.");
    if(active)setResponse({key,data,error:""});
   }).catch(e=>{if(active)setResponse({key,data:null,error:message(e)});});
  return ()=>{active=false;controller.abort();};
 },[businessId,key]);
 const ready=!!key&&response.key===key;
 return {data:ready?response.data:null,busy:!!key&&!ready,error:ready?response.error:"",refresh:()=>setRevision(v=>v+1)};
}
function ActivityPlot({activity}:{activity:DashboardSummary["activity"]}){
 const [range,setRange]=React.useState(30);
 const days=activity.slice(-range);
 const max=Math.max(1,...days.map(d=>d.count));
 const total=days.reduce((sum,d)=>sum+d.count,0);
 const date=(day:string)=>new Date(day+"T00:00:00Z").toLocaleDateString("en-IN",{day:"numeric",month:"short",timeZone:"UTC"});
 return <section className="bma-ref-section bma-ref-performance">
  <div className="bma-ref-performance-head"><div><h2>Campaign activity</h2><p className="bma-phase04-muted">Campaigns created · IST</p></div>
   <div className="bma-ref-range-buttons" role="group" aria-label="Activity date range">{[7,30,90].map(day=>
    <button key={day} type="button" aria-pressed={range===day} onClick={()=>setRange(day)}>{day}D</button>
   )}</div></div>
  <div className="bma-phase04-chart-total"><strong>{total.toLocaleString("en-IN")}</strong><span>campaigns created in {range} days</span></div>
  <div className="bma-phase04-chart" role="img" aria-label={days.map(d=>date(d.day)+": "+d.count+" campaigns").join(", ")}>
   <svg viewBox="0 0 600 150" preserveAspectRatio="none" aria-hidden="true">
    {[0,1,2,3].map(i=><line key={i} x1="0" x2="600" y1={15+i*40} y2={15+i*40} stroke="#e4ecf6" strokeDasharray="3 4"/>)}
    {days.map((d,i)=><rect key={d.day} x={i*600/Math.max(1,days.length)+1} y={135-d.count/max*120} width={Math.max(1,600/Math.max(1,days.length)-2)} height={d.count/max*120} rx="2" fill="#2469ed"><title>{date(d.day)}: {d.count}</title></rect>)}
   </svg>
  </div>
  <div className="bma-ref-plot-caption"><span>{days[0]?date(days[0].day):"—"}</span><span>{days.length?date(days[days.length-1]!.day):"—"}</span></div>
  <p className="bma-ref-performance-note">Recorded campaign creation, not impressions or delivery. Actual audience reach, CTR and spend are not reported here.</p>
 </section>;
}
function TopFormats({items}:{items:DashboardSummary["topFormats"]}){
 const total=items.reduce((sum,x)=>sum+x.count,0);
 return <section className="bma-ref-section bma-phase04-top"><div className="bma-ref-section-head"><div><h2>Top ad formats</h2><p>By campaign count · all time</p></div><Link href="/advertiser/ad-formats">Explore <ArrowRight size={13}/></Link></div>
 {total===0?<PortalState kind="empty">No campaigns using supported placements yet.</PortalState>:items.map(item=>{
 const format=formatOf(item.placement);if(!format)return null;
 return <div className="bma-phase04-format" key={item.placement}>
  <Image src={format.src} width={96} height={32} alt=""/><div><strong>{format.label}</strong><span>{item.count} campaign{item.count===1?"":"s"}</span><div className="bma-phase04-meter"><i style={{width:100*item.count/total+"%"}}/></div></div><b>{Math.round(100*item.count/total)}%</b>
 </div>;
 })}
 <p className="bma-ref-performance-note">Supported formats only. Counts are not bookings or ad plays.</p>
 </section>;
}
export function ReferenceDashboard(){
 const {business}=useAuth();
 const summary=useDashboardSummary(business?.id);
 const data=summary.data;
 const sites=useCollection<Site>("/public/locations?citySlug=" + pilotCity.slug + "&limit=6");
 const value=(n:number|undefined)=>n===undefined?(summary.busy?"…":"—"):n.toLocaleString("en-IN");
 const missing=(label:string)=><PortalState kind={summary.busy?"loading":"unavailable"} action={summary.error&&<button type="button" className="underline" onClick={summary.refresh}>Retry</button>}>{summary.busy?"Loading "+label+"…":label+" unavailable."}</PortalState>;
 return <div className="space-y-4 bma-phase04">
  <section className="bma-phase04-welcome"><div><p>YOUR ADVERTISER WORKSPACE</p><h2>Welcome{business?", "+business.displayName:""}.</h2><span>Plan, review and manage your advertising activity.</span></div><div className="bma-phase04-date"><Clock3 size={17} aria-hidden="true"/>{data?new Date(data.asOf).toLocaleDateString("en-IN",{weekday:"long",day:"numeric",month:"long",year:"numeric",timeZone:"Asia/Kolkata"}):"Lucknow · IST"}</div></section>
  {summary.error&&<Notice kind="error">{summary.error} <button type="button" className="underline" onClick={summary.refresh}>Retry dashboard</button></Notice>}
  <DashboardGrid layout="metrics">
   <Kpi icon={Megaphone} label="Total campaigns" value={value(data?.metrics.campaigns)} sub="All campaign records"/>
   <Kpi icon={Clock3} tone="purple" label="In review" value={value(data?.metrics.inReview)} sub="Awaiting review"/>
   <Kpi icon={CheckCircle2} tone="green" label="Approved campaigns" value={value(data?.metrics.approved)} sub="Approved, not necessarily live"/>
   <Kpi icon={FileImage} tone="orange" label="Ready creatives" value={value(data?.metrics.readyCreatives)} sub="Approved, processed and supported"/>
  </DashboardGrid>
  <DashboardGrid layout="feature">
   <ImageCard priority alt="Illustrative motorcycle rear bag advertising display" src="/images/blinkmyad/ad-formats/bike-rear.webp">
    <span>FEATURED AD FORMAT · PILOT PRIORITY</span><h2>Bike bag advertising screens</h2><p>Explore a proposed mobile placement for local campaigns in Lucknow.</p>
    <Link href="/advertiser/ad-formats">Explore formats <ArrowRight size={16} aria-hidden="true"/></Link>
   </ImageCard>
   <QuickActions/>
  </DashboardGrid>
  <div className="bma-phase04-performance-grid">{data?<><ActivityPlot activity={data.activity}/><TopFormats items={data.topFormats}/></>:<section className="bma-ref-section">{missing("Campaign activity")}</section>}</div>
  <DashboardGrid layout="records">
   <section className="bma-ref-section"><div className="bma-ref-section-head"><div><h2>Recent Campaigns</h2><p>Six newest records for your business</p></div><Link href="/advertiser/campaigns">View all <ArrowRight size={13}/></Link></div>
    {!data?missing("Campaigns"):data.recentCampaigns.length?<CampaignRows rows={data.recentCampaigns} creatives={data.recentCampaigns.map(c=>c.creative)}/>:<PortalState kind="empty">No campaigns created yet. <Link href="/advertiser/create-campaign">Create your first campaign</Link>.</PortalState>}
   </section>
   <section className="bma-ref-section"><div className="bma-ref-section-head"><div><h2>Published Locations</h2><p>Lucknow catalogue coverage</p></div><Link href="/advertiser/locations">View all <ArrowRight size={13}/></Link></div>
    <div className="bma-phase04-coverage"><MapPin size={22} aria-hidden="true"/><div><strong>{value(data?.coverage.publishedLocations)}</strong><span>published locations</span></div><div><strong>{value(data?.coverage.zones)}</strong><span>published zones</span></div></div>
    <div className="bma-ref-mini-list">{sites.error?<PortalState kind="unavailable">Location preview unavailable.</PortalState>:sites.busy?<PortalState kind="loading">Loading areas…</PortalState>:sites.rows.length?sites.rows.map(site=><div key={site.id}><MapPin size={15} color="#0871f4"/><strong>{site.name}</strong><span>{site.city}</span></div>):<PortalState kind="empty">No published areas available.</PortalState>}</div>
    <p className="bma-ref-footnote" style={{padding:"0 15px 14px"}}>Public catalogue coverage, not verified screen availability.</p>
   </section>
   <section className="bma-ref-section"><div className="bma-ref-section-head"><div><h2>Creative library</h2><p>Four most recent creative records</p></div><Link href="/advertiser/creatives">View all <ArrowRight size={13}/></Link></div>
    {!data?missing("Media"):data.recentCreatives.length?<div className="bma-ref-media-grid">{data.recentCreatives.map(c=><Link key={c.id} href="/advertiser/creatives" className="bma-ref-media-card">
      <FormatPreview placement={c.placement}/><p>{c.title}</p><small className="bma-phase04-muted">{formatOf(c.placement)?"Format illustration":"Archived placement"}</small></Link>)}</div>:<PortalState kind="empty">No media records uploaded yet.</PortalState>}
   </section>
  </DashboardGrid>
  <section className="bma-ref-section bma-ref-studio-strip"><h2>Explore advertising formats <span style={{fontSize:11,fontWeight:400,color:"#526783"}}>· Concept artwork</span></h2>
   <div className="bma-ref-studio-items">{formats.map(f=><Link key={f.id} href="/advertiser/ad-formats"><Image src={f.src} width={768} height={256} alt={f.label}/><span>{f.label}</span></Link>)}</div>
  </section>
  <p className="bma-ref-footnote">Totals are server-side counts for {business?.displayName??"your selected business"}. Recent lists are limited previews. Illustrations are not customer artwork. No delivery or revenue is inferred from review status.</p>
 </div>;
}
const filters=[
 {id:"",label:"All"},{id:"approved",label:"Approved"},{id:"submitted",label:"In review"},
 {id:"draft",label:"Drafts"},{id:"changes_requested",label:"Changes requested"},
 {id:"rejected",label:"Rejected"},{id:"cancelled",label:"Cancelled"}
];
export function ReferenceCampaigns(){
 const {business}=useAuth();
 return <CampaignWorkspace key={business?.id??"none"}/>;
}
function CampaignWorkspace(){
 const {business}=useAuth();
 const [status,setStatus]=React.useState("");
 const [search,setSearch]=React.useState("");
 const [sort,setSort]=React.useState("newest");
 const [placement,setPlacement]=React.useState("");
 const [query,setQuery]=React.useState("");
 React.useEffect(()=>{const timer=setTimeout(()=>setQuery(search.trim()),250);return()=>clearTimeout(timer);},[search]);
 const path=business?"/campaigns?limit=20&businessId="+encodeURIComponent(business.id)+"&sort="+sort+(status?"&status="+status:"")+(placement?"&placement="+placement:"")+(query?"&q="+encodeURIComponent(query):""):null;
 const list=useCollection<Campaign>(path);
 const summary=useDashboardSummary(business?.id);
 const total=summary.data?.metrics.campaigns;
 const counts=summary.data?.statusCounts;
 const metric=(n:number|undefined)=>summary.busy?"…":n===undefined?"—":n.toLocaleString("en-IN");
 const visible=list.rows;
 const unavailable=!business||!!list.error;
 return <div className="space-y-4 bma-phase08">
  <WithRail label="Campaign tools" rail={<>
    <div className="bma-ref-stats-banner bma-campaign-insight"><BarChart3 size={25} color="#8fc5ff"/><p>BUSINESS OVERVIEW</p><h3>Make every campaign count.</h3><strong>{metric(total)}</strong><p>Campaigns across your selected business. Approval is not delivery.</p><Link href="/advertiser" className="bma-campaign-rail-link">View dashboard <ArrowRight size={14}/></Link></div>
    <QuickActions/>
    <div className="bma-ref-section bma-campaign-promo">
     <Image src="/images/blinkmyad/ad-formats/bike-rear.webp" alt="Illustrative bike advertising placement" width={768} height={256}/>
     <div><h3>Explore your next placement</h3><p>Compare proposed formats and published locations.</p><Link className="bma-ref-btn-light" href="/advertiser/ad-formats">Explore formats <ArrowRight size={14}/></Link></div>
    </div>
    <section className="bma-ref-section bma-campaign-support"><h3>Need help?</h3><p>Our team can help you plan and review campaigns.</p><Link className="bma-ref-btn-light" href="/advertiser/support">Contact support <ArrowRight size={13}/></Link></section>
  </>}>
  <DashboardGrid layout="metrics">
   <Kpi icon={Megaphone} label="Total campaigns" value={metric(total)} sub="All business records"/>
   <Kpi icon={Play} tone="green" label="Approved campaigns" value={metric(summary.data?.metrics.approved)} sub="Approved, not live"/>
   <Kpi icon={Clock3} tone="orange" label="In review" value={metric(summary.data?.metrics.inReview)} sub="Awaiting platform review"/>
   <Kpi icon={Layers3} tone="purple" label="Saved drafts" value={metric(counts?counts.draft??0:undefined)} sub="Not submitted"/>
  </DashboardGrid>
  {summary.error&&<Notice kind="error">Campaign totals unavailable. <button className="underline" onClick={summary.refresh}>Retry totals</button></Notice>}
  <section className="bma-ref-section bma-campaign-list-panel">
   <div className="bma-ref-section-head"><div><h2>Manage your campaigns</h2><p>Search, review and manage campaigns for {business?.displayName??"your selected business"}.</p></div><Link className="bma-ref-btn-light" href="/advertiser/create-campaign">New campaign <ArrowRight size={14}/></Link></div>
   <FilterBar label="Campaign filters"><Search size={17} color="#6e88ac"/>
    <input maxLength={100} aria-label="Search campaigns by name" placeholder="Search campaigns by name..." value={search} onChange={e=>setSearch(e.target.value)}/>
    <select aria-label="Filter campaign status" value={status} onChange={e=>setStatus(e.target.value)}>{filters.map(f=><option key={f.id} value={f.id}>{f.label}</option>)}</select>
    <select aria-label="Filter campaign format" value={placement} onChange={e=>setPlacement(e.target.value)}><option value="">All formats</option>{formats.map(f=><option key={f.id} value={f.id}>{f.label}</option>)}</select>
    <select aria-label="Sort campaigns" value={sort} onChange={e=>setSort(e.target.value)}><option value="newest">Newest first</option><option value="oldest">Oldest first</option></select>
    <button className="bma-ref-btn-light" type="button" onClick={()=>{setSearch("");setQuery("");setStatus("");setPlacement("");setSort("newest");}}>Clear</button>
   </FilterBar>
   <div role="group" className="bma-ref-tabs" aria-label="Campaign status tabs">{filters.map(f=><button type="button" key={f.id} aria-pressed={status===f.id} onClick={()=>setStatus(f.id)}>{f.label} ({metric(f.id?(counts?counts[f.id]??0:undefined):total)})</button>)}</div>
   {list.error&&<Notice kind="error">{list.error}</Notice>}
   {unavailable?<PortalState kind="unavailable" action={list.error&&<button type="button" className="underline" onClick={list.refresh}>Retry</button>}>Campaign records unavailable.</PortalState>:list.busy?<PortalState kind="loading">Loading campaign records…</PortalState>:visible.length?<CampaignRows rows={visible} creatives={[]} extended/>:<PortalState kind="empty">No campaigns match your filters. {!status&&!query&&!placement?<Link href="/advertiser/create-campaign">Create a campaign draft</Link>:"Change your search or filters."}</PortalState>}
   {!unavailable&&!list.busy&&<div className="bma-ref-pagination"><span>{visible.length} campaign{visible.length===1?"":"s"} on this page{list.next?" · more available":""}</span><div style={{display:"flex",gap:8}}><button type="button" disabled={!list.hasPrevious||list.busy} onClick={list.first}>First page</button><button type="button" disabled={!list.next||list.busy} onClick={list.more}>Next page</button></div></div>}
  </section>
  </WithRail>
  <p className="bma-ref-footnote">All-record counts are scoped to the selected business. Format artwork is illustrative; preferred screens and budgets are planning data, not booked inventory or actual spend.</p>
 </div>;
}
