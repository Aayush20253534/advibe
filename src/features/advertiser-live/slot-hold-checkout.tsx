"use client";

import * as React from "react";
import { ShieldCheck, LockKeyhole, Wallet } from "lucide-react";
import { ApiError, api, newIdempotencyKey } from "@/services/api-client";
import { formatDate, message, money, Notice, Panel, primary, secondary, useAuth } from "./common";

type Estimate={
 estimatedTotalPaise:number;unitPricePaise:number;screenCount:number;slotsPerDay:number;
 totalSlots:number;activeDays:number;slotDurationSeconds:number;
};
type Hold={
 id:string;holdOnly:boolean;payment?:{status:"PAID"|"REFUNDED"|null};deliveryState?:"running"|"completed"|null;status:"PENDING_REVIEW"|"APPROVED_WAITING_FOR_SCREENS"|"REJECTED"|"CANCELLED"|"EXPIRED";heldBma:string;
 expiresAt:string;decidedAt:string|null;decisionReason:string|null;submittedWithPendingMedia?:boolean;
};
type HoldPreview={
 holdOnly:boolean;availableBma:string;campaignRevision:number;estimate:Estimate|null;
 requiredBma:string|null;quote:string|null;canCheckout:boolean;reason:string|null;order:Hold|null;awaitingCreativeChecks?:boolean;
};
type Loaded={version:number;data:HoldPreview|null;error:string};
const asBma=(value:string)=>/^\d+$/.test(value)?BigInt(value).toLocaleString("en-IN")+" BMA":"Unavailable";
const count=(n:number)=>n.toLocaleString("en-IN");

function LockedCheckout({error,onRetry}:{error:string;onRetry:()=>void}){
 return <Panel title="Slot campaign checkout">
  <p className="text-sm text-ink-muted">{error?"Checkout didn’t load. This attempt did not place a BMA hold.":"BMA checkout is not available for this campaign."}</p>
  <button type="button" disabled className={secondary}>Rupee funds (unavailable)</button>
  {error&&<Notice kind="warning">{error} <button type="button" className="font-semibold underline" onClick={onRetry}>Try again</button></Notice>}
 </Panel>;
}
const holdStatus={
 PENDING_REVIEW:"Pending admin review",
 APPROVED_WAITING_FOR_SCREENS:"Approved · waiting for screen assignment",
 REJECTED:"Rejected by admin",
 CANCELLED:"Hold canceled",
 EXPIRED:"Hold expired",
};
const holdExpiry=(date:string)=>new Intl.DateTimeFormat("en-IN",{
 timeZone:"Asia/Kolkata",dateStyle:"medium",timeStyle:"short",
}).format(new Date(date));

function HoldStatus({hold}:{hold:Hold}){
 const released=hold.status==="REJECTED"||hold.status==="CANCELLED"||hold.status==="EXPIRED";
 return <div className="space-y-2 rounded-xl border border-line p-4" role="status">
  <p className="font-semibold text-ink">{hold.deliveryState==="running"?"Running":hold.deliveryState==="completed"?"Completed":holdStatus[hold.status]}</p>
  {released?<p className="text-sm font-semibold text-ink">{asBma(hold.heldBma)} {hold.holdOnly?"released back":"refunded"} to your available balance.</p>:
   <p className="text-sm text-ink-muted">{hold.holdOnly?<>{asBma(hold.heldBma)} is on hold until {holdExpiry(hold.expiresAt)} IST. This is not a completed payment.</>:<>{asBma(hold.heldBma)} paid. Your payment appears under Billing &amp; Payments.</>}</p>}
  {hold.submittedWithPendingMedia&&!released&&<p className="text-sm text-ink-muted">{hold.holdOnly?"Submitted with a private upload. Admin approval covers the plan only.":"Submitted with a private upload. Admin reviews the campaign and its video before playback."}</p>}
  {!hold.deliveryState&&<p className="text-sm text-ink-muted">{hold.holdOnly?"No screens have been booked. Your campaign is not running.":released?"This campaign will not run.":"Playback starts after approval when an eligible screen and slot are available."}</p>}
  {hold.decisionReason&&<p className="break-words text-sm text-ink-muted">Admin note: {hold.decisionReason}</p>}
  {hold.decidedAt&&<p className="text-xs text-ink-muted">Reviewed {formatDate(hold.decidedAt)}.</p>}
 </div>;
}

export function SlotHoldCheckout({campaignId,onHoldPlaced,onHoldReleased}:{campaignId:string;onHoldPlaced?:()=>void;onHoldReleased?:()=>void}){
 const {session}=useAuth();
 const [version,refresh]=React.useReducer((n:number)=>n+1,0);
 const [loaded,setLoaded]=React.useState<Loaded|null>(null);
 const [checked,setChecked]=React.useState(false);
 const [busy,setBusy]=React.useState(false);
 const [error,setError]=React.useState("");
 const [checkingReceipt,setCheckingReceipt]=React.useState(false);
 const unclear=React.useRef<{previousId:string|undefined;amount:string;holdOnly:boolean}|null>(null);
 const [orderOverride,setOrderOverride]=React.useState<Hold|null>(null);
 const inFlight=React.useRef(false);
 const action=React.useRef<{payload:string;key:string}|null>(null);
 const cancelAction=React.useRef<{holdId:string;key:string}|null>(null);
 const currentBalance=React.useRef<string|null>(null);
 const path="/campaign-slots/bma-hold/"+encodeURIComponent(campaignId);
 React.useEffect(()=>{
  const controller=new AbortController();
  void api<HoldPreview>(path,{signal:controller.signal}).then(data=>{
   if(controller.signal.aborted)return;
   setLoaded({version,data:typeof data?.holdOnly==="boolean"?data:null,error:""});
   if(typeof data?.holdOnly==="boolean"){
    const attempt=unclear.current;
    const receipt=data.order;
    if(attempt&&receipt&&receipt.id!==attempt.previousId&&receipt.heldBma===attempt.amount&&receipt.holdOnly===attempt.holdOnly){
     unclear.current=null;setCheckingReceipt(false);setError("");
    }
    if(currentBalance.current!==null&&currentBalance.current!==data.availableBma)window.dispatchEvent(new Event("bma:wallet-updated"));
    currentBalance.current=data.availableBma;
   }
   setOrderOverride(null);
   setChecked(false);
  }).catch(e=>{
   if(!controller.signal.aborted){
    setLoaded(previous=>({
     version,data:e instanceof ApiError&&(e.status===403||e.status===404)?null:previous?.data??null,
     error:e instanceof ApiError&&(e.status===403||e.status===404)?"":message(e)
    }));
    setChecked(false);
   }
  });
  return ()=>controller.abort();
 },[path,version]);
 const preview=loaded?.data;
 const order=orderOverride??preview?.order;
 const refreshing=loaded?.version!==version;
 const pay=preview?.holdOnly===false;
 const activeHold=order?.status==="PENDING_REVIEW"||order?.status==="APPROVED_WAITING_FOR_SCREENS";
 const canCheckout=!!(preview?.canCheckout&&preview.estimate&&preview.requiredBma&&preview.quote&&/^[1-9]\d*$/.test(preview.requiredBma)&&!activeHold&&!loaded?.error&&!refreshing&&!checkingReceipt);
 function reload(){setChecked(false);setError("");refresh();}
 async function confirm(e:React.FormEvent){
  e.preventDefault();
  if(!preview||!preview.requiredBma||!preview.quote||!canCheckout||!checked||inFlight.current)return;
  const body={expectedBma:preview.requiredBma,expectedRevision:preview.campaignRevision,expectedQuote:preview.quote};
  const payload=JSON.stringify([order?.id,body]);
  if(action.current?.payload!==payload)action.current={payload,key:newIdempotencyKey()};
  inFlight.current=true;setBusy(true);setError("");
  try{
   const result=await api<Hold>(path,{method:"POST",csrfToken:session.csrfToken,idempotencyKey:action.current.key,body});
   if(typeof result?.holdOnly!=="boolean"||!result.id)throw Error("Checkout confirmation was not returned. Refresh checkout status before retrying.");
   window.dispatchEvent(new Event("bma:wallet-updated"));
   setOrderOverride(result);
   onHoldPlaced?.();
  }catch(e){
   if(!(e instanceof ApiError)||e.status>=500||e.status===408){
    // A lost response is not proof of a failed debit. Look up the saved receipt
    // via GET and block further payment in this view until it is reconciled.
    unclear.current={previousId:order?.id,amount:body.expectedBma,holdOnly:preview.holdOnly};
    setCheckingReceipt(true);
   }else setError(message(e));
  }
  finally{inFlight.current=false;setBusy(false);setChecked(false);refresh();}
 }
 const canCancel=activeHold&&(order?.holdOnly!==false||order?.status==="PENDING_REVIEW");
 async function cancel(){
  if(!canCancel||!order||inFlight.current||refreshing)return;
  if(cancelAction.current?.holdId!==order.id)cancelAction.current={holdId:order.id,key:newIdempotencyKey()};
  inFlight.current=true;setBusy(true);setError("");
  try{
   const result=await api<Hold>(path+"/cancel",{method:"POST",csrfToken:session.csrfToken,idempotencyKey:cancelAction.current.key,body:{holdId:order.id}});
   if(typeof result?.holdOnly!=="boolean"||!result.id)throw Error("Cancellation wasn't confirmed. Refresh checkout status to check the hold.");
   setOrderOverride(result);
   window.dispatchEvent(new Event("bma:wallet-updated"));
   onHoldReleased?.();
  }catch(e){setError(message(e));}
  finally{inFlight.current=false;setBusy(false);refresh();}
 }
 return <section id="campaign-checkout" className="scroll-mt-24" aria-label="Slot campaign checkout">
  {!loaded?<Panel title="Slot campaign checkout"><p className="text-sm text-ink-muted" role="status">Checking checkout availability…</p></Panel>:!preview?<LockedCheckout error={loaded?.error??""} onRetry={reload}/>:<Panel title="BMA campaign checkout" description={pay?"Pay with BMA and send your campaign for review.":"Place a reversible hold on promotional BMA while your campaign is reviewed."}
   action={<button type="button" className={secondary} onClick={reload} disabled={busy||refreshing}>Refresh checkout status</button>}>
   <div className="flex items-start gap-2 rounded-xl border border-line bg-blue-50/60 p-3 text-sm font-semibold text-ink"><ShieldCheck size={18} className="shrink-0" aria-hidden="true"/><span>{pay?"BMA is deducted at checkout. If Admin rejects the campaign, the BMA is refunded.":"A hold lowers your available BMA temporarily. It is not a payment or a screen reservation."}</span></div>
   <p className="flex flex-wrap items-center gap-2 text-sm font-semibold text-ink"><Wallet size={18} aria-hidden="true"/> Promotional BMA balance: {asBma(preview.availableBma)} available</p>
   {order&&<HoldStatus hold={order}/>}
   {preview.awaitingCreativeChecks&&!activeHold&&<Notice kind="info">{pay?"You can pay and submit now. Admin reviews the campaign and its video before playback.":"You can place a real, refundable BMA hold now. Admin will review the plan, but the private upload cannot play on screens until it passes media checks."}</Notice>}
   {canCancel&&<button type="button" className={secondary} onClick={()=>void cancel()} disabled={busy||refreshing||!!loaded?.error}>{pay?"Cancel and refund BMA":"Cancel hold and release BMA"}</button>}
   {!activeHold&&preview.estimate&&<div className="space-y-3 rounded-xl border border-line p-4">
    <dl className="grid grid-cols-1 gap-3 text-sm sm:grid-cols-2">
     <div><dt className="text-ink-muted">{pay?"Pay with BMA":"BMA hold"}</dt><dd className="font-semibold">{preview.requiredBma?asBma(preview.requiredBma):"Unavailable"}</dd></div>
     <div><dt className="text-ink-muted">Estimate equivalent</dt><dd className="font-semibold">{money(preview.estimate.estimatedTotalPaise)} {pay?"equivalent":"(not charged)"}</dd></div>
     <div><dt className="text-ink-muted">Estimated slots</dt><dd className="font-semibold">{count(preview.estimate.totalSlots)} total · {count(preview.estimate.slotsPerDay)}/day</dd></div>
     <div><dt className="text-ink-muted">Scope</dt><dd className="font-semibold">{count(preview.estimate.screenCount)} screens · {count(preview.estimate.activeDays)} active days · {preview.estimate.slotDurationSeconds}s</dd></div>
    </dl>
   </div>}
   {!activeHold&&!canCheckout&&preview.reason&&<Notice kind="warning">{preview.reason}</Notice>}
   {checkingReceipt&&<Notice kind="warning">The payment response was interrupted. Use Refresh checkout status to check for your receipt. Do not pay again until the result is confirmed.</Notice>}
   {loaded?.error&&!checkingReceipt&&<Notice kind="error">{loaded.error}</Notice>}
   {error&&<Notice kind="error">{error}</Notice>}
   {canCheckout&&preview.requiredBma&&<form onSubmit={e=>void confirm(e)} className="grid gap-3">
    <label className="flex items-start gap-2 rounded-lg border border-line p-3 text-sm">
     <input type="checkbox" checked={checked} disabled={busy} onChange={e=>setChecked(e.target.checked)} className="mt-0.5"/>
     <span>{pay?"I agree to pay ":"I agree to temporarily hold "}<strong>{asBma(preview.requiredBma)}</strong> from my promotional balance {pay?"and submit for review.":"for admin review."}</span>
    </label>
    <div><button type="submit" className={primary} disabled={!checked||busy}>{pay?busy?"Paying with BMA…":"Pay with BMA":busy?"Placing BMA hold…":"Confirm BMA hold"}</button></div>
   </form>}
   <p className="text-xs text-ink-muted">{pay?"If the campaign is canceled or rejected before approval, or its review expires, applicable BMA is refunded.":"Uncaptured holds release automatically within 24 hours, or sooner if canceled or rejected."}</p>
   <button type="button" disabled className={secondary}><LockKeyhole size={15} aria-hidden="true"/> Rupee funds unavailable</button>
  </Panel>}
 </section>;
}
