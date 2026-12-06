"use client";

import * as React from "react";
import {Button} from "@/components/ui";
import {useAdmin,Card,Alert,line,label,explain} from "@/features/admin-live/common";
import {api} from "@/services/api-client";

type Request={id:string;designName:string|null;createdAt:string;business:{displayName:string;archivedAt:string|null};
 estimate:{version:string;label:string;quantity:number;unitPaise:number;subtotalPaise:number;placeholderPricing?:boolean;distribution?:{city:string;areas:string[]}}};
type Queue={requests:Request[];nextCursor:string|null};
const path="/admin/studio/quote-requests";
const currency=new Intl.NumberFormat("en-IN",{style:"currency",currency:"INR"});

export function StudioReviewQueue(){
 const {session}=useAdmin();
 const [queue,setQueue]=React.useState<Queue|null>(null);
 const [error,setError]=React.useState("");
 const [notice,setNotice]=React.useState("");
 const [busy,setBusy]=React.useState(false);
 const csrfToken=session.csrfToken;
 React.useEffect(()=>{
  const controller=new AbortController();
  void api<Queue>(path,{signal:controller.signal}).then(setQueue)
    .catch(e=>{if(!controller.signal.aborted)setError(explain(e));});
  return ()=>controller.abort();
 },[]);
 async function navigate(cursor?:string){
  setBusy(true);setError("");
  try{setQueue(await api<Queue>(path+(cursor?"?cursor="+encodeURIComponent(cursor):"")));}
  catch(e){setError(explain(e));}
  finally{setBusy(false);}
 }
 async function decide(id:string,decision:"REVIEWED"|"DECLINED",reason:string){
  setNotice("");setError("");setBusy(true);
  try{
   await api(path+"/"+encodeURIComponent(id)+"/review",{method:"POST",csrfToken,body:{decision,reason}});
   setQueue(prior=>prior&&{...prior,requests:prior.requests.filter(r=>r.id!==id)});
   setNotice("Decision recorded. No order, payment or fulfillment was initiated.");
  }catch(e){setError(explain(e));}
  finally{setBusy(false);}
 }
 return <Card title="Merchandise quote reviews">
  <div className="space-y-4">
   <p className="text-sm text-ink-muted">Review estimate snapshots. This queue does not approve production, collect payment or contact a supplier.</p>
   {error&&<Alert type="error">{error}</Alert>}
   {notice&&<Alert type="success">{notice}</Alert>}
   {!queue&&!error&&<p role="status">Loading review requests…</p>}
   {queue&&queue.requests.length===0&&<p>No requests awaiting review on this page.</p>}
   {queue?.requests.map(item=><Review key={item.id} row={item} onDecision={decide} busy={busy}/>)}
   {queue&&<div className="flex flex-wrap gap-2">
    <Button type="button" variant="outline" onClick={()=>void navigate()} disabled={busy}>Refresh queue</Button>
    {queue.nextCursor&&<Button type="button" variant="outline" onClick={()=>void navigate(queue.nextCursor??undefined)} disabled={busy}>Next requests</Button>}
   </div>}
  </div>
 </Card>;
}

function Review({row,onDecision,busy}:{row:Request;onDecision:(id:string,decision:"REVIEWED"|"DECLINED",reason:string)=>Promise<void>;busy:boolean}){
 const [reason,setReason]=React.useState("");
 const amount=currency.format(row.estimate.subtotalPaise/100);
 return <div className="space-y-3 rounded-lg border border-line p-4">
  <h3 className="font-bold text-ink">{row.business.displayName}{row.designName?" · "+row.designName:""}</h3>
  <p className="text-sm text-ink-muted">{row.estimate.label} · {row.estimate.quantity.toLocaleString("en-IN")} units · {amount} excluding tax and delivery · {row.estimate.placeholderPricing?"Placeholder prices":"Catalogue "+row.estimate.version}</p>
  {row.estimate.distribution&&<p className="text-sm text-ink-muted">Requested in {row.estimate.distribution.city}: {row.estimate.distribution.areas.join(", ")}</p>}
  <label className={label}>Decision reason<textarea className={line} value={reason} maxLength={320} onChange={e=>setReason(e.target.value)} disabled={busy}/></label>
  <div className="flex flex-wrap gap-2">
   <Button type="button" onClick={()=>void onDecision(row.id,"REVIEWED",reason.trim())} disabled={busy||row.business.archivedAt!==null||reason.trim().length<5}>Mark reviewed</Button>
   <Button type="button" variant="outline" onClick={()=>void onDecision(row.id,"DECLINED",reason.trim())} disabled={busy||reason.trim().length<5}>Decline request</Button>
  </div>
 </div>;
}
