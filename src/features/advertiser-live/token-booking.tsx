"use client";

import * as React from "react";
import {api,newIdempotencyKey} from "@/services/api-client";
import {formatDate,message,Notice,primary,secondary,type Quote} from "./common";

type Preview={
 holdId:string|null;expiresAt:string|null;expired:boolean;tokens:string;
 balanceTokens:string;confirmed:boolean;bmaCredits?:string;balanceBma?:string;bmaSpendEnabled?:boolean;
};
type Confirm={holdId:string;tokens:string;bmaCredits?:string;confirmed:boolean};

export function TokenBooking({quote,csrfToken,onBalanceChange}:{
 quote:Quote;csrfToken:string;onBalanceChange:()=>void;
}){
 const [preview,setPreview]=React.useState<Preview|null>(null);
 const [busy,setBusy]=React.useState(false),[error,setError]=React.useState("");
 const [useBma,setUseBma]=React.useState(false);
 const holdKey=React.useRef<string|null>(null);
 const confirmation=React.useRef<{request:string;key:string}|null>(null);
 const root="/reservations/holds";
 const review=(applyBma:boolean)=>api<Preview>("/pricing/quotes/"+encodeURIComponent(quote.id)+"/token-booking"+(applyBma?"?useBma=true":""));
 const sufficient=preview?BigInt(preview.balanceTokens)>=BigInt(preview.tokens):false;

 async function prepare(applyBma=useBma){
  if(busy)return;
  const prior=useBma;
  setUseBma(applyBma);setBusy(true);setError("");
  try{
   let next=await review(applyBma);
   if(!next.holdId&&!next.expired&&BigInt(next.balanceTokens)>=BigInt(next.tokens)){
    const key=holdKey.current??(holdKey.current=newIdempotencyKey());
    await api(root,{method:"POST",csrfToken,idempotencyKey:key,
     body:{campaignId:quote.campaignId,quoteId:quote.id,screenIds:quote.screenIds}});
    next=await review(applyBma);
   }
   if(!next.holdId)holdKey.current=null;
   setPreview(next);setUseBma(applyBma&&next.bmaSpendEnabled===true);
  }catch(e){setUseBma(prior);setError(message(e));}finally{setBusy(false);}
 }
 async function confirm(){
  if(!preview?.holdId||preview.confirmed||preview.expired||!sufficient||busy)return;
  const path=root+"/"+encodeURIComponent(preview.holdId)+"/token-redemption";
  const credits=preview.bmaCredits??"0";
  const request=path+":"+preview.tokens+":"+(useBma?credits:"tokens-only");
  if(confirmation.current?.request!==request)
   confirmation.current={request,key:newIdempotencyKey()};
  setBusy(true);setError("");
  try{
   const receipt=await api<Confirm>(path,{method:"POST",csrfToken,
    idempotencyKey:confirmation.current.key,body:{expectedTokens:preview.tokens,
     ...(useBma?{useBma:true,expectedBmaCredits:credits}:{})}});
   if(!receipt.confirmed)throw new Error("Booking confirmation was not returned.");
   setPreview({...preview,confirmed:true,tokens:receipt.tokens,bmaCredits:receipt.bmaCredits});
   if(BigInt(receipt.bmaCredits??"0")>BigInt(0))window.dispatchEvent(new Event("bma:wallet-updated"));
   onBalanceChange();
  }catch(e){
   setError(message(e));
   try{
    const current=await review(useBma);setPreview(current);setUseBma(useBma&&current.bmaSpendEnabled===true);
    if(current.confirmed){
     if(BigInt(current.bmaCredits??"0")>BigInt(0))window.dispatchEvent(new Event("bma:wallet-updated"));
     onBalanceChange();
    }
   }
   catch{/* Keep the original actionable error. */}
  }finally{setBusy(false);}
 }
 async function release(){
  if(!preview?.holdId||preview.confirmed||busy)return;
  setBusy(true);setError("");
  try{
   await api(root+"/"+encodeURIComponent(preview.holdId),{method:"DELETE",csrfToken});
   holdKey.current=null;confirmation.current=null;setPreview(null);setUseBma(false);
  }catch(e){setError(message(e));}finally{setBusy(false);}
 }
 return <div className="mt-4 space-y-2 border-t border-line pt-3" aria-label="Campaign booking funds">
  {!preview&&<button type="button" className={secondary} onClick={()=>void prepare()} disabled={busy}>
   {busy?"Checking…":"Review token booking"}
  </button>}
  {preview?.confirmed&&<Notice kind="success">Booking confirmed. {preview.tokens} operating tokens deducted.{BigInt(preview.bmaCredits??"0")>BigInt(0)&&` ${preview.bmaCredits} BMA credits used.`}</Notice>}
  {preview&&!preview.confirmed&&<>
   {preview.bmaSpendEnabled&&<label className="flex items-start gap-2 rounded-lg border border-line p-3 text-sm">
    <input type="checkbox" checked={useBma} onChange={e=>void prepare(e.target.checked)}
     disabled={busy||preview.expired||(!useBma&&BigInt(preview.balanceBma??"0")===BigInt(0))} className="mt-0.5"/>
    <span><strong>Apply BMA credits</strong><br/><span className="text-ink-muted">{preview.balanceBma??"0"} BMA available · 1 BMA = ₹1 toward this campaign</span></span>
   </label>}
   <p className="text-sm"><strong>{preview.tokens} operating tokens</strong> required · {preview.balanceTokens} available</p>
   {useBma&&!busy&&BigInt(preview.bmaCredits??"0")>BigInt(0)&&<p className="text-sm"><strong>{preview.bmaCredits} BMA credits</strong> applied · ₹{preview.bmaCredits} off the campaign total</p>}
   {preview.expiresAt&&<p className="text-xs text-ink-muted">Hold expires {formatDate(preview.expiresAt)}.</p>}
   {preview.expired?<Notice kind="warning">This quote has expired. Request a new one.</Notice>:
    !sufficient?<Notice kind="warning">Not enough operating tokens. Contact your admin for a grant.</Notice>:null}
   <div className="flex flex-wrap gap-2">
    {preview.holdId&&<><button type="button" className={primary} onClick={()=>void confirm()}
     disabled={busy||preview.expired||!sufficient}>Confirm and use {preview.tokens} tokens{useBma&&BigInt(preview.bmaCredits??"0")>BigInt(0)&&` + ${preview.bmaCredits} BMA`}</button>
     <button type="button" className={secondary} onClick={()=>void release()} disabled={busy}>Release hold</button></>}
    <button type="button" className={secondary} onClick={()=>void prepare()} disabled={busy}>Refresh availability</button>
   </div>
  </>}
  {error&&<Notice kind="error">{error}</Notice>}
 </div>;
}
