"use client";

import * as React from "react";
import {Button} from "@/components/ui";
import {useAdmin,Card,Alert,line,label,explain} from "@/features/admin-live/common";
import {api} from "@/services/api-client";

type Request={id:string;designName:string|null;status:"REQUESTED"|"REVIEWED";createdAt:string;business:{displayName:string;archivedAt:string|null};
 estimate:{version:string;label:string;quantity:number;unitPaise:number;subtotalPaise:number;placeholderPricing?:boolean;distribution?:{city:string;areas:string[]}}};
type Queue={requests:Request[];nextCursor:string|null};
const path="/admin/studio/quote-requests";
const currency=new Intl.NumberFormat("en-IN",{style:"currency",currency:"INR"});

function quotePaise(amount:string){
 const matched=/^([0-9]{1,10})(?:\.([0-9]{1,2}))?$/.exec(amount.trim());
 if(!matched)return null;
 const paise=BigInt(matched[1])*BigInt(100)+BigInt((matched[2]??"").padEnd(2,"0"));
 return paise>BigInt(0)&&paise<=BigInt("100000000000")?paise.toString():null;
}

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
   setQueue(prior=>prior&&{...prior,requests:decision==="DECLINED"?prior.requests.filter(r=>r.id!==id):
    prior.requests.map(r=>r.id===id?{...r,status:"REVIEWED"}:r)});
   setNotice("Decision recorded. No order, payment or fulfillment was initiated.");
  }catch(e){setError(explain(e));}
  finally{setBusy(false);}
 }
 async function issue(id:string,totalPaise:string,terms:string){
  setNotice("");setError("");setBusy(true);
  try{
   await api(path+"/"+encodeURIComponent(id)+"/final-quote",{method:"POST",csrfToken,body:{totalPaise,terms}});
   setQueue(prior=>prior&&{...prior,requests:prior.requests.filter(r=>r.id!==id)});
   setNotice("Final quote issued for seven days. No payment or fulfillment was initiated.");
  }catch(e){setError(explain(e));}
  finally{setBusy(false);}
 }
 return <Card title="Merchandise quote reviews">
  <div className="space-y-4">
   <p className="text-sm text-ink-muted">Review estimate snapshots and issue an all-inclusive final quote. Only the advertiser can confirm payment in Design Studio. Issuing a quote does not schedule production or distribution.</p>
   {error&&<Alert type="error">{error}</Alert>}
   {notice&&<Alert type="success">{notice}</Alert>}
   {!queue&&!error&&<p role="status">Loading review requests…</p>}
   {queue&&queue.requests.length===0&&<p>No requests awaiting review on this page.</p>}
   {queue?.requests.map(item=><Review key={item.id} row={item} onDecision={decide} onIssue={issue} busy={busy}/>)}
   {queue&&<div className="flex flex-wrap gap-2">
    <Button type="button" variant="outline" onClick={()=>void navigate()} disabled={busy}>Refresh queue</Button>
    {queue.nextCursor&&<Button type="button" variant="outline" onClick={()=>void navigate(queue.nextCursor??undefined)} disabled={busy}>Next requests</Button>}
   </div>}
  </div>
 </Card>;
}

function Review({row,onDecision,onIssue,busy}:{row:Request;onDecision:(id:string,decision:"REVIEWED"|"DECLINED",reason:string)=>Promise<void>;
 onIssue:(id:string,totalPaise:string,terms:string)=>Promise<void>;busy:boolean}){
 const [reason,setReason]=React.useState(""),[finalPrice,setFinalPrice]=React.useState(""),[terms,setTerms]=React.useState("");
 const totalPaise=quotePaise(finalPrice);
 const amount=currency.format(row.estimate.subtotalPaise/100);
 return <div className="space-y-3 rounded-lg border border-line p-4">
  <h3 className="font-bold text-ink">{row.business.displayName}{row.designName?" · "+row.designName:""}</h3>
  <p className="text-sm text-ink-muted">{row.estimate.label} · {row.estimate.quantity.toLocaleString("en-IN")} units · {amount} excluding tax and delivery · {row.estimate.placeholderPricing?"Placeholder prices":"Catalogue "+row.estimate.version}</p>
  {row.estimate.distribution&&<p className="text-sm text-ink-muted">Requested in {row.estimate.distribution.city}: {row.estimate.distribution.areas.join(", ")}</p>}
  {row.business.archivedAt===null&&<form className="space-y-3 rounded-lg border border-line bg-surface p-3" onSubmit={e=>{
    e.preventDefault();if(totalPaise&&terms.trim().length>=10)void onIssue(row.id,totalPaise,terms.trim());
  }}>
   <label className={label}>Final INR total (incl. tax and distribution)<input className={line} inputMode="decimal" value={finalPrice}
    maxLength={13} onChange={e=>setFinalPrice(e.target.value)} disabled={busy} placeholder="Enter final total from approved pricing" required/></label>
   <label className={label}>Quote terms shown to the advertiser<textarea className={line} value={terms} maxLength={320}
    onChange={e=>setTerms(e.target.value)} disabled={busy} placeholder="Describe included quantities, tax and distribution terms" minLength={10} required/></label>
   <Button type="submit" disabled={busy||!totalPaise||terms.trim().length<10}>Issue final quote</Button>
   <p className="text-xs text-ink-muted">Payable for seven days. Sample estimate values are not copied into the final quote.</p>
  </form>}
  {row.status==="REQUESTED"&&<>
   <label className={label}>Decision reason<textarea className={line} value={reason} maxLength={320} onChange={e=>setReason(e.target.value)} disabled={busy}/></label>
   <div className="flex flex-wrap gap-2">
    <Button type="button" variant="outline" onClick={()=>void onDecision(row.id,"REVIEWED",reason.trim())} disabled={busy||row.business.archivedAt!==null||reason.trim().length<5}>Mark reviewed only</Button>
    <Button type="button" variant="outline" onClick={()=>void onDecision(row.id,"DECLINED",reason.trim())} disabled={busy||reason.trim().length<5}>Decline request</Button>
   </div>
  </>}
 </div>;
}
