"use client";

import * as React from "react";
import Link from "next/link";
import {ADMIN_ROOT} from "@/lib/admin-paths.mjs";
import {Alert,Card,api,explain,secondary} from "./common";

type Bucket={count:number;capped:boolean};
type Summary={asOf:string;campaigns:Bucket;creatives:Bucket;drivers:Bucket;advertisers:Bucket};
const lanes=[
 ["campaigns","Campaign submissions"],
 ["creatives","Creative moderation"],
 ["drivers","Driver applications"],
 ["advertisers","Advertiser KYC"],
] as const;

export function ReviewQueueOverview({revision}:{revision:number}){
 const [reload,setReload]=React.useState(0);
 const key=revision+":"+reload;
 const [result,setResult]=React.useState<{key:string;data?:Summary;error?:string}>({key:""});
 React.useEffect(()=>{
  const controller=new AbortController();
  void api<Summary>("/admin/review-queue-summary",{signal:controller.signal}).then(data=>{
   if(!controller.signal.aborted)setResult({key,data});
  }).catch(error=>{
   if(!controller.signal.aborted)setResult({key,error:explain(error)});
  });
  return ()=>controller.abort();
 },[key]);
 const loading=result.key!==key;
 const data=loading?undefined:result.data;
 return <Card title="Review workload" tools={<button type="button" className={secondary} disabled={loading}
   onClick={()=>setReload(x=>x+1)}>Refresh workload</button>}>
  <p className="text-sm text-ink-muted">Awaiting review only. Counts are capped at 100 per queue. Opening a queue never records a decision.</p>
  {loading?<p role="status" className="text-sm text-ink-muted">Loading review workload…</p>:
   result.error?<Alert type="warning">Review workload unavailable. The individual queues still work. {result.error}</Alert>:null}
  {data&&<>
   <dl className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4" aria-label="Waiting for review">
    {lanes.map(([id,name])=><div key={id} className="min-w-0 rounded-lg border border-line bg-paper p-3">
     <dt className="text-sm text-ink-muted">{name}</dt><dd className="mt-1 break-words font-heading text-xl font-semibold tabular-nums">{data[id].count}{data[id].capped?"+":""}</dd>
    </div>)}
   </dl>
   <p className="text-xs text-ink-muted">Snapshot: <time dateTime={data.asOf}>{new Date(data.asOf).toLocaleString("en-IN",{timeZone:"Asia/Kolkata"})} IST</time></p>
  </>}
  <div className="flex flex-wrap gap-2">
   <Link className={secondary} prefetch={false} href={ADMIN_ROOT+"/advertisers#advertiser-kyc-review"}>Open advertiser KYC queue</Link>
   <Link className={secondary} prefetch={false} href={ADMIN_ROOT+"/approvals/merchandise"}>Open merchandise review queue</Link>
   <Link className={secondary} prefetch={false} href={ADMIN_ROOT+"/approvals/slot-orders"}>Review slot orders</Link>
  </div>
 </Card>;
}

const policyLinks=[
 ["Locations and zones","Manage geographic publication and the active pilot city.","locations"],
 ["Ad formats and rules","Review supported placements and their operating rules.","ad-formats"],
 ["Pricing and tax","Manage versioned rates and review applicable tax policy.","pricing"],
 ["Review approvals","Open the individual queues and record reasoned decisions.","approvals"],
 ["Audit history","Check outcomes and export a bounded, recorded audit trail.","audit"],
] as const;

export function AdminPolicyConsole(){
 return <Card title="Policy and review controls">
  <p className="text-sm text-ink-muted">These controls are for authorized admins. Each destination independently checks permissions and applies its existing approval rules. This panel cannot switch on providers, override balances or release payouts.</p>
  <nav aria-label="Admin policy controls" className="grid gap-3 sm:grid-cols-2">
   {policyLinks.map(([name,description,section])=><Link key={section} href={ADMIN_ROOT+"/"+section} prefetch={false}
     className="rounded-lg border border-line bg-paper p-3 text-sm focus-visible:outline-2 focus-visible:outline-signal">
    <span className="block font-semibold text-ink">{name}</span>
    <span className="mt-1 block text-ink-muted">{description}</span>
   </Link>)}
  </nav>
 </Card>;
}
