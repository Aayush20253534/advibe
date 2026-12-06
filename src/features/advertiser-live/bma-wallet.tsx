"use client";

import * as React from "react";
import Link from "next/link";
import { Coins, Copy } from "lucide-react";
import {api} from "@/services/api-client";
import {IndiaRegionOptions} from "./region-options";
import {Notice,field,label,message,primary,secondary} from "./common";

type Wallet={accountId:string|null;hasCurrentId:boolean;balance:string};
export function useBmaWallet(){
 const [wallet,setWallet]=React.useState<Wallet|null>(null);
 React.useEffect(()=>{
  let request:AbortController|undefined;
  function refresh(){
   request?.abort();
   const c=new AbortController();
   request=c;
   void api<Wallet>("/me/bma-wallet",{signal:c.signal})
    .then(x=>{if(!c.signal.aborted)setWallet(x);})
    .catch(()=>{if(!c.signal.aborted)setWallet(null);});
  }
  refresh();
  window.addEventListener("bma:wallet-updated",refresh);
  return ()=>{request?.abort();window.removeEventListener("bma:wallet-updated",refresh);};
 },[]);
 return wallet;
}

export function BmaWalletBadge(){
 const wallet=useBmaWallet();
 const balance=wallet?Number(wallet.balance).toLocaleString("en-IN"):null;
 return <Link href="/advertiser/billing" className="bma-ref-bma-balance" aria-label={balance===null?"Open BMA wallet":`${balance} BMA credits, open Billing`}>
  <Coins size={15} aria-hidden="true"/><span>{balance??"—"} BMA</span>
 </Link>;
}

export function BmaAccountDetails({csrfToken,driver=false}:{csrfToken:string;driver?:boolean}){
 const wallet=useBmaWallet();
 const [state,setState]=React.useState(""),[city,setCity]=React.useState("");
 const [busy,setBusy]=React.useState(false),[notice,setNotice]=React.useState(""),[error,setError]=React.useState("");
 async function save(e:React.FormEvent){
  e.preventDefault();if(busy)return;
  setBusy(true);setError("");setNotice("");
  try{
   await api("/me/bma-account",{method:"PUT",csrfToken,body:{state,city:city.trim()}});
   window.dispatchEvent(new Event("bma:wallet-updated"));
   setNotice("Your account ID is ready.");
  }catch(e){setError(message(e));}finally{setBusy(false);}
 }
 async function copy(id:string){
  setError("");setNotice("");
  try{await navigator.clipboard.writeText(id);setNotice("Account ID copied.");}
  catch{setError("Could not copy automatically. Select and copy the account ID.");}
 }
 if(!wallet)return <p className="text-sm text-ink-muted">BMA account details unavailable.</p>;
 return <section className="space-y-3 rounded-xl border border-line bg-surface p-4" aria-label="BMA account">
  <h3 className="font-semibold">BMA account ID</h3>
  {wallet.accountId&&<div className="flex flex-wrap items-center gap-2">
    <code className="break-all text-sm">{wallet.accountId}</code>
    <button className={secondary} type="button" onClick={()=>void copy(wallet.accountId!)}><Copy aria-hidden="true" size={15}/> Copy ID</button>
  </div>}
  <p className="text-sm text-ink-muted">{!driver&&"Your account ID is also your referral code. "}It includes your selected location and account role, not your street address.</p>
  {!wallet.hasCurrentId&&<form className="grid max-w-xl gap-3 sm:grid-cols-2" onSubmit={e=>void save(e)}>
    <label className={label}>State or union territory<select className={field} required value={state} onChange={e=>setState(e.target.value)}><IndiaRegionOptions/></select></label>
    <label className={label}>City<input className={field} required minLength={2} maxLength={40} value={city} onChange={e=>setCity(e.target.value)}/></label>
    <button className={primary} disabled={busy}>{busy?"Saving…":wallet.accountId?"Upgrade account ID":"Create account ID"}</button>
  </form>}
  {notice&&<p role="status" className="text-sm">{notice}</p>}{error&&<Notice kind="error">{error}</Notice>}
 </section>;
}
