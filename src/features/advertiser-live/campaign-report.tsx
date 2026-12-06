"use client";

import * as React from "react";
import { Download, RefreshCw } from "lucide-react";
import { api,downloadApiCsv } from "@/services/api-client";
import {Panel,Notice,label,field,secondary,message} from "./common";

type CampaignReport={
 period:{from:string;to:string;timeZone:string};
 qualifiedPlaybackCount:number;
 days:Array<{date:string;qualifiedPlaybackCount:number}>;
 monitoring:{asOf:string;scheduledScreens:number;recentCheckInScreens:number;
 staleCheckInScreens:number;noCheckInScreens:number;lastCheckInAt:string|null;freshnessMinutes:number;};
};

const count=new Intl.NumberFormat("en-IN");
const localTime=new Intl.DateTimeFormat("en-IN",{dateStyle:"medium",timeStyle:"short",timeZone:"Asia/Kolkata"});

export function CampaignReport({campaignId}:{campaignId:string}){
 const root="/campaigns/"+encodeURIComponent(campaignId)+"/analytics";
 const [period,setPeriod]=React.useState({from:"",to:""});
 const [selection,setSelection]=React.useState({from:"",to:""});
 const [snapshot,setSnapshot]=React.useState<{data:CampaignReport;query:string}|null>(null);
 const [generation,reload]=React.useReducer((n:number)=>n+1,0);
 const [error,setError]=React.useState("");
 const [ready,setReady]=React.useState(-1);
 const busy=ready!==generation;
 const path=(filter:{from:string;to:string})=>{
  const args=new URLSearchParams();
  if(filter.from)args.set("from",filter.from);
  if(filter.to)args.set("to",filter.to);
  return args.size?"?"+args.toString():"";
 };
 React.useEffect(()=>{
  const c=new AbortController(),query=path(selection);
  void api<CampaignReport>(root+query,{signal:c.signal}).then(data=>{
   if(c.signal.aborted)return;
   setSnapshot({data,query});setError("");
   setPeriod({from:data.period.from,to:data.period.to});
  }).catch(e=>{if(!c.signal.aborted)setError(message(e));})
   .finally(()=>{if(!c.signal.aborted)setReady(generation);});
  return ()=>c.abort();
 },[root,selection,generation]);
 const row=snapshot?.data;
 const monitor=row?.monitoring;
 async function download(){
  if(!row||busy||error)return;
  try{await downloadApiCsv(root+"/export"+path(row.period),"blinkmyad-playback-"+row.period.from+"-"+row.period.to+".csv");}
  catch(e){setError(message(e));}
 }
 return <Panel title="Delivery analytics" description="Recorded device playbacks and screen check-ins for this campaign. This does not measure people who saw your ad.">
  <form className="my-4 flex flex-wrap items-end gap-3" onSubmit={e=>{
   e.preventDefault();setSelection({...period});reload();
  }}>
   <label className={label}>From (IST)<input className={field} type="date" required value={period.from}
    onChange={e=>setPeriod({...period,from:e.target.value})}/></label>
   <label className={label}>To (IST)<input className={field} type="date" required min={period.from||undefined}
    value={period.to} onChange={e=>setPeriod({...period,to:e.target.value})}/></label>
   <button type="submit" disabled={busy} className={secondary}><RefreshCw size={15}/> Update report</button>
   <button type="button" disabled={!row||busy||!!error} onClick={()=>void download()} className={secondary}><Download size={15}/> Export CSV</button>
  </form>
  {busy&&<p role="status" className="text-sm text-ink-muted">Loading campaign analytics…</p>}
  {error&&<Notice kind="error">{error}</Notice>}
  {row&&monitor&&<div className="grid gap-4 lg:grid-cols-2">
   <section className="rounded-xl border border-line p-4">
    <h3 className="font-semibold">Qualified device playbacks</h3>
    <p className="my-1 text-3xl font-bold tabular-nums">{count.format(row.qualifiedPlaybackCount)}</p>
    <p className="text-sm text-ink-muted">Estimated human views: not measured.</p>
    <div className="mt-3 max-h-64 overflow-auto">
     <table className="w-full text-left text-sm"><caption className="sr-only">Campaign playbacks by service date</caption>
      <thead><tr><th scope="col" className="py-1">Date (IST)</th><th scope="col" className="py-1 text-right">Playbacks</th></tr></thead>
      <tbody>{row.days.map(d=><tr key={d.date} className="border-t border-line">
       <th scope="row" className="py-2 font-normal">{d.date}</th>
       <td className="py-2 text-right tabular-nums">{count.format(d.qualifiedPlaybackCount)}</td>
      </tr>)}</tbody>
     </table>
    </div>
   </section>
   <section className="rounded-xl border border-line p-4">
    <h3 className="font-semibold">Current screen check-ins</h3>
    {monitor.scheduledScreens===0?<p className="mt-2 text-sm text-ink-muted">No delivery windows are active now.</p>:<>
     <dl className="my-3 space-y-2 text-sm">
      {[[ "Screens scheduled now",monitor.scheduledScreens],
        ["Checked in recently",monitor.recentCheckInScreens],
        ["Older check-in",monitor.staleCheckInScreens],
        ["No check-in recorded",monitor.noCheckInScreens]].map(([name,value])=>
        <div key={name} className="flex justify-between gap-3"><dt>{name}</dt><dd className="font-semibold tabular-nums">{value}</dd></div>)}
     </dl>
     <p className="text-sm">Latest check-in: {monitor.lastCheckInAt?localTime.format(new Date(monitor.lastCheckInAt))+" IST":"not recorded"}.</p>
    </>}
    <p className="mt-2 text-xs text-ink-muted">Recent means within {monitor.freshnessMinutes} minutes. A check-in does not guarantee the screen is still online or playing your ad.</p>
   </section>
  </div>}
 </Panel>;
}
