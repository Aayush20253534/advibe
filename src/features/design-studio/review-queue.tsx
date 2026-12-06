"use client";

import * as React from "react";
import Link from "next/link";
import {ADMIN_ROOT} from "@/lib/admin-paths.mjs";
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
 async function issue(id:string,totalPaise:string,terms:string,artworkHandoffConfirmed:boolean){
  setNotice("");setError("");setBusy(true);
  try{
   await api(path+"/"+encodeURIComponent(id)+"/final-quote",{method:"POST",csrfToken,body:{totalPaise,terms,artworkHandoffConfirmed}});
   setQueue(prior=>prior&&{...prior,requests:prior.requests.filter(r=>r.id!==id)});
   setNotice("Final quote issued for seven days. No payment or fulfillment was initiated.");
  }catch(e){setError(explain(e));}
  finally{setBusy(false);}
 }
 return <Card title="Merchandise quote reviews">
  <div className="space-y-4">
   <p className="text-sm text-ink-muted">Review estimate snapshots and issue an all-inclusive final quote. Only the business owner can confirm BMA payment in Design Studio. Issuing a quote does not schedule production or distribution.</p>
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
 onIssue:(id:string,totalPaise:string,terms:string,artworkHandoffConfirmed:boolean)=>Promise<void>;busy:boolean}){
 const [reason,setReason]=React.useState(""),[finalPrice,setFinalPrice]=React.useState(""),[terms,setTerms]=React.useState("");
 const [artworkReceived,setArtworkReceived]=React.useState(false);
 const totalPaise=quotePaise(finalPrice);
 const wholeBma=totalPaise!==null&&BigInt(totalPaise)%BigInt(100)===BigInt(0);
 const quantityValid=Number.isInteger(row.estimate.quantity)&&row.estimate.quantity>=1000&&row.estimate.quantity<=100_000;
 const issueReady=wholeBma&&artworkReceived&&quantityValid&&terms.trim().length>=10;
 const amount=currency.format(row.estimate.subtotalPaise/100);
 return <div className="space-y-3 rounded-lg border border-line p-4">
  <h3 className="font-bold text-ink">{row.business.displayName}{row.designName?" · "+row.designName:""}</h3>
  <p className="text-sm text-ink-muted">{row.estimate.label} · {row.estimate.quantity.toLocaleString("en-IN")} units · {amount} excluding tax and delivery · {row.estimate.placeholderPricing?"Placeholder prices":"Catalogue "+row.estimate.version}</p>
  {row.estimate.distribution&&<p className="text-sm text-ink-muted">Requested in {row.estimate.distribution.city}: {row.estimate.distribution.areas.join(", ")}</p>}
  {row.business.archivedAt===null&&<form className="space-y-3 rounded-lg border border-line bg-surface p-3" onSubmit={e=>{
    e.preventDefault();if(totalPaise&&issueReady)void onIssue(row.id,totalPaise,terms.trim(),artworkReceived);
  }}>
   <div className="rounded-lg border border-line bg-paper p-3">
    <label className="flex items-start gap-2 text-sm font-medium text-ink">
     <input type="checkbox" className="mt-1 size-4 shrink-0" checked={artworkReceived} onChange={e=>setArtworkReceived(e.target.checked)}
      disabled={busy} aria-describedby={"studio-artwork-"+row.id} required />
     I&apos;ve received and verified the print-ready artwork for this request.
    </label>
    <p id={"studio-artwork-"+row.id} className="mt-2 break-words text-xs text-ink-muted">
     Find <code>Studio artwork for {row.id}</code> in <Link href={ADMIN_ROOT+"/support"} className="font-semibold underline">Support</Link>, or verify the print-ready file received through an authorized handoff. A local preview or design label isn&apos;t enough.
    </p>
   </div>
   <label className={label}>Final INR total (incl. tax and distribution)<input className={line} inputMode="numeric" value={finalPrice}
    maxLength={13} onChange={e=>setFinalPrice(e.target.value)} disabled={busy} placeholder="Enter final total from approved pricing" required/></label>
   <label className={label}>Quote terms shown to the advertiser<textarea className={line} value={terms} maxLength={320}
    onChange={e=>setTerms(e.target.value)} disabled={busy} placeholder="Describe included quantities, tax and distribution terms" minLength={10} required/></label>
   <Button type="submit" disabled={busy||!issueReady}>Issue final BMA quote</Button>
   <p className="text-xs text-ink-muted">Use whole rupees only (₹1 = 1 BMA). Payable for seven days. Sample estimate values aren&apos;t copied into the final quote.</p>
   {!quantityValid&&<p className="text-xs text-red-700">This request does not have a valid order quantity of at least 1,000 units.</p>}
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
