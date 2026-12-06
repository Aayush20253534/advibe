"use client";

import * as React from "react";
import {api,newIdempotencyKey} from "@/services/api-client";
import {formatDate,message,Notice,primary,secondary,type Quote} from "./common";

type Preview={
 holdId:string|null;expiresAt:string|null;expired:boolean;tokens:string;
 balanceTokens:string;confirmed:boolean;
};
type Confirm={holdId:string;tokens:string;confirmed:boolean};

export function TokenBooking({quote,csrfToken,onBalanceChange}:{
 quote:Quote;csrfToken:string;onBalanceChange:()=>void;
}){
 const [preview,setPreview]=React.useState<Preview|null>(null);
 const [busy,setBusy]=React.useState(false),[error,setError]=React.useState("");
 const holdKey=React.useRef<string|null>(null);
 const confirmation=React.useRef<{request:string;key:string}|null>(null);
 const root="/reservations/holds";
 const review=()=>api<Preview>("/pricing/quotes/"+encodeURIComponent(quote.id)+"/token-booking");
 const sufficient=preview?BigInt(preview.balanceTokens)>=BigInt(preview.tokens):false;

 async function prepare(){
  if(busy)return;
  setBusy(true);setError("");
  try{
   let next=await review();
   if(!next.holdId&&!next.expired&&BigInt(next.balanceTokens)>=BigInt(next.tokens)){
    const key=holdKey.current??(holdKey.current=newIdempotencyKey());
    await api(root,{method:"POST",csrfToken,idempotencyKey:key,
     body:{campaignId:quote.campaignId,quoteId:quote.id,screenIds:quote.screenIds}});
    next=await review();
   }
   if(!next.holdId)holdKey.current=null;
   setPreview(next);
  }catch(e){setError(message(e));}finally{setBusy(false);}
 }
 async function confirm(){
  if(!preview?.holdId||preview.confirmed||preview.expired||!sufficient||busy)return;
  const path=root+"/"+encodeURIComponent(preview.holdId)+"/token-redemption";
  const request=path+":"+preview.tokens;
  if(confirmation.current?.request!==request)
   confirmation.current={request,key:newIdempotencyKey()};
  setBusy(true);setError("");
  try{
   const receipt=await api<Confirm>(path,{method:"POST",csrfToken,
    idempotencyKey:confirmation.current.key,body:{expectedTokens:preview.tokens}});
   if(!receipt.confirmed)throw new Error("Booking confirmation was not returned.");
   setPreview({...preview,confirmed:true,tokens:receipt.tokens});
   onBalanceChange();
  }catch(e){
   setError(message(e));
   try{const current=await review();setPreview(current);if(current.confirmed)onBalanceChange();}
   catch{/* Keep the original actionable error. */}
  }finally{setBusy(false);}
 }
 async function release(){
  if(!preview?.holdId||preview.confirmed||busy)return;
  setBusy(true);setError("");
  try{
   await api(root+"/"+encodeURIComponent(preview.holdId),{method:"DELETE",csrfToken});
   holdKey.current=null;confirmation.current=null;setPreview(null);
  }catch(e){setError(message(e));}finally{setBusy(false);}
 }
 return <div className="mt-4 space-y-2 border-t border-line pt-3" aria-label="Book with operating tokens">
  {!preview&&<button type="button" className={secondary} onClick={()=>void prepare()} disabled={busy}>
   {busy?"Checking…":"Review token booking"}
  </button>}
  {preview?.confirmed&&<Notice kind="success">Booking confirmed. {preview.tokens} operating tokens deducted.</Notice>}
  {preview&&!preview.confirmed&&<>
   <p className="text-sm"><strong>{preview.tokens} operating tokens</strong> required · {preview.balanceTokens} available</p>
   {preview.expiresAt&&<p className="text-xs text-ink-muted">Hold expires {formatDate(preview.expiresAt)}.</p>}
   {preview.expired?<Notice kind="warning">This quote has expired. Request a new one.</Notice>:
    !sufficient?<Notice kind="warning">Not enough operating tokens. Contact your admin for a grant.</Notice>:null}
   <div className="flex flex-wrap gap-2">
    {preview.holdId&&<><button type="button" className={primary} onClick={()=>void confirm()}
     disabled={busy||preview.expired||!sufficient}>Confirm and use {preview.tokens} tokens</button>
     <button type="button" className={secondary} onClick={()=>void release()} disabled={busy}>Release hold</button></>}
    <button type="button" className={secondary} onClick={()=>void prepare()} disabled={busy}>Refresh availability</button>
   </div>
  </>}
  {error&&<Notice kind="error">{error}</Notice>}
 </div>;
}
