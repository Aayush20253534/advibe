"use client";
import * as React from "react";
import {api,ApiError,newIdempotencyKey} from "@/services/api-client";
import {Card,Alert,Confirm,explain,label,line,primary,AdminContext} from "./common";

type Business={id:string;displayName:string};
type Grant={id:string;tokens:string;reference:string};
export function AdminTokenGrants(){
 const {session}=React.useContext(AdminContext)!;
 const [mode,setMode]=React.useState<"loading"|"ready"|"off">("loading");
 const [businessId,setBusinessId]=React.useState(""),[quantity,setQuantity]=React.useState("");
 const [reference,setReference]=React.useState(""),[reason,setReason]=React.useState("");
 const [pending,setPending]=React.useState<{business:Business;tokens:number;reference:string;reason:string;key:string}|null>(null);
 const [busy,setBusy]=React.useState(false),[error,setError]=React.useState(""),[result,setResult]=React.useState("");
 React.useEffect(()=>{
  const controller=new AbortController();
  void api("/admin/token-grants",{signal:controller.signal}).then(()=>setMode("ready")).catch(e=>{
   if(!controller.signal.aborted){setMode("off");if(!(e instanceof ApiError&&e.code==="TOKENS_DISABLED"))setError(explain(e));}
  });
  return ()=>controller.abort();
 },[]);
 async function review(e:React.FormEvent){
  e.preventDefault(); if(busy)return;
  setBusy(true);setError("");setResult("");
  try{
   const {business}=await api<{business:Business}>("/admin/token-grants?businessId="+encodeURIComponent(businessId.trim()));
   setPending({business,tokens:Number(quantity),reference:reference.trim(),reason:reason.trim(),key:newIdempotencyKey()});
  }catch(err){setError(explain(err));}finally{setBusy(false);}
 }
 async function submit(){
  if(!pending||busy)return;
  setBusy(true);setError("");
  try{
   const grant=await api<Grant>("/admin/token-grants",{method:"POST",
    csrfToken:session.csrfToken,idempotencyKey:pending.key,body:{
     businessId:pending.business.id,tokens:pending.tokens,reference:pending.reference,reason:pending.reason,
    }});
   setResult(grant.tokens+" tokens granted to "+pending.business.displayName+". Reference: "+grant.reference);
   setPending(null);setQuantity("");setReference("");setReason("");
  }catch(err){setError(explain(err));}finally{setBusy(false);}
 }
 return <Card title="Advertiser operating tokens">
  <p className="text-sm text-ink-muted">Admin grants are separate from BMA signup and referral credits. This does not charge money or settle a booking.</p>
  {mode==="loading"&&<p role="status" className="text-sm">Checking token availability…</p>}
  {mode==="off"&&<p className="text-sm text-ink-muted">Token grants are unavailable for this session.</p>}
  {error&&!pending&&<Alert type="error">{error}</Alert>}
  {result&&<p role="status" className="text-sm font-semibold">{result}</p>}
  {mode==="ready"&&<form className="grid gap-3 sm:grid-cols-2" onSubmit={e=>void review(e)}>
   <label className={label}>Advertiser business ID<input className={line} required value={businessId} onChange={e=>setBusinessId(e.target.value)} maxLength={36}/></label>
   <label className={label}>Whole tokens<input className={line} required type="number" min={1} max={1000000} step={1} value={quantity} onChange={e=>setQuantity(e.target.value)}/></label>
   <label className={label}>Unique grant reference<input className={line} required minLength={6} maxLength={96} value={reference} onChange={e=>setReference(e.target.value)}/></label>
   <label className={label}>Grant reason<input className={line} required minLength={10} maxLength={240} value={reason} onChange={e=>setReason(e.target.value)}/></label>
   <button className={primary} type="submit" disabled={busy}>Review token grant</button>
  </form>}
  <Confirm open={!!pending} onOpenChange={open=>{if(!open&&!busy)setPending(null);}}
    title="Confirm advertiser token grant" confirmLabel="Grant tokens" busy={busy} onConfirm={()=>void submit()}>
    <p className="text-sm">{pending?.tokens.toLocaleString("en-IN")} tokens to {pending?.business.displayName}. This grant is recorded in the audit log.</p>
    {error&&<Alert type="error">{error}</Alert>}
  </Confirm>
 </Card>;
}
