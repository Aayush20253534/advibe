"use client";

import * as React from "react";
import Link from "next/link";
import {ArrowLeft,ClipboardList,RefreshCw,ShieldCheck} from "lucide-react";
import {Button,Dialog,StatusBadge} from "@/components/ui";
import {ADMIN_LOGIN,ADMIN_ROOT} from "@/lib/admin-paths.mjs";
import {ApiError} from "@/services/api-client";
import {Alert,Card,Table,api,explain,label,line,newIdempotencyKey,secondary,useAdmin} from "./common";

const ordersPath="/admin/campaign-slots/bma-holds";
const validReason=(reason:string)=>reason.length>=12&&reason.length<=240&&!/\p{C}/u.test(reason);
function units(value:string|number|null|undefined){
 try{return value==null?"—":BigInt(value).toLocaleString("en-IN");}catch{return "—";}
}
const formatTime=new Intl.DateTimeFormat("en-IN",{dateStyle:"medium",timeStyle:"short",timeZone:"Asia/Kolkata"});
function when(value:string|null|undefined){
 return value&&Number.isFinite(Date.parse(value))?<time dateTime={value}>{formatTime.format(new Date(value))} IST</time>:"—";
}

type Decision="APPROVED"|"REJECTED";
type OrderStatus="PENDING_REVIEW"|"APPROVED_WAITING_FOR_SCREENS"|"REJECTED"|"CANCELLED"|"EXPIRED";
const states:Record<OrderStatus,{label:string;tone:"warning"|"info"|"danger"|"neutral"}>={
 PENDING_REVIEW:{label:"Pending review",tone:"warning"},
 APPROVED_WAITING_FOR_SCREENS:{label:"Approved · waiting for screens",tone:"info"},
 REJECTED:{label:"Rejected · hold released",tone:"danger"},
 CANCELLED:{label:"Cancelled · hold released",tone:"neutral"},
 EXPIRED:{label:"Expired · hold released",tone:"neutral"},
};
type Snapshot={
 cityName?:string;areaName?:string;creativeTitle?:string;qrDestinationUrl?:string;startDate?:string;endDate?:string;durationSeconds?:number;
 window?:{start?:string;end?:string;timeZone?:string};estimate?:{screenCount?:number;totalSlots?:number};
};
type Order={
 id:string;campaignId:string;campaignTitle:string;businessId:string;businessDisplayName:string;status:OrderStatus;
 heldBma:string;submittedWithPendingMedia?:boolean;createdAt:string;expiresAt:string;decidedAt:string|null;decisionReason:string|null;snapshot:Snapshot|null;holdOnly:boolean;
};
type Proposal={key:string;row:Order;decision:Decision;reason:string};
const statusOf=(state:OrderStatus)=>states[state]??{label:"Unknown status",tone:"warning" as const};

export function SlotOrderReview({campaignId}:{campaignId?:string}={}){
 const {session}=useAdmin();
 const [filter,setFilter]=React.useState<OrderStatus|"">(campaignId?"":"PENDING_REVIEW");
 const [revision,setRevision]=React.useState(0);
 const [data,setData]=React.useState<{key:string;orders?:Order[];error?:string;canReject?:boolean}>({key:""});
 const [selected,setSelected]=React.useState<Order|null>(null);
 const [decision,setDecision]=React.useState<Decision>("APPROVED");
 const [draftReason,setDraftReason]=React.useState("");
 const [proposal,setProposal]=React.useState<Proposal|null>(null);
 const [busy,setBusy]=React.useState(false);
 const [uncertain,setUncertain]=React.useState(false);
 const [modalError,setModalError]=React.useState("");
 const [result,setResult]=React.useState<{tone:"success"|"error";text:string;verifyHref?:string}|null>(null);
 const inFlight=React.useRef(false);
 const key=filter+":"+revision;
 const initiallyOpened=React.useRef(false);
 const reload=()=>setRevision(value=>value+1);
 React.useEffect(()=>{
  const controller=new AbortController();
  const query=new URLSearchParams();
  if(filter)query.set("status",filter);
  if(campaignId)query.set("campaignId",campaignId);
  const path=ordersPath+(query.size?"?"+query:"");
  void api<{orders:Order[];canReject?:boolean}>(path,{signal:controller.signal})
   .then(value=>{
    if(controller.signal.aborted)return;
    if(!Array.isArray(value.orders)||value.orders.some(row=>typeof row.holdOnly!=="boolean"))throw Error("The server returned an invalid slot orders response.");
    if(campaignId&&!initiallyOpened.current){
     initiallyOpened.current=true;
     setSelected(value.orders.find(o=>o.campaignId===campaignId)??null);
    }
    setData({key,orders:value.orders,canReject:value.canReject!==false});
   })
   .catch(error=>{if(!controller.signal.aborted)setData({key,error:explain(error)});});
  return ()=>controller.abort();
 },[campaignId,filter,key]);
 const ready=data.key===key;
 const orders=ready?data.orders:undefined;
 const details=selected&&(orders?.find(order=>order.id===selected.id)??selected);
 const reason=draftReason.trim();
 function close(){
  if(inFlight.current||uncertain)return;
  setProposal(null);setModalError("");
 }
 async function submit(){
  if(!proposal||inFlight.current)return;
  inFlight.current=true;setBusy(true);setModalError("");
  try{
   const {row,decision,reason,key}=proposal;
   const resolved=await api<Order>(ordersPath+"/"+encodeURIComponent(row.id)+"/decision",{
    method:"POST",csrfToken:session.csrfToken,idempotencyKey:key,body:{decision,reason},
   });
   const expected=decision==="APPROVED"?"APPROVED_WAITING_FOR_SCREENS":"REJECTED";
   const movedAfterApproval=decision==="APPROVED"&&["EXPIRED","CANCELLED"].includes(resolved.status);
   if(typeof resolved.holdOnly!=="boolean"||resolved.id!==row.id||(resolved.status!==expected&&!movedAfterApproval))
    throw Error("The server did not confirm the slot order decision.");
   setSelected(resolved);reload();
   setResult({tone:"success",text:movedAfterApproval?"This order is no longer active. The hold has been released; any unexpired credits are available again.":decision==="APPROVED"
    ?resolved.holdOnly?"Order approved. BMA remains on hold and the order is waiting for screens. No playback was started.":"Paid campaign approved. Playback queues automatically for the next eligible screen in the scheduled window."
     :resolved.holdOnly?"Order rejected and the BMA hold released. Any credits that have not expired are available again.":"Campaign rejected. Applicable BMA was refunded."});
   setProposal(null);setUncertain(false);setDraftReason("");
  }catch(error){
   const unknown=!(error instanceof ApiError)||error.status>=500||error.status===408;
   setUncertain(unknown);
   if(unknown){setModalError(explain(error)+" The result is unconfirmed. Retry the same request to avoid applying it twice.");}
   else{
    setProposal(null);reload();
    const verifyHref=error instanceof ApiError&&error.code==="MFA_REQUIRED"
     ?ADMIN_LOGIN+"?verify=authenticator&next="+encodeURIComponent(window.location.pathname+window.location.search):undefined;
    setResult({tone:"error",text:explain(error),verifyHref});
   }
  }finally{inFlight.current=false;setBusy(false);}
 }
 const status=<label className={label+" w-full max-w-xs"}>Order status
  <select aria-label="Order status" className={line} value={filter} onChange={event=>{setFilter(event.target.value as OrderStatus|"");setSelected(null);setDraftReason("");}}>
   <option value="PENDING_REVIEW">Pending review</option>
   <option value="APPROVED_WAITING_FOR_SCREENS">Approved · waiting for screens</option>
   <option value="REJECTED">Rejected</option>
   <option value="CANCELLED">Cancelled</option>
   <option value="EXPIRED">Expired</option>
   <option value="">All slot orders</option>
  </select>
 </label>;
 return <div className="space-y-5">
  <div className="rounded-xl border border-line bg-surface p-5 sm:p-7">
   <div className="flex flex-wrap items-center justify-between gap-3">
    <StatusBadge tone="info"><ShieldCheck size={15} aria-hidden="true"/> BMA campaign review</StatusBadge>
    <Link href={ADMIN_ROOT+"/approvals"} className={secondary}><ArrowLeft size={15} aria-hidden="true"/> Back to approvals</Link>
   </div>
   <p className="mt-4 max-w-3xl text-sm text-ink-muted">Review the campaign and its planned slots. Approved paid campaigns queue for eligible screens during the booked window. Rejection returns applicable BMA; older hold-only orders remain held until released.</p>
  </div>
  {result&&<Alert type={result.tone}>{result.text}{result.verifyHref&&<Link className="ml-2 font-semibold underline" href={result.verifyHref}>Verify Admin authenticator</Link>}</Alert>}
  <Card title="Campaign slot orders" tools={<Button type="button" variant="outline" size="sm" disabled={!ready} onClick={reload}><RefreshCw size={15} aria-hidden="true"/> Refresh orders</Button>}>
   <div className="flex flex-wrap items-end justify-between gap-3">
    {status}
    {campaignId&&<Link className={secondary} href={ADMIN_ROOT+"/approvals/slot-orders"}>See all slot orders</Link>}
    <p className="text-xs text-ink-muted">Up to 100 recent orders. Amounts shown in BMA, not rupees.</p>
   </div>
   {!ready?<p role="status" className="text-sm text-ink-muted">Loading slot orders…</p>
    :data.error?<Alert type="error">{data.error}</Alert>
    :!orders?.length?<p className="bma-admin-empty text-sm text-ink-muted">No slot orders match this status.</p>
    :<Table caption="Campaign slot orders" rows={orders} rowKey={row=>row.id} cols={[
      {key:"campaign",header:"Campaign and business",cell:row=><div className="min-w-36 max-w-52 break-words"><strong>{row.campaignTitle}</strong><p className="text-xs text-ink-muted">{row.businessDisplayName||row.businessId}</p></div>},
      {key:"status",header:"Status",cell:row=><StatusBadge tone={statusOf(row.status).tone}>{statusOf(row.status).label}</StatusBadge>},
      {key:"held",header:"Amount (BMA)",numeric:true,cell:row=>units(row.heldBma)},
      {key:"time",header:"Submitted",cell:row=>when(row.createdAt)},
      {key:"review",header:"Review",cell:row=><Button type="button" variant="outline" size="sm" aria-label={"Open order for "+row.campaignTitle} aria-expanded={details?.id===row.id} aria-controls="slot-order-details" onClick={()=>{
       setSelected(row);setDecision("APPROVED");setDraftReason("");setResult(null);
      }}>Open order</Button>},
     ]}/>}
   <div id="slot-order-details">
    {details&&<section className="space-y-4 rounded-xl border border-line bg-paper p-4 sm:p-5" aria-label="Slot order details">
     <div className="flex flex-wrap items-center justify-between gap-2">
      <h3 className="flex items-center gap-2 break-words text-base font-semibold text-ink"><ClipboardList size={17} className="shrink-0" aria-hidden="true"/>{details.campaignTitle}</h3>
      <StatusBadge tone={statusOf(details.status).tone}>{statusOf(details.status).label}</StatusBadge>
     </div>
     <dl className="grid gap-3 text-sm sm:grid-cols-2">
      <div><dt className="text-ink-muted">Business</dt><dd className="break-words">{details.businessDisplayName||"Business"}</dd><dd className="break-all font-mono text-xs text-ink-muted">{details.businessId}</dd></div>
      <div><dt className="text-ink-muted">Order reference</dt><dd className="break-all font-mono text-xs">{details.id}</dd></div>
      <div><dt className="text-ink-muted">{details.holdOnly?"Original hold (BMA)":"Paid (BMA)"}</dt><dd className="font-semibold">{units(details.heldBma)}</dd></div>
      <div><dt className="text-ink-muted">{details.holdOnly?"Hold expiry":"Review deadline"}</dt><dd>{when(details.expiresAt)}</dd></div>
      {details.decidedAt&&<div><dt className="text-ink-muted">Decision recorded</dt><dd>{when(details.decidedAt)}</dd></div>}
      {details.snapshot?.areaName&&<div><dt className="text-ink-muted">Area</dt><dd className="break-words">{details.snapshot.areaName}{details.snapshot.cityName?" · "+details.snapshot.cityName:""}</dd></div>}
      {details.snapshot?.creativeTitle&&<div><dt className="text-ink-muted">Creative</dt><dd className="break-words">{details.snapshot.creativeTitle}</dd></div>}
      {details.snapshot?.qrDestinationUrl&&<div className="min-w-0"><dt className="text-ink-muted">QR destination</dt><dd className="break-all">{details.snapshot.qrDestinationUrl}</dd></div>}
      {details.snapshot?.startDate&&details.snapshot?.endDate&&<div><dt className="text-ink-muted">Requested flight</dt><dd>{details.snapshot.startDate} to {details.snapshot.endDate}</dd>
       {details.snapshot.window?.start&&details.snapshot.window?.end&&<dd>{details.snapshot.window.start} to {details.snapshot.window.end} {details.snapshot.window.timeZone??""}</dd>}</div>}
      {typeof details.snapshot?.estimate?.totalSlots==="number"&&<div><dt className="text-ink-muted">Planned slots</dt><dd>{units(details.snapshot.estimate.totalSlots)} slots
       {typeof details.snapshot.durationSeconds==="number"?" · "+units(details.snapshot.durationSeconds)+" seconds each":""}
       {typeof details.snapshot.estimate.screenCount==="number"?" · "+units(details.snapshot.estimate.screenCount)+" planning screens":""}</dd></div>}
     </dl>
     {details.submittedWithPendingMedia&&<p className="text-sm text-ink-muted">{details.holdOnly ? "The private upload was pending checks at checkout. This decision approves the plan only." : "The private upload was pending checks at checkout. Approval checks that the campaign can use this exact video for its selected slot."}</p>}
     {details.decisionReason&&<p className="break-words text-sm"><span className="font-semibold">Decision reason: </span>{details.decisionReason}</p>}
     {details.status==="PENDING_REVIEW"&&ready&&orders?.some(order=>order.id===details.id)&&
      <form className="grid items-end gap-3 md:grid-cols-[minmax(11rem,auto)_minmax(0,1fr)_auto]" onSubmit={event=>{
       event.preventDefault();if(!validReason(reason))return;
       setModalError("");setUncertain(false);setResult(null);setProposal({key:newIdempotencyKey(),row:details,decision,reason});
      }}>
       <label className={label}>Decision <select aria-label="Decision" className={line} value={decision} onChange={event=>setDecision(event.target.value as Decision)}><option value="APPROVED">Approve, wait for screens</option><option value="REJECTED" disabled={data.canReject===false}>{data.canReject===false?"Reject (authenticator required)":"Reject and release BMA"}</option></select></label>
       <label className={label}>Decision reason <input className={line} value={draftReason} onChange={event=>setDraftReason(event.target.value)} minLength={12} maxLength={240} required/></label>
       <Button type="submit" disabled={!validReason(reason)}>Review decision</Button>
      </form>}
    </section>}
   </div>
  </Card>
  <Dialog open={proposal!==null} onOpenChange={open=>{if(!open)close();}}
   title={proposal?.decision==="REJECTED"?"Reject order and release BMA?":"Approve slot order?"}
   description={proposal?(proposal.decision==="REJECTED"
    ?proposal.row.holdOnly?`Reject “${proposal.row.campaignTitle}” and release its ${units(proposal.row.heldBma)} BMA hold. Expired credits are not restored.`:`Reject “${proposal.row.campaignTitle}” and refund its ${units(proposal.row.heldBma)} BMA payment.`
    :proposal.row.holdOnly?`Approve “${proposal.row.campaignTitle}” and keep BMA on hold. No physical screens will be assigned by this action.`:`Approve “${proposal.row.campaignTitle}” for playback on the next eligible screen in its scheduled window.`):undefined}
   footer={<>
    <Button type="button" variant="ghost" disabled={busy||uncertain} onClick={close}>Cancel</Button>
    <Button type="button" variant={proposal?.decision==="REJECTED"?"destructive":"primary"} loading={busy}
     onClick={()=>void submit()}>{uncertain?"Retry same request":"Confirm decision"}</Button>
   </>}>
   <p className="break-words text-sm text-ink-muted"><strong>Audit reason:</strong> {proposal?.reason}</p>
   {modalError&&<div className="mt-3"><Alert type="warning">{modalError}</Alert></div>}
  </Dialog>
 </div>;
}
