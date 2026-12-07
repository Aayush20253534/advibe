"use client";

import Link from "next/link";
import {ShieldCheck} from "lucide-react";
import {ADMIN_LOGIN,ADMIN_ROOT} from "@/lib/admin-paths.mjs";
import {Alert,secondary} from "./common";
import {api} from "@/services/api-client";
import * as React from "react";

export type PricingSecurity={canWrite:boolean;canVerify:boolean;loading:boolean;error:boolean};
export function usePricingSecurity():PricingSecurity {
 const [state,setState]=React.useState<PricingSecurity>({canWrite:false,canVerify:false,loading:true,error:false});
 React.useEffect(()=>{
  const controller=new AbortController();
  void api<{mfaVerified:boolean;mfaAvailable?:boolean}>("/auth/admin-security",{signal:controller.signal}).then(data=>{
   if(!controller.signal.aborted)setState({canWrite:data.mfaVerified,canVerify:!!data.mfaAvailable,loading:false,error:false});
  }).catch(()=>{
   if(!controller.signal.aborted)setState({canWrite:false,canVerify:false,loading:false,error:true});
  });
  return ()=>controller.abort();
 },[]);
 return state;
}

export function PricingSecurityNotice({security}:{security:PricingSecurity}){
 if(security.loading)return <p role="status" className="text-sm text-ink-muted">Checking slot rate edit access…</p>;
 if(security.error)return <Alert type="error">Could not check slot rate edit access. Reload the page or sign in again.</Alert>;
 return <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line bg-paper px-4 py-3">
  <span className="flex items-start gap-2 text-sm text-ink-muted">
   <ShieldCheck className="size-5 shrink-0 text-signal" aria-hidden="true"/>
   {security.canWrite?"Authenticator verified. Changes to slot rates are recorded in the audit log.":security.canVerify?"Verify your admin authenticator to change slot rates.":"An operator needs to enroll an authenticator for this admin account before slot rates can be changed."}
  </span>
  {!security.canWrite&&security.canVerify&&<Link className={secondary} href={ADMIN_LOGIN+"?verify=authenticator&next="+encodeURIComponent(ADMIN_ROOT+"/pricing")}>Verify to edit slot rates</Link>}
 </div>;
}
