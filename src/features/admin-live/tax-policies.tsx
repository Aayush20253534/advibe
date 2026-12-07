"use client";

import * as React from "react";
import {Plus,ReceiptText} from "lucide-react";
import {ActionResult,Card,Confirm,FetchState,label,line,primary,secondary,Table,Tag,useAction,useRows} from "./common";

const endpoint="/admin/pricing/tax-policies";
type TaxPolicy={id:string;version:string;taxBps:number;active:boolean;validFrom:string;validTo:string;sourceReference:string};
const initial={version:"",percent:"",validFrom:"",validTo:"",sourceReference:"",active:false};

export function TaxPolicies({policies}:{policies:ReturnType<typeof useRows<TaxPolicy>>}){
 const [adding,setAdding]=React.useState(false),[draft,setDraft]=React.useState(initial),[review,setReview]=React.useState(false);
 const action=useAction(),pending=React.useRef(false);
 const version=draft.version.trim(),sourceReference=draft.sourceReference.trim();
 const rate=/^(\d{1,3})(?:\.(\d{1,2}))?$/.exec(draft.percent.trim());
 const taxBps=rate?Number(rate[1])*100+Number((rate[2]??"").padEnd(2,"0")):null;
 const valid=taxBps!==null&&taxBps<=10000&&/^[A-Za-z0-9][A-Za-z0-9_.-]{2,79}$/.test(version)
  &&sourceReference.length>=8&&sourceReference.length<=180
  &&draft.validFrom.length===10&&draft.validTo.length===10&&draft.validFrom<=draft.validTo;
 function edit<K extends keyof typeof initial>(key:K,value:(typeof initial)[K]){
  setDraft(current=>({...current,[key]:value}));
 }
 async function submit(){
  if(!valid||!review||pending.current)return;
  pending.current=true;
  try{
   const ok=await action.mutate(endpoint,"POST",{
    version,taxBps,sourceReference,active:draft.active,validFrom:draft.validFrom,validTo:draft.validTo,
   },"Tax policy saved.");
   setReview(false);
   if(ok){setDraft(initial);setAdding(false);policies.refresh();}
  }finally{pending.current=false;}
 }
 return <Card title="Tax policies" tools={<>
  <button type="button" className={secondary} onClick={policies.refresh}>Refresh</button>
  {!adding&&<button type="button" className={primary} onClick={()=>{setAdding(true);action.clear();}}><Plus className="size-4" aria-hidden="true"/>Add tax policy</button>}
 </>}>
  <p className="flex gap-2 text-sm text-ink-muted"><ReceiptText className="size-4 shrink-0 text-signal" aria-hidden="true"/>Only add tax rates that finance has reviewed. Quotes do not assume a default tax rate.</p>
  <FetchState state={policies} empty="No saved tax policies. Screen-day quotes require an active policy covering the date."/>
  <Table caption="Tax policies" rows={policies.rows} rowKey={x=>x.id} cols={[
   {key:"v",header:"Version",cell:x=><span className="font-medium">{x.version}</span>},
   {key:"r",header:"Rate",numeric:true,cell:x=>(x.taxBps/100).toFixed(2)+"%"},
   {key:"d",header:"Validity (inclusive)",cell:x=><span className="whitespace-nowrap tabular-nums">{x.validFrom} to {x.validTo}</span>},
   {key:"s",header:"Approved reference",cell:x=><span className="break-words text-ink-muted">{x.sourceReference}</span>},
   {key:"st",header:"Status",cell:x=><Tag value={x.active?"active":"inactive"}/>},
  ]}/>
  {adding&&<form className="grid gap-3 rounded-xl border border-line bg-paper p-4 sm:grid-cols-2 lg:grid-cols-3" onSubmit={e=>{e.preventDefault();if(valid&&!action.busy)setReview(true);}}>
   <label className={label}>Policy version
    <input autoComplete="off" className={line} maxLength={80} minLength={3} pattern="[A-Za-z0-9][A-Za-z0-9_.\-]{2,79}" title="Use 3–80 characters: letters, numbers, periods, underscores or hyphens." required value={draft.version} onChange={e=>edit("version",e.target.value)}/>
   </label>
   <label className={label}>Tax rate (%)
    <input className={line} type="number" inputMode="decimal" step="0.01" min="0" max="100" required value={draft.percent} onChange={e=>edit("percent",e.target.value)}/>
   </label>
   <label className={label}>Approved reference
    <input className={line} minLength={8} maxLength={180} required value={draft.sourceReference} onChange={e=>edit("sourceReference",e.target.value)}/>
   </label>
   <label className={label}>Valid from
    <input className={line} type="date" required value={draft.validFrom} onChange={e=>edit("validFrom",e.target.value)}/>
   </label>
   <label className={label}>Valid to
    <input className={line} type="date" min={draft.validFrom||undefined} required value={draft.validTo} onChange={e=>edit("validTo",e.target.value)}/>
   </label>
   <label className={label+" flex min-h-10 items-center gap-2 self-end"}>
    <input type="checkbox" checked={draft.active} onChange={e=>edit("active",e.target.checked)}/>Activate for quotes
   </label>
   <div className="flex gap-2 sm:col-span-2 lg:col-span-3">
    <button type="submit" className={primary} disabled={!valid||action.busy}>Review tax policy</button>
    <button type="button" className={secondary} disabled={action.busy} onClick={()=>{setDraft(initial);setAdding(false);action.clear();}}>Cancel</button>
   </div>
  </form>}
  <ActionResult state={action}/>
  <Confirm open={review} onOpenChange={open=>{if(!action.busy)setReview(open);}} busy={action.busy} title="Save tax policy?"
   confirmLabel="Save tax policy" description={draft.active?"Eligible new quotes use this tax policy within its dates. Existing quotes do not change.":"This policy is saved without applying it to new quotes."} onConfirm={()=>void submit()}>
   <p className="text-sm text-ink">{version} · {taxBps===null?"—":(taxBps/100).toFixed(2)+"%"} · {draft.validFrom} to {draft.validTo}</p>
  </Confirm>
 </Card>;
}
