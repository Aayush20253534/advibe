"use client";

import * as React from "react";
import Link from "next/link";
import {
 Activity, ArrowDownRight, ArrowUpRight, ChartNoAxesCombined, ClipboardCheck, Coins,
 FileCheck2, Headphones, Megaphone, MonitorCheck, RefreshCw, ShieldCheck, Users, WalletCards,
} from "lucide-react";
import { ADMIN_ROOT } from "@/lib/admin-paths.mjs";
import { api } from "@/services/api-client";
import { Alert, Card, explain, rupees, secondary, type Reports } from "./common";
import "./admin-overview.css";

type Bucket={count:number;capped:boolean};
type Queues={asOf:string;campaigns:Bucket;creatives:Bucket;drivers:Bucket;advertisers:Bucket};
type Result<T>={key:string;value?:T;error?:string};

function useAdminSnapshot<T>(path:string,revision:number) {
 const key=path+"|"+revision;
 const [result,setResult]=React.useState<Result<T>>({key:""});
 React.useEffect(()=>{
  const controller=new AbortController();
  void api<T>(path,{signal:controller.signal}).then(value=>{
   if(!controller.signal.aborted)setResult({key,value});
  }).catch(error=>{
   if(!controller.signal.aborted)setResult({key,error:explain(error)});
  });
  return ()=>controller.abort();
 },[key,path]);
 return result.key===key?{...result,loading:false}:{key,loading:true};
}

const queueLinks=[
 {key:"campaigns",title:"Campaign reviews",hint:"Submitted for review",url:"/campaigns",icon:Megaphone},
 {key:"creatives",title:"Creative moderation",hint:"Assets awaiting a decision",url:"/approvals",icon:FileCheck2},
 {key:"advertisers",title:"Advertiser verification",hint:"Applications under review",url:"/advertisers#advertiser-kyc-review",icon:ShieldCheck},
 {key:"drivers",title:"Driving partner reviews",hint:"Submitted or under review",url:"/drivers",icon:Users},
] as const;
const shortcuts=[
 {title:"Workflow monitoring",description:"Last observed step and reported issues",path:"/monitoring",icon:Activity},
 {title:"Advertiser profiles",description:"Review accounts and business information",path:"/advertisers",icon:Users},
 {title:"BMA credits",description:"Review balances and audited adjustments",path:"/bma",icon:Coins},
 {title:"Merchandise quotes",description:"Review requests and issue final quotes",path:"/approvals/merchandise",icon:ClipboardCheck},
 {title:"Screens and devices",description:"Inventory and location assignments",path:"/screens",icon:MonitorCheck},
 {title:"Reports and exports",description:"Activity, recorded payments and CSV",path:"/analytics",icon:ChartNoAxesCombined},
] as const;
const metrics=[
 {key:"newCampaigns",title:"Campaigns created",icon:Megaphone,tone:"blue"},
 {key:"newUsers",title:"New accounts",icon:Users,tone:"violet"},
 {key:"supportTickets",title:"Support tickets opened",icon:Headphones,tone:"amber"},
 {key:"confirmedBookingGrossPaise",title:"Confirmed booking value",icon:WalletCards,tone:"green"},
] as const;
function utcRange(days:number){
 const now=new Date();
 const from=new Date(Date.UTC(now.getUTCFullYear(),now.getUTCMonth(),now.getUTCDate()-days+1));
 return {from:from.toISOString().slice(0,10),to:now.toISOString().slice(0,10)};
}
function number(value:number|undefined){return typeof value==="number"&&Number.isFinite(value)?value.toLocaleString("en-IN"):"—";}
function rangeLabel(value:Reports["period"]|undefined){
 if(!value)return "Dates and totals are supplied by the server.";
 const fmt=new Intl.DateTimeFormat("en-IN",{day:"numeric",month:"short",year:"numeric",timeZone:"UTC"});
 return `${fmt.format(new Date(value.from+"T00:00:00Z"))} – ${fmt.format(new Date(value.to+"T00:00:00Z"))} · ${value.timezone}`;
}

export function Overview({reportsOnly=false}:{reportsOnly?:boolean}){
 const [revision,setRevision]=React.useState(0);
 const [selected,setSelected]=React.useState({days:30,query:""});
 const report=useAdminSnapshot<Reports>("/admin/reports"+selected.query,revision);
 const queues=useAdminSnapshot<Queues>("/admin/review-queue-summary",revision);
 const stats=report.value, queue=queues.value;
 const waiting=queue&&queueLinks.reduce((count,item)=>count+queue[item.key].count,0);
 const capped=queue&&queueLinks.some(item=>queue[item.key].capped);
 const latest=queue?.asOf;
 const maxQueue=queue?Math.max(1,...queueLinks.map(item=>queue[item.key].count)):1;
 function change(days:number){
  const {from,to}=utcRange(days);
  setSelected({days,query:`?from=${from}&to=${to}`});
 }
 return <div className="bma-admin-dashboard bma-ops">
  {!reportsOnly&&<section className="bma-admin-dashboard-hero bma-ops-hero" aria-labelledby="admin-hero-title">
   <div className="bma-ops-hero-copy">
    <div className="bma-ops-kicker"><span aria-hidden="true"/> BLINKMYAD / ADMIN WORKSPACE</div>
    <h2 id="admin-hero-title">Operations desk</h2>
    <p>See what needs a decision, check advertiser progress, and manage the platform.</p>
    <div className="bma-ops-actions">
     <Link href={ADMIN_ROOT+"/approvals"} className="bma-admin-dashboard-hero-primary">Review approvals <ArrowUpRight aria-hidden="true"/></Link>
     <Link href={ADMIN_ROOT+"/monitoring"} className="bma-admin-dashboard-hero-secondary">Open monitoring <ArrowUpRight aria-hidden="true"/></Link>
    </div>
   </div>
   <div className="bma-ops-hero-stat">
    <Activity aria-hidden="true"/>
    <small>WAITING FOR REVIEW</small>
    <strong>{queues.loading?"…":number(waiting)}{capped?"+":""}</strong>
    <span>Across the four review queues</span>
    {latest&&<time dateTime={latest}>Checked {new Date(latest).toLocaleString("en-IN",{timeZone:"Asia/Kolkata",timeStyle:"short"})} IST</time>}
   </div>
  </section>}

  <section aria-labelledby="admin-snapshot-heading">
   <div className="bma-ops-section-head">
    <div><h2 id="admin-snapshot-heading">Platform snapshot</h2><p>{rangeLabel(stats?.period)}</p></div>
    <div className="bma-ops-filters">
     <div className="bma-ops-period" role="group" aria-label="Reporting period">
      {[7,30,90].map(days=><button type="button" key={days} aria-pressed={selected.days===days} onClick={()=>change(days)}>{days} days</button>)}
     </div>
     <button type="button" className={secondary} onClick={()=>setRevision(n=>n+1)} disabled={report.loading&&queues.loading}>
      <RefreshCw size={15} aria-hidden="true"/> Refresh
     </button>
    </div>
   </div>
   {report.error&&<Alert type="error">Platform totals unavailable. {report.error}</Alert>}
   <dl className="bma-admin-dashboard-metrics bma-ops-metrics" aria-busy={report.loading}>
    {metrics.map(item=><div key={item.key} className="bma-ops-metric">
     <dt><span className="bma-ops-icon" data-tone={item.tone}><item.icon aria-hidden="true"/></span>{item.title}</dt>
     <dd>{report.loading?"…":item.key==="confirmedBookingGrossPaise"?
      stats?.financial[item.key]===undefined?"—":rupees(stats.financial[item.key]):number(stats?.counts[item.key])}</dd>
    </div>)}
   </dl>
  </section>

  <div className={reportsOnly?"":"bma-ops-columns"}>
   {!reportsOnly&&<Card title="Review queues" tools={<Link className={secondary} href={ADMIN_ROOT+"/approvals"}>All approvals <ArrowUpRight size={14} aria-hidden="true"/></Link>}>
    {queues.loading&&<p role="status" className="text-sm text-ink-muted">Loading waiting items…</p>}
    {queues.error&&<Alert type="warning">Queue counts are unavailable. You can still open each queue.</Alert>}
    <ul className="bma-ops-queue">
     {queueLinks.map(item=><li key={item.key}><Link href={ADMIN_ROOT+item.url} className="bma-ops-row">
      <span className="bma-ops-icon" data-tone="blue"><item.icon aria-hidden="true"/></span>
      <span><strong>{item.title}</strong><small>{item.hint}</small>
       {queue&&<span className="bma-ops-load" aria-hidden="true"><span style={{width:100*queue[item.key].count/maxQueue+"%"}}/></span>}
      </span>
      <span className="bma-ops-count">{number(queue?.[item.key].count)}{queue?.[item.key].capped?"+":""}</span>
      <ArrowUpRight size={15} aria-hidden="true"/>
     </Link></li>)}
    </ul>
    <p className="bma-ops-footnote">Bars compare listed queue counts. Each count is capped at 100.</p>
   </Card>}
   <Card title="Financial activity" tools={<Link className={secondary} href={ADMIN_ROOT+"/payments"}>Payments <ArrowUpRight size={14} aria-hidden="true"/></Link>}>
    <dl className="bma-ops-finance">
     {[["confirmedBookingGrossPaise","Confirmed bookings"],["confirmedRefundsPaise","Confirmed refunds"],["periodDifferencePaise","Net for the period"]].map(([id,title])=>
      <div key={id}><dt>{title}</dt><dd>{stats?.financial[id]===undefined?"—":rupees(stats.financial[id])}</dd></div>)}
    </dl>
    <div className="bma-ops-finance-note"><ArrowDownRight size={17} aria-hidden="true"/><p>Recorded provider transactions only. Promotional credits and booking estimates are not counted as cash.</p></div>
    <Link href={ADMIN_ROOT+"/audit"} className="bma-ops-audit">View audit history <ArrowUpRight size={14} aria-hidden="true"/></Link>
   </Card>
  </div>

  {!reportsOnly&&<section aria-labelledby="admin-tools-heading">
   <div className="bma-ops-section-head"><div><h2 id="admin-tools-heading">Operational tools</h2><p>Open the relevant workspace to see details or make a permitted change.</p></div></div>
   <div className="bma-admin-shortcuts bma-ops-tools">
    {shortcuts.map(item=><Link href={ADMIN_ROOT+item.path} key={item.path} className="bma-admin-shortcut bma-ops-tool">
     <span className="bma-ops-icon" data-tone="blue"><item.icon aria-hidden="true"/></span>
     <strong>{item.title}<ArrowUpRight aria-hidden="true"/></strong>
     <span>{item.description}</span>
    </Link>)}
   </div>
  </section>}
 </div>;
}
