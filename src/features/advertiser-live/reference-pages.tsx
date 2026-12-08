"use client";
import dynamic from "next/dynamic";
import {useQuery} from "@tanstack/react-query";
import {workspaceReads} from "./workspace-query";
import {deliveredSpendPaise,formatSpendRupees} from "./delivered-spend";
import {CampaignCreativeThumbnail} from "./campaign-creative-thumbnail";
import {PilotMap} from "@/components/landing/pilot-map";

import * as React from "react";
import Image from "next/image";
import Link from "next/link";
import {
  ArrowRight, BarChart3, CalendarDays, ChevronRight, Coins, Eye, Users, Headphones,
  Clock3, IndianRupee, Layers3, MapPin, Megaphone, Pencil, Play,
  Search, Upload
} from "lucide-react";
import {DashboardGrid,DataTable,FilterBar,ImageCard,Kpi,PortalState,WithRail} from "./foundation";
import {
  useAuth,useCollection,formatDate,Notice,message,money,
  type Campaign,type Creative,type Site
} from "./common";

import {api,apiPage,ApiError} from "@/services/api-client";
import "./workspace-reference.css";

const CampaignDeliveryMap=dynamic(()=>import("./campaign-delivery-map").then(mod=>mod.CampaignDeliveryMap),{
 loading:()=> <p role="status" className="bma-work-notice">Loading delivery map…</p>,
});

const formats=[
 {id:"bike_rear",label:"Bike LED screens",src:"/images/blinkmyad/ad-formats/bike-bag-portrait.webp",desc:"Bike-mounted displays"},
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
 const labels:Record<string,string>={draft:"Draft",processing:"Processing",submitted:"In review",changes_requested:"Changes requested",approved:"Approved",running:"Running",completed:"Completed",rejected:"Rejected",cancelled:"Cancelled"};
 return <span className="bma-ref-status" data-status={value}>{labels[value]??value.replaceAll("_"," ")}</span>;
}
function QuickActions({campaigns=false}:{campaigns?:boolean}){
 const create={href:"/advertiser/create-campaign",title:"Create new campaign",sub:"Plan your next campaign",icon:Megaphone};
 const reports={href:"/advertiser/reports",title:"View reports",sub:"Review campaign activity",icon:BarChart3};
 const studio={href:"/advertiser/design-studio",title:"Design in Studio",sub:"Preview branded products",icon:Pencil};
 const links=campaigns?[create,{href:"/advertiser/ad-formats",title:"View ad formats",sub:"Compare published formats",icon:Layers3},reports,studio]:[
  create,
  {href:"/advertiser/creatives",title:"Upload media",sub:"Prepare images or videos",icon:Upload},
  studio,reports
 ];
 return <div className="bma-ref-section bma-ref-quick-actions"><h2>Quick Actions</h2>
 {links.map(item=><Link key={item.href} className="bma-ref-quick-link" href={item.href}>
  <span><item.icon size={18} aria-hidden="true"/></span><span><strong>{item.title}</strong><small>{item.sub}</small></span>
  <ChevronRight size={14} aria-hidden="true"/></Link>)}</div>;
}
const deliveryClock=new Intl.DateTimeFormat("en-IN",{dateStyle:"medium",timeStyle:"short",timeZone:"Asia/Kolkata"});
function CampaignRows({rows,creatives,extended=false,onDeliveryMap}:{rows:Campaign[];creatives:Creative[];extended?:boolean;onDeliveryMap?:(row:Campaign)=>void}){
 return <DataTable label="Campaign records" columns={extended?["Campaign details","Status","Format","Delivery area","Booked slots","Plays & airtime","Spend & payment","Campaign dates","Actions"]:["Campaign name","Format","Duration","Status","Actions"]}>
 {rows.map(row=>{
  const creative=row.creative??creatives.find(c=>c.id===row.creativeId);
  const format=formatOf(creative?.placement??(row.planning?.slotSelection?"bike_rear":undefined));
  const formatLabel=format?.label??(creative?.placement?"Archived placement":"Not available");
  const href="/advertiser/campaigns/"+row.id;
  const delivery=row.delivery;
  const lastPlayed=delivery?.lastPlayedAt?Date.parse(delivery.lastPlayedAt):NaN;
  const statusCell=<td>{row.bmaReview?.stage==="processing"?<><Status value="processing"/><small className="bma-campaign-note">Awaiting admin review</small></>:row.bmaReview?.stage==="approved_waiting_for_screens"?<><Status value="approved"/><small className="bma-campaign-note">Waiting to run on screens</small></>:<Status value={row.bmaReview?.stage??row.status}/>}</td>;
  return <tr key={row.id}>
   <td><div className="bma-ref-title-cell"><span className="bma-work-thumb"><CampaignCreativeThumbnail assetId={row.planning?.pendingMediaAssetId??creative?.mediaAssetId}/></span>
    <span><Link href={href}><strong>{row.title}</strong></Link><small>{creative?.title??(row.planning?.pendingMediaAssetId?(delivery?.approved?"Approved campaign video":"Private upload · awaiting review"):row.status==="draft"?"Creative not added yet":"Creative not available")}</small>{extended&&<small>Created {formatDate(row.createdAt)}</small>}</span></div></td>
   {extended&&statusCell}
   <td><span className="bma-work-cell-icon"><Layers3 size={14} aria-hidden="true"/>{formatLabel}</span>
    {extended&&<small className="bma-campaign-note">{delivery?"Paired screen delivery":row.planning?.screenIds?.length?row.planning.screenIds.length+" preferred · not reserved":"Not reserved"}</small>}</td>
   {extended&&<>
    <td>{delivery?<><strong>{delivery.areaName}</strong><small className="bma-campaign-note">{delivery.cityName}</small></>:<span aria-label="No booked delivery area">—</span>}</td>
    <td>{delivery?<><strong>{delivery.completedSlots.toLocaleString("en-IN")} / {delivery.bookedSlots.toLocaleString("en-IN")} completed</strong><small className="bma-campaign-note">{delivery.durationSeconds}s per slot · {(delivery.airtimeMs/(delivery.durationSeconds*1000)).toLocaleString("en-IN",{maximumFractionDigits:2})} slots used</small></>:<span aria-label="No slots booked">—</span>}</td>
    <td>{delivery?<><strong>{delivery.confirmedPlays.toLocaleString("en-IN")} confirmed</strong><small className="bma-campaign-note">{(delivery.airtimeMs/1000).toLocaleString("en-IN",{maximumFractionDigits:1})}s credited · {(delivery.bookedSlots*delivery.durationSeconds).toLocaleString("en-IN")}s booked</small>{Number.isFinite(lastPlayed)&&<small className="bma-campaign-note">Last play: {deliveryClock.format(lastPlayed)} IST</small>}</>:<span aria-label="No confirmed playback">—</span>}</td>
    <td>{delivery?<><strong>{formatSpendRupees(deliveredSpendPaise(delivery))}</strong><small className="bma-campaign-note">Delivered spend</small>
      <small className="bma-campaign-note">Paid upfront via BMA: {formatSpendRupees(/^\d+$/.test(delivery.paidBma)?BigInt(delivery.paidBma)*BigInt(100):null)}</small>
    </>:<><strong>{row.planning?.budgetPaise!=null?money(row.planning.budgetPaise):"Not set"}</strong><small className="bma-campaign-note">Estimate, not spend</small></>}</td>
   </>}
   <td><span className="bma-work-cell-icon"><CalendarDays size={13} aria-hidden="true"/>{formatDate(row.startDate)}</span><small className="bma-campaign-note">to {formatDate(row.endDate)}</small></td>
   {!extended&&statusCell}
   <td>{row.status==="draft"&&row.planning?.slotSelection&&!row.bmaReview?
     <Link className="bma-ref-btn-light whitespace-nowrap" href={"/advertiser/create-campaign?draft="+encodeURIComponent(row.id)} aria-label={"Resume draft "+row.title}><span>Resume draft</span><ArrowRight className="shrink-0" size={14} aria-hidden="true"/></Link>:
     <div className="bma-delivery-row-actions">
      <Link className="bma-work-row-action" href={href} title={"View "+row.title}><Eye size={15} aria-hidden="true"/><span className="sr-only">View campaign details for {row.title}</span></Link>
      {onDeliveryMap&&((row.status==="approved"&&!row.bmaReview)||row.bmaReview?.stage==="running"||row.bmaReview?.stage==="completed")&&<button type="button" className="bma-work-row-action" aria-haspopup="dialog" aria-label={"View delivery map for "+row.title} title="View delivery map" onClick={()=>onDeliveryMap(row)}>
       <MapPin size={15} aria-hidden="true"/>
      </button>}
     </div>}</td>
  </tr>;
 })}</DataTable>;
}
type DashboardSummary={
 businessId:string;asOf:string;timezone:string;
 metrics:{campaigns:number;inReview:number;approved:number;readyCreatives:number;potentialReach?:{min:number;max:number}|null;totalSpendPaise?:string|null;bmaDeliveredSpendPaise?:string|null;activeLocations?:number|null};
 statusCounts?:Record<string,number>;
 activity:{day:string;count:number}[];
 topFormats:{placement:string;count:number}[];
 recentCampaigns:(Campaign&{creative:Creative|null})[];
 recentCreatives:Creative[];
 coverage:{city:string|null;publishedLocations:number;zones:number}|null;
 unavailable?:("spend"|"coverage"|"deliveredSpend")[];
};
function useDashboardSummary(businessId:string|undefined){
 const query=useQuery({queryKey:[...workspaceReads,businessId,"dashboard"],enabled:!!businessId,
  queryFn:async({signal})=>{
   const data=await api<DashboardSummary>("/reports/dashboard?businessId="+encodeURIComponent(businessId!),{signal});
   if(!data||data.businessId!==businessId||!data.metrics||!Array.isArray(data.activity)||!Array.isArray(data.recentCampaigns)||!Array.isArray(data.recentCreatives)||!Array.isArray(data.topFormats)||!("coverage" in data))throw Error("Dashboard data unavailable.");
   return data;
  }});
 return {data:query.isError?null:query.data??null,busy:query.isLoading,error:query.error?message(query.error):"",
  requestId:query.error instanceof ApiError?query.error.requestId:undefined,refresh:()=>void query.refetch()};
}
function ActivityPlot({activity}:{activity:DashboardSummary["activity"]}){
 const [range,setRange]=React.useState(30);
 const days=activity.slice(-range);
 const max=Math.max(1,...days.map(d=>d.count));
 const fillId=React.useId();
 const points=days.map((d,i)=>[i*600/Math.max(1,days.length-1),135-d.count/max*116].join(",")).join(" ");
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
    <defs><linearGradient id={fillId} x2="0" y2="1"><stop stopColor="#2386fa" stopOpacity=".3"/><stop offset="100%" stopColor="#2386fa" stopOpacity=".02"/></linearGradient></defs>
    {[0,1,2,3].map(i=><line key={i} x1="0" x2="600" y1={15+i*40} y2={15+i*40} stroke="#e4ecf6" strokeDasharray="3 4"/>)}
    {days.length>1&&<><polygon points={`0,135 ${points} 600,135`} fill={`url(#${fillId})`}/><polyline points={points} fill="none" stroke="#1767e7" strokeWidth="2.5" vectorEffect="non-scaling-stroke" strokeLinejoin="round"/></>}
   </svg>
  </div>
  <div className="bma-ref-plot-caption"><span>{days[0]?date(days[0].day):"—"}</span><span>{days.length?date(days[days.length-1]!.day):"—"}</span></div>
  <p className="bma-ref-performance-note">Recorded campaign creation, not impressions or delivery. This chart does not report audience reach, CTR or spend.</p>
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
 const sites=useCollection<Site>("/public/locations?limit=6");
 const bmaSpendPaise=data?.metrics.bmaDeliveredSpendPaise;
 const value=(n:number|undefined)=>n===undefined?(summary.busy?"…":"—"):n.toLocaleString("en-IN");
 const missing=(label:string)=><PortalState kind={summary.busy?"loading":"unavailable"} action={summary.error&&<button type="button" className="underline" onClick={summary.refresh}>Retry</button>}>{summary.busy?"Loading "+label+"…":label+" unavailable."}</PortalState>;
 return <div className="bma-phase04 bma-work-dashboard">
  {summary.error&&<div className="bma-work-notice"><Notice kind="error">{summary.error} <button type="button" className="underline" onClick={summary.refresh}>Retry dashboard</button>{summary.requestId&&<small className="mt-1 block break-all">Support reference: {summary.requestId}</small>}</Notice></div>}
  {!!data?.unavailable?.length&&<div className="bma-work-notice"><Notice kind="warning">Some dashboard totals are temporarily unavailable. Campaign records are still current. <button type="button" className="underline" onClick={summary.refresh}>Retry dashboard</button></Notice></div>}
  <div className="bma-work-dash-metrics">
  <DashboardGrid layout="metrics">
   <Kpi loading={summary.busy} icon={Megaphone} label="Total campaigns" value={value(data?.metrics.campaigns)} sub="All campaign records"/>
   <Kpi loading={summary.busy} icon={Users} tone="purple" label="Potential reach"
    value={data?.metrics.potentialReach?value(data.metrics.potentialReach.min)+"–"+value(data.metrics.potentialReach.max):value(undefined)}
    sub={data?.metrics.potentialReach?"Population and airtime model · not measured viewers":"Needs playback in an area with population data"}/>
   <Kpi loading={summary.busy} icon={IndianRupee} tone="green" label="Non-BMA spend" value={typeof data?.metrics.totalSpendPaise==="string"?money(data.metrics.totalSpendPaise):value(undefined)} sub="Campaign bookings, net of refunds"/>
   <Kpi loading={summary.busy} icon={MapPin} tone="orange" label="Active Locations" value={value(data?.metrics.activeLocations??undefined)} sub="Pilot locations with a paired screen"/>
   <Kpi loading={summary.busy} icon={Coins} tone="green" label="BMA delivered spend"
    value={bmaSpendPaise&&/^\d+$/.test(bmaSpendPaise)?formatSpendRupees(BigInt(bmaSpendPaise)):value(undefined)}
    sub="Confirmed playback · ₹1 per BMA"/>
  </DashboardGrid></div>
  <div className="bma-work-dash-feature">
  <DashboardGrid layout="feature">
   <ImageCard priority alt="Illustrative motorcycle rear bag advertising display" src="/images/blinkmyad/workspace/bike-feature.webp">
    <span>FEATURED AD FORMAT</span><h2>Bike-mounted LED screens</h2><p>High visibility. Mobile reach. Explore a placement designed for local campaigns.</p>
    <Link href="/advertiser/ad-formats">Explore formats <ArrowRight size={16} aria-hidden="true"/></Link>
   </ImageCard>
   <QuickActions/>
  </DashboardGrid></div>
  <aside className="bma-phase04-performance-grid bma-work-dash-activity" aria-label="Campaign activity and formats">{data?<><ActivityPlot activity={data.activity}/><TopFormats items={data.topFormats}/></>:<section className="bma-ref-section">{missing("Campaign activity")}</section>}</aside>
  <div className="bma-work-dash-records">
   <section className="bma-ref-section"><div className="bma-ref-section-head"><div><h2>Recent Campaigns</h2><p>Six newest records for your business</p></div><Link href="/advertiser/campaigns">View all <ArrowRight size={13}/></Link></div>
    {!data?missing("Campaigns"):data.recentCampaigns.length?<CampaignRows rows={data.recentCampaigns} creatives={data.recentCampaigns.flatMap(c=>c.creative?[c.creative]:[])}/>:<PortalState kind="empty">No campaigns created yet. <Link href="/advertiser/create-campaign">Create your first campaign</Link>.</PortalState>}
   </section>
   <section className="bma-ref-section"><div className="bma-ref-section-head"><div><h2>Published Locations</h2><p>Pilot catalogue coverage</p></div></div>
    <div className="bma-phase04-coverage"><MapPin size={22} aria-hidden="true"/><div><strong>{value(data?.coverage?.publishedLocations)}</strong><span>published locations</span></div><div><strong>{value(data?.coverage?.zones)}</strong><span>published zones</span></div></div>
    <div className="bma-work-location-view"><PilotMap/><div className="bma-ref-mini-list">{sites.error?<PortalState kind="unavailable">Location preview unavailable.</PortalState>:sites.busy?<PortalState kind="loading">Loading areas…</PortalState>:sites.rows.length?sites.rows.map(site=><div key={site.id}><MapPin size={15} color="#0871f4"/><strong>{site.name}</strong><span>{site.city}</span></div>):<PortalState kind="empty">No published areas available.</PortalState>}</div></div>
    <p className="bma-ref-footnote" style={{padding:"0 15px 14px"}}>Public catalogue coverage, not verified screen availability.</p>
   </section>
   <section className="bma-ref-section"><div className="bma-ref-section-head"><div><h2>Media uploads</h2><p>Recent creative records</p></div><Link href="/advertiser/creatives">View all <ArrowRight size={13}/></Link></div>
    {!data?missing("Media"):data.recentCreatives.length?<div className="bma-ref-media-grid">{data.recentCreatives.map(c=><Link key={c.id} href="/advertiser/creatives" className="bma-ref-media-card">
      <FormatPreview placement={c.placement}/><p>{c.title}</p><small className="bma-phase04-muted">{formatOf(c.placement)?"Format illustration":"Archived placement"}</small></Link>)}</div>:<PortalState kind="empty">No media records uploaded yet.</PortalState>}
   </section>
  </div>
  <section className="bma-ref-section bma-ref-studio-strip bma-work-dash-studio">
   <div className="bma-work-studio-head"><h2>Design Studio <span>· Create branded product previews</span></h2><Link className="bma-ref-btn-primary" href="/advertiser/design-studio">Go to Design Studio <ArrowRight size={14} aria-hidden="true"/></Link></div>
   <div className="bma-ref-studio-items">{[["water","Water bottles"],["cups","Paper cups"],["napkins","Napkins"],["shirts","T-shirts"],["cartons","Cartons"],["sugar","Sugar sachets"]].map(([id,label])=><Link key={id} href="/advertiser/design-studio"><Image src={`/images/blinkmyad/workspace/${id}.webp`} width={160} height={100} alt=""/><span>{label}</span></Link>)}</div>
  </section>
  <p className="bma-ref-footnote">Campaign and spending totals are for {business?.displayName??"your selected business"}. Recent lists are limited previews. Illustrations are not customer artwork. No delivery or revenue is inferred from review status.</p>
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
type CampaignSummary={businessId:string;total:number;statusCounts:Record<string,number>};
function useCampaignSummary(businessId:string|undefined){
 const query=useQuery({queryKey:[...workspaceReads,businessId,"campaign-summary"],enabled:!!businessId,
  queryFn:async({signal})=>{
   const data=await api<CampaignSummary>("/reports/campaign-summary?businessId="+encodeURIComponent(businessId!),{signal});
   if(data?.businessId!==businessId||!Number.isSafeInteger(data.total)||data.total<0||!data.statusCounts||Array.isArray(data.statusCounts))
    throw Error("Campaign totals unavailable.");
   return data;
  }});
 return {data:query.isError?undefined:query.data,busy:query.isLoading,error:query.error?message(query.error):undefined,retry:()=>void query.refetch()};
}

function useCampaignPage(businessId:string|undefined,path:string|null){
 const [page,setPage]=React.useState<{path:string|null;cursor:string|null}>({path:null,cursor:null});
 const cursor=page.path===path?page.cursor:null;
 const query=useQuery<Awaited<ReturnType<typeof apiPage<Campaign>>>>({queryKey:[...workspaceReads,businessId,"campaign-list",path,cursor],enabled:!!path,
  refetchInterval:({state})=>state.data?.data.some(row=>row.bmaReview?.stage==="running"||row.bmaReview?.stage==="approved_waiting_for_screens")?15000:false,
  refetchIntervalInBackground:false,
  queryFn:async({signal})=>{
   const result=await apiPage<Campaign>(path!+(cursor?"&cursor="+encodeURIComponent(cursor):""),signal);
   if(result.data.some(row=>row.ownerBusinessId!==businessId))throw Error("Campaign records unavailable.");
   return result;
  }});
 const data=query.isError?undefined:query.data;
 const next=data?.meta.nextCursor??null;
 return {rows:data?.data??[],next,hasPrevious:!!cursor,busy:query.isLoading,error:query.error?message(query.error):"",
  refresh:()=>void query.refetch(),first:()=>setPage({path,cursor:null}),
  more:()=>{if(next)setPage({path,cursor:next});}};
}

function CampaignWorkspace(){
 const {business}=useAuth();
 const [mapCampaign,setMapCampaign]=React.useState<Campaign|null>(null);
 const [status,setStatus]=React.useState("");
 const [search,setSearch]=React.useState("");
 const [sort,setSort]=React.useState("newest");
 const [placement,setPlacement]=React.useState("");
 const [query,setQuery]=React.useState("");
 React.useEffect(()=>{const timer=setTimeout(()=>setQuery(search.trim()),250);return()=>clearTimeout(timer);},[search]);
 const path=business?"/campaigns?limit=6&businessId="+encodeURIComponent(business.id)+"&sort="+sort+(status?"&status="+status:"")+(placement?"&placement="+placement:"")+(query?"&q="+encodeURIComponent(query):""):null;
 const list=useCampaignPage(business?.id,path);
 const summary=useCampaignSummary(business?.id);
 const total=summary.data?.total;
 const counts=summary.data?.statusCounts;
 const metric=(n:number|undefined)=>summary.busy?"…":n===undefined?"—":n.toLocaleString("en-IN");
 const visible=list.rows;
 const pendingSearch=search.trim()!==query;
 const loading=Boolean(business&&(list.busy||pendingSearch));
 const filtering=Boolean(status||query||placement);
 const clearFilters=()=>{setSearch("");setQuery("");setStatus("");setPlacement("");setSort("newest");list.first();};
 return <div className="bma-phase08 bma-work-campaigns">
  {mapCampaign&&mapCampaign.ownerBusinessId===business?.id&&<CampaignDeliveryMap key={mapCampaign.id} id={mapCampaign.id} title={mapCampaign.title} onClose={()=>setMapCampaign(null)}/>}
  <WithRail label="Campaign tools" rail={<>
    <div className="bma-ref-stats-banner bma-campaign-insight"><BarChart3 size={25} color="#8fc5ff"/><p>BUSINESS OVERVIEW</p><h3>Make every campaign count.</h3><strong>{metric(total)}</strong><p>Campaigns across your selected business. Approval is not delivery.</p><Link href="/advertiser" className="bma-campaign-rail-link">View dashboard <ArrowRight size={14}/></Link></div>
    <QuickActions campaigns/>
    <div className="bma-ref-section bma-campaign-promo">
     <Image src="/images/blinkmyad/homepage/formats/billboard.webp" alt="Illustrative outdoor advertising placement" width={768} height={350}/>
     <div><h3>Explore your next placement</h3><p>Compare proposed formats and published locations.</p><Link className="bma-ref-btn-light" href="/advertiser/ad-formats">Explore formats <ArrowRight size={14}/></Link></div>
    </div>
    <section className="bma-ref-section bma-campaign-support"><Headphones size={21} aria-hidden="true"/><h3>Need help?</h3><p>Our team can help you plan and review campaigns.</p><Link className="bma-ref-btn-light" href="/advertiser/support">Contact support <ArrowRight size={13}/></Link></section>
  </>}>
  <DashboardGrid layout="metrics">
   <Kpi loading={summary.busy} icon={Megaphone} label="Total campaigns" value={metric(total)} sub="All business records"/>
   <Kpi loading={summary.busy} icon={Play} tone="green" label="Approved campaigns" value={metric(counts?counts.approved??0:undefined)} sub="Approved or delivering"/>
   <Kpi loading={summary.busy} icon={Clock3} tone="orange" label="In review" value={metric(counts?counts.submitted??0:undefined)} sub="Awaiting platform review"/>
   <Kpi loading={summary.busy} icon={Layers3} tone="purple" label="Saved drafts" value={metric(counts?counts.draft??0:undefined)} sub="Not submitted"/>
  </DashboardGrid>
  {summary.error&&<Notice kind="error">Campaign totals unavailable. <button type="button" className="underline" onClick={summary.retry}>Retry totals</button></Notice>}
  <section className="bma-ref-section bma-campaign-list-panel">
   <h2 className="sr-only">Manage your campaigns</h2>
   <FilterBar label="Campaign filters"><label className="bma-work-search"><Search size={17} aria-hidden="true"/>
    <input maxLength={100} aria-label="Search campaigns by name" placeholder="Search campaigns by name..." value={search} onChange={e=>setSearch(e.target.value)}/></label>
    <select aria-label="Filter campaign status" value={status} onChange={e=>setStatus(e.target.value)}>{filters.map(f=><option key={f.id} value={f.id}>{f.id?f.label:"All statuses"}</option>)}</select>
    <select aria-label="Filter campaign format" value={placement} onChange={e=>setPlacement(e.target.value)}><option value="">All formats</option>{formats.map(f=><option key={f.id} value={f.id}>{f.id?f.label:"All statuses"}</option>)}</select>
    <select aria-label="Sort campaigns" value={sort} onChange={e=>setSort(e.target.value)}><option value="newest">Newest first</option><option value="oldest">Oldest first</option></select>
    <button className="bma-ref-btn-light" type="button" onClick={clearFilters}>Clear</button>
   </FilterBar>
   <div role="group" className="bma-ref-tabs" aria-label="Campaign status tabs">{filters.map(f=><button type="button" key={f.id} aria-pressed={status===f.id} onClick={()=>setStatus(f.id)}>{f.label} ({metric(f.id?(counts?counts[f.id]??0:undefined):total)})</button>)}</div>
   {!business?<PortalState kind="empty" action={<Link href="/advertiser/settings#company" className="underline">Set up a business</Link>}>No business is selected. Campaign records are tied to a business.</PortalState>
    :loading?<PortalState kind="loading">Loading campaign records…</PortalState>
    :list.error?<PortalState kind="error" action={<><button type="button" className="underline" onClick={list.refresh}>Retry campaign records</button>{list.hasPrevious&&<> · <button type="button" className="underline" onClick={list.first}>Back to first page</button></>}</>}>Campaign records couldn’t be loaded. {list.error}</PortalState>
    :visible.length?<><p className="bma-campaign-scroll-hint">Scroll sideways for delivery area, plays, payment and actions.</p>
       <CampaignRows rows={visible} creatives={[]} extended onDeliveryMap={setMapCampaign}/></>
    :list.hasPrevious?<PortalState kind="empty" action={<button type="button" className="underline" onClick={list.first}>Back to first page</button>}>No campaigns on this page.</PortalState>
    :filtering?<PortalState kind="empty" action={<button type="button" className="underline" onClick={clearFilters}>Clear campaign filters</button>}>No campaigns match your search or filters.</PortalState>
    :<PortalState kind="empty" action={<Link href="/advertiser/create-campaign" className="underline">Create a campaign draft</Link>}>No campaigns yet for {business.displayName}.</PortalState>}
   {!!business&&!loading&&!list.error&&(visible.length>0||list.hasPrevious)&&<div className="bma-ref-pagination"><span>{visible.length} campaign{visible.length===1?"":"s"} on this page{list.next?" · more available":""}</span><div style={{display:"flex",gap:8}}><button type="button" disabled={!list.hasPrevious} onClick={list.first}>First page</button><button type="button" disabled={!list.next} onClick={list.more}>Next page</button></div></div>}
  </section>
  </WithRail>
  <p className="bma-ref-footnote">All-record counts are scoped to the selected business. Format artwork is illustrative; preferred screens and budgets are planning data, not booked inventory or actual spend.</p>
 </div>;
}
