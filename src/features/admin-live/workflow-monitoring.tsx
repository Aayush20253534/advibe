"use client";

import * as React from "react";
import {Activity,AlertTriangle,Clock3,Filter,RefreshCw} from "lucide-react";
import {Alert,Card,Table,api,explain,label,line,primary,secondary} from "./common";

type Row={userId:string;accountName:string;workflow:string;step:string;observedAt:string;issue:string|null;issueStep:string|null;issueAt:string|null};
type Result={rows:Row[];limit:number;truncated:boolean};
const workflows:Record<string,string>={onboarding:"Advertiser onboarding",campaign:"Create Campaign"};
const steps:Record<string,string>={profile:"Account profile",documents:"Documents and bank evidence",terms:"Terms and review",approval:"Approval",
 details:"Campaign details",formats:"Ad format",creative:"Creative",locations:"Locations and screens",schedule:"Schedule and budget",review:"Review and quote",saved:"Campaign saved"};
const issues:Record<string,string>={load_failed:"Page data did not load",upload_failed:"Upload unsuccessful",save_failed:"Save unsuccessful",submit_failed:"Submission unsuccessful",validation:"Incomplete or invalid fields",quote_failed:"Quote unavailable",unavailable:"Service unavailable"};
const rowKey=(row:Row)=>row.userId+":"+row.workflow;
const dateFormat=new Intl.DateTimeFormat("en-IN",{timeZone:"Asia/Kolkata",dateStyle:"medium",timeStyle:"short"});
const ago=(value:string)=> <time dateTime={value} className="whitespace-nowrap">{dateFormat.format(new Date(value))} IST</time>;
const defaults={workflow:"",days:"7",issues:false,userId:""};
export function WorkflowMonitoring(){
 const [form,setForm]=React.useState(defaults),[filters,setFilters]=React.useState(defaults);
 const [refresh,setRefresh]=React.useState(0);
 const [selected,setSelected]=React.useState<string|null>(null);
 const params=new URLSearchParams({days:filters.days,limit:"100"});
 if(filters.workflow)params.set("workflow",filters.workflow);
 if(filters.issues)params.set("issues","true");
 if(filters.userId.trim())params.set("userId",filters.userId.trim());
 const query=params.toString();
 const key=query+"|"+refresh;
 const [result,setResult]=React.useState<{key:string;data?:Result;error?:string}>({key:""});
 React.useEffect(()=>{
  const controller=new AbortController();
  void api<Result>("/admin/workflow-progress?"+query,{signal:controller.signal})
   .then(data=>{if(!controller.signal.aborted)setResult({key,data});})
   .catch(error=>{if(!controller.signal.aborted)setResult({key,error:explain(error)});});
  return ()=>controller.abort();
 },[key,query]);
 const loading=result.key!==key;
 const data=loading?undefined:result.data;
 const detail=data?.rows.find(row=>rowKey(row)===selected);
 const issueCount=data?.rows.filter(row=>row.issue).length??0;
 return <div className="min-w-0 space-y-5">
  <div className="rounded-xl border border-line bg-surface p-5 sm:p-7">
   <div className="mb-3 flex items-center gap-2 text-xs font-semibold uppercase tracking-widest text-ink-muted"><Activity size={16} aria-hidden="true"/> Operations</div>
   <h2 className="font-heading text-2xl font-semibold tracking-tight text-ink sm:text-3xl">Last observed activity</h2>
   <p className="mt-2 max-w-2xl text-sm text-ink-muted">See the last step observed for each advertiser workflow and where a known issue was shown. Only active advertiser accounts and activity captured after deployment are shown. No further activity does not mean someone abandoned the flow.</p>
  </div>
  <Card title="Recent observations" tools={<button type="button" className={secondary} onClick={()=>setRefresh(value=>value+1)} disabled={loading}><RefreshCw size={15} aria-hidden="true"/> Refresh</button>}>
   <form className="grid min-w-0 grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4" onSubmit={event=>{event.preventDefault();setSelected(null);setFilters(form);}}>
    <label className={label}>Workflow<select className={line} value={form.workflow} onChange={event=>setForm({...form,workflow:event.target.value})}><option value="">All workflows</option>{Object.entries(workflows).map(([id,name])=><option value={id} key={id}>{name}</option>)}</select></label>
    <label className={label}>Date range<select className={line} value={form.days} onChange={event=>setForm({...form,days:event.target.value})}><option value="1">Last 24 hours</option><option value="7">Last 7 days</option><option value="30">Last 30 days</option></select></label>
    <label className={label}>Internal account ID<input className={line} placeholder="Optional UUID" value={form.userId} maxLength={36} onChange={event=>setForm({...form,userId:event.target.value})}/></label>
    <div className="flex flex-col items-start justify-end gap-2"><label className="flex items-center gap-2 text-sm font-medium text-ink"><input type="checkbox" checked={form.issues} onChange={event=>setForm({...form,issues:event.target.checked})}/> Known issues only</label><button type="submit" className={primary}><Filter size={15} aria-hidden="true"/> Apply filters</button></div>
   </form>
   {loading?<p className="text-sm text-ink-muted" role="status">Loading observations…</p>:result.error?<Alert type="error">{result.error}</Alert>:null}
   {data&&<>
    <p className="flex flex-wrap items-center gap-3 text-sm text-ink-muted" role="status"><span>{data.rows.length} workflow snapshots shown</span><span className="inline-flex items-center gap-1"><AlertTriangle size={15} aria-hidden="true"/> {issueCount} with known issues</span></p>
    {data.truncated&&<Alert type="info">Showing the {data.limit} most recent matching workflow snapshots. Narrow the filters to find specific records.</Alert>}
    {!data.rows.length?<p className="rounded-lg border border-line bg-paper p-4 text-sm text-ink-muted">No observations match these filters. Only activity recorded after monitoring was enabled can appear here.</p>:<>
     <div className="space-y-3 lg:hidden" role="region" aria-label="Recent advertiser workflow observations">
      {data.rows.map(row=><article key={rowKey(row)} className="min-w-0 rounded-xl border border-line bg-surface p-4">
       <p className="text-xs font-semibold uppercase tracking-wide text-ink-muted">{workflows[row.workflow]??"Unknown workflow"}</p>
       <h3 className="mt-1 break-words font-semibold text-ink">{row.accountName}</h3>
       <p className="mt-3 text-sm text-ink"><strong>{steps[row.step]??"Unknown step"}</strong></p>
       <p className="mt-1 text-xs text-ink-muted">{ago(row.observedAt)}</p>
       <p className="my-3 text-sm text-ink">{row.issue?(issues[row.issue]??"Issue recorded"):"No issue observed"}</p>
       <button className={secondary} type="button" aria-expanded={rowKey(row)===selected} aria-controls="workflow-detail" onClick={()=>setSelected(old=>old===rowKey(row)?null:rowKey(row))}>View details<span className="sr-only"> for {row.accountName}</span></button>
      </article>)}
     </div>
     <div className="hidden min-w-0 lg:block"><Table
      caption="Recent advertiser workflow observations" rows={data.rows} rowKey={rowKey} cols={[
       {key:"account",header:"Advertiser",cell:row=><span className="block max-w-48 break-words">{row.accountName}</span>},
       {key:"workflow",header:"Workflow",cell:row=>workflows[row.workflow]??"Unknown"},
       {key:"step",header:"Last observed step",cell:row=><strong className="font-semibold">{steps[row.step]??"Unknown"}</strong>},
       {key:"time",header:"Observed",cell:row=>ago(row.observedAt)},
       {key:"issue",header:"Last known issue",cell:row=>row.issue?(issues[row.issue]??"Issue recorded"):"None observed"},
       {key:"details",header:"Details",cell:row=><button className={secondary} type="button" aria-expanded={rowKey(row)===selected} aria-controls="workflow-detail" onClick={()=>setSelected(old=>old===rowKey(row)?null:rowKey(row))}>View details<span className="sr-only"> for {row.accountName}</span></button>},
      ]}/></div></>}
   </>}
  </Card>
  <div id="workflow-detail" aria-live="polite">
   {detail&&<Card title="Observation details">
    <dl className="grid gap-4 sm:grid-cols-2">
     <div><dt className="text-sm text-ink-muted">Advertiser</dt><dd className="break-words text-sm text-ink">{detail.accountName}</dd><dd className="break-all font-mono text-xs text-ink-muted">ID: {detail.userId}</dd></div>
     <div><dt className="text-sm text-ink-muted">Workflow and step</dt><dd className="text-sm text-ink">{workflows[detail.workflow]} · {steps[detail.step]}</dd></div>
     <div><dt className="text-sm text-ink-muted">Last observed</dt><dd className="flex items-center gap-2 text-sm text-ink"><Clock3 size={15} aria-hidden="true"/>{ago(detail.observedAt)}</dd></div>
     <div><dt className="text-sm text-ink-muted">Last issue in selected date range</dt><dd className="text-sm text-ink">{detail.issue?(issues[detail.issue]??"Issue recorded"):"None observed"}{detail.issueStep&&<> · {steps[detail.issueStep]}</>}{detail.issueAt&&<> · {ago(detail.issueAt)}</>}</dd></div>
    </dl>
   </Card>}
  </div>
  <p className="text-xs text-ink-muted">Form values, uploaded files, private documents and screen recordings are not collected by workflow monitoring.</p>
 </div>;
}
