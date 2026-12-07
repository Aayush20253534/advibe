"use client";

import * as React from "react";
import Link from "next/link";
import {Activity, ArrowDownToLine, ArrowUpRight, CalendarDays, ChartNoAxesCombined,
 CircleCheck, CircleHelp, Clock3, FileBarChart, IndianRupee, Layers3, RefreshCw} from "lucide-react";
import {api} from "@/services/api-client";
import {CollectionNotice, Pagination, StatusTag, message, money, useAuth, useCollection, type Campaign} from "./common";
import {AdvertiserPhonePilot} from "./phone-pilot";
import "./reports.css";

type Snapshot={
 businessId:string;
 asOf:string;
 metrics:{campaigns:number;approved:number;inReview:number;totalSpendPaise?:string};
 statusCounts:Record<string,number>;
 activity:{day:string;count:number}[];
};
const counts=new Intl.NumberFormat("en-IN");
const shortDate=new Intl.DateTimeFormat("en-IN",{day:"numeric",month:"short",timeZone:"UTC"});
const ist=new Intl.DateTimeFormat("en-IN",{dateStyle:"medium",timeStyle:"short",timeZone:"Asia/Kolkata"});
const dateOnly=(value:string)=>shortDate.format(new Date(value.slice(0,10)+"T00:00:00Z"));
const states=[
 ["draft","Draft"],["submitted","In review"],["changes_requested","Changes requested"],
 ["approved","Approved"],["rejected","Rejected"],["cancelled","Cancelled"],
] as const;
const ranges=[7,30,90] as const;
type Range=typeof ranges[number];
function useReportSnapshot(id:string){
 const [version,refresh]=React.useReducer((n:number)=>n+1,0);
 const [result,setResult]=React.useState<{id:string;version:number;data:Snapshot|null;error:string}|null>(null);
 React.useEffect(()=>{
  if(!id)return;
  const controller=new AbortController();
  void api<Snapshot>("/reports/dashboard?businessId="+encodeURIComponent(id),{signal:controller.signal}).then(data=>{
   if(data?.businessId!==id||!data.metrics||!data.statusCounts||!Array.isArray(data.activity))throw Error("Report data is unavailable.");
   if(!controller.signal.aborted)setResult({id,version,data,error:""});
  }).catch(error=>{if(!controller.signal.aborted)setResult({id,version,data:null,error:message(error)});});
  return ()=>controller.abort();
 },[id,version]);
 const current=result?.id===id&&result.version===version?result:null;
 return {data:current?.data??null,error:current?.error??"",busy:!!id&&!current,refresh};
}

function ActivityChart({days}:{days:Snapshot["activity"]}){
 const [range,setRange]=React.useState<Range>(30);
 const series=days.slice(-range);
 const total=series.reduce((sum,d)=>sum+d.count,0);
 const peak=Math.max(1,...series.map(d=>d.count));
 const hasData=series.length>0;
 return <section className="bma-report-panel">
  <div className="bma-report-panel-head">
   <div><div className="bma-report-eyebrow"><Activity size={15} aria-hidden="true"/> Activity over time</div>
    <h2>Campaign creation</h2><p>Daily campaign records, India Standard Time</p></div>
   <div className="bma-report-segments" role="group" aria-label="Campaign creation period">
    {ranges.map(days=><button type="button" key={days} aria-pressed={range===days} onClick={()=>setRange(days)}>{days}D</button>)}
   </div>
  </div>
  {!hasData?<p className="bma-report-empty">No activity dates are available yet.</p>:<>
   <p className="bma-report-chart-total"><strong>{counts.format(total)}</strong><span>created in the last {range} days</span></p>
   <svg className="bma-report-chart" viewBox="0 0 600 132" preserveAspectRatio="none" role="img"
    aria-label={total===0?"No campaigns were created in this period.":series.filter(d=>d.count>0).map(d=>dateOnly(d.day)+": "+d.count).join(", ")}>
    {[10,48,86,124].map(y=><line key={y} x1="0" x2="600" y1={y} y2={y}/>)}
    {series.map((d,i)=>{
     const step=600/series.length, height=d.count?Math.max(4,104*d.count/peak):2;
     return <rect key={d.day} x={i*step+1} y={124-height} width={Math.max(1,step-2)} height={height}
      rx={Math.min(3,step/5)} className={d.count?"":"bma-report-zero"}/>;
    })}
   </svg>
   <div className="bma-report-chart-labels"><span>{dateOnly(series[0]!.day)}</span><span>{dateOnly(series[series.length-1]!.day)}</span></div>
  </>}
 </section>;
}

function StatusBreakdown({data}:{data:Snapshot}){
 const total=data.metrics.campaigns;
 return <section className="bma-report-panel">
  <div className="bma-report-panel-head">
   <div><div className="bma-report-eyebrow"><Layers3 size={15} aria-hidden="true"/> Campaign pipeline</div>
    <h2>Campaign status</h2><p>Current status across this business, all time</p></div>
  </div>
  {total===0?<p className="bma-report-empty">Campaign statuses will appear when you create your first draft.</p>:
   <dl className="bma-report-statuses">{states.map(([key,label])=>{
    const n=data.statusCounts[key]??0;
    return <div className="bma-report-status" data-report-status={key} key={key}>
     <dt>{label}</dt><dd>{counts.format(n)}</dd>
     <span className="bma-report-status-track" aria-hidden="true"><span style={{width:Math.min(100,n/total*100)+"%"}}/></span>
    </div>;
   })}</dl>}
 </section>;
}

export function Reports(){
 const {business}=useAuth();
 const businessId=business?.id??"";
 const snapshot=useReportSnapshot(businessId);
 const path=businessId?"/campaigns?businessId="+encodeURIComponent(businessId)+"&sort=newest&limit=12":null;
 const campaigns=useCollection<Campaign>(path);
 const rows=campaigns.rows.filter(c=>c.ownerBusinessId===businessId);
 const metrics=snapshot.data?.metrics;
 const totals=[
  {label:"Total campaigns",value:metrics&&counts.format(metrics.campaigns),hint:"All saved records",icon:FileBarChart,color:"blue"},
  {label:"In review",value:metrics&&counts.format(metrics.inReview),hint:"Awaiting review",icon:Clock3,color:"violet"},
  {label:"Approved",value:metrics&&counts.format(metrics.approved),hint:"Approved for booking, not delivery",icon:CircleCheck,color:"green"},
  {label:"Campaign spend",value:metrics?.totalSpendPaise!=null?money(metrics.totalSpendPaise):null,hint:"Bookings, net of refunds and BMA",icon:IndianRupee,color:"amber"},
 ];
 function exportCsv(){
  if(campaigns.busy||campaigns.error||!rows.length)return;
  const safe=(value:string)=>'"'+(/^[\t\r\n]|^\s*[=+@-]/.test(value)?"'"+value:value).replaceAll('"','""')+'"';
  const result=[["Campaign","Status","Start date","End date","Revision"],...rows.map(c=>[c.title,c.status,c.startDate,c.endDate,String(c.revision)])];
  const url=URL.createObjectURL(new Blob(["\uFEFF"+result.map(row=>row.map(safe).join(",")).join("\r\n")+"\r\n"],{type:"text/csv;charset=utf-8"}));
  const link=document.createElement("a");
  link.href=url;link.download="blinkmyad-campaign-report.csv";link.click();
  window.setTimeout(()=>URL.revokeObjectURL(url),1000);
 }
 if(!business)return null;
 return <div className="bma-report">
  <section className="bma-report-hero">
   <div aria-hidden="true" className="bma-report-hero-mark"><ChartNoAxesCombined size={94} strokeWidth={1.3}/></div>
   <div className="bma-report-hero-copy">
    <div className="bma-report-hero-kicker"><ChartNoAxesCombined size={15} aria-hidden="true"/> BLINKMYAD REPORTING</div>
    <h2>Campaign overview</h2>
    <p>Follow creation activity, review status and settled campaign spend for <strong>{business.displayName}</strong>.</p>
    {snapshot.data&&<small><CalendarDays size={14} aria-hidden="true"/> Updated {ist.format(new Date(snapshot.data.asOf))} IST</small>}
   </div>
   <button className="bma-report-button bma-report-refresh" type="button" disabled={snapshot.busy||campaigns.busy}
    onClick={()=>{snapshot.refresh();campaigns.refresh();}}><RefreshCw size={15} aria-hidden="true"/> Refresh</button>
  </section>
  {snapshot.busy&&<p className="sr-only" role="status">Loading report totals.</p>}
  {snapshot.error&&<p className="bma-report-error" role="alert">Report totals unavailable. {snapshot.error}</p>}
  <div className="bma-report-kpis" aria-label="Business reporting totals">
   {totals.map(({label,value,hint,icon:Icon,color})=><div className="bma-report-kpi" data-report-color={color} key={label}>
    <div className="bma-report-kpi-top"><span><Icon size={18} aria-hidden="true"/></span><h3>{label}</h3></div>
    <strong>{value??(snapshot.busy?"…":"—")}</strong><p>{hint}</p>
   </div>)}
  </div>
  {snapshot.data&&<div className="bma-report-overview"><ActivityChart days={snapshot.data.activity}/><StatusBreakdown data={snapshot.data}/></div>}
  <section className="bma-report-panel bma-report-records">
   <div className="bma-report-panel-head"><div>
    <div className="bma-report-eyebrow"><FileBarChart size={15} aria-hidden="true"/> Campaign records</div>
    <h2>Campaign history</h2><p>Newest first. CSV downloads the records on this page.</p>
   </div>
    <button className="bma-report-button" type="button" onClick={exportCsv}
      disabled={campaigns.busy||!!campaigns.error||!rows.length}><ArrowDownToLine size={16} aria-hidden="true"/> Download CSV</button>
   </div>
   <CollectionNotice busy={campaigns.busy} error={campaigns.error} length={rows.length} empty="No campaign records on this page."/>
   {!!rows.length&&<table className="bma-report-table">
    <caption className="sr-only">Campaign history for {business.displayName}</caption>
    <thead><tr><th scope="col">Campaign</th><th scope="col">Schedule (IST)</th><th scope="col">Status</th></tr></thead>
    <tbody>{rows.map(row=><tr key={row.id}>
     <th scope="row"><Link href={"/advertiser/campaigns/"+encodeURIComponent(row.id)}>{row.title} <ArrowUpRight size={14} aria-hidden="true"/></Link></th>
     <td><span className="bma-report-mobile-label" aria-hidden="true">Schedule</span>{dateOnly(row.startDate)} – {dateOnly(row.endDate)}</td>
     <td><span className="bma-report-mobile-label" aria-hidden="true">Status</span><StatusTag value={row.status}/></td>
    </tr>)}</tbody>
   </table>}
   {Boolean(campaigns.next||campaigns.hasPrevious)&&<Pagination busy={campaigns.busy} next={campaigns.next}
    hasPrevious={campaigns.hasPrevious} more={campaigns.more} first={campaigns.first}/>}
  </section>
  <AdvertiserPhonePilot view="report"/>
  <aside className="bma-report-note"><CircleHelp size={18} aria-hidden="true"/>
   <p>Report totals come from saved records, not estimated reach or impressions. See a campaign’s delivery report for device playback where available. <Link href="/advertiser/billing">View payment history <ArrowUpRight size={13} aria-hidden="true"/></Link></p>
  </aside>
 </div>;
}
