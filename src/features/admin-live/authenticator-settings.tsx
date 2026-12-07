"use client";
import * as React from "react";
import Link from "next/link";
import {ADMIN_LOGIN,ADMIN_ROOT} from "@/lib/admin-paths.mjs";
import {api,clearApiReadCache,liveSession} from "@/services/api-client";
import {Alert,Card,Tag,explain,label,line,primary,secondary} from "./common";

type AuthenticatorStatus={mfaAvailable:boolean;mfaPending?:boolean;mfaVerified:boolean;mfaRequired:boolean};
const authSignIn=ADMIN_LOGIN+"?verify=authenticator&next="+encodeURIComponent(ADMIN_ROOT+"/settings");

export function AuthenticatorSettings(){
 const [state,setState]=React.useState<AuthenticatorStatus|null>(null);
 const [error,setError]=React.useState(""),[password,setPassword]=React.useState(""),[code,setCode]=React.useState("");
 const [busy,setBusy]=React.useState(false),[retry,reload]=React.useReducer(x=>x+1,0);
 React.useEffect(()=>{
  const controller=new AbortController();
  void api<AuthenticatorStatus>("/auth/admin-security",{signal:controller.signal})
   .then(value=>{if(!controller.signal.aborted)setState(value);})
   .catch(e=>{if(!controller.signal.aborted)setError(explain(e));});
  return ()=>controller.abort();
 },[retry]);
 async function activate(event:React.FormEvent<HTMLFormElement>){
  event.preventDefault();
  if(busy||!state?.mfaPending||!password||!/^\d{6}$/.test(code))return;
  setBusy(true);setError("");
  try{
   const session=await liveSession();
   await api("/auth/admin-security/activate",{method:"POST",csrfToken:session.csrfToken,body:{password,code}});
   clearApiReadCache();
   window.location.assign(authSignIn);
  }catch(e){setCode("");setError(explain(e));setBusy(false);}
  finally{setPassword("");}
 }
 const status=!state?"Checking":state.mfaVerified?"Verified for this session":state.mfaAvailable?"Enabled":state.mfaPending?"Ready to enable":"Not set up";
 return <Card title="Admin authenticator" tools={<Tag value={status}/>}>
  <p className="text-sm text-ink-muted">Use a six-digit code from your authenticator app to approve paid screen orders and make protected Admin changes.</p>
  {error&&<Alert type="error">{error}</Alert>}
  {!state&&error&&<button type="button" className={secondary} onClick={()=>{setError("");reload();}}>Retry status</button>}
  {state?.mfaAvailable&&!state.mfaVerified&&<Link href={authSignIn} className={primary}>Sign in with authenticator</Link>}
  {state?.mfaPending&&!state.mfaAvailable&&<form className="space-y-3" onSubmit={activate}>
   <p className="text-sm text-ink-muted">Add the setup key provided privately by your deployment operator to your authenticator app. Then confirm below. Activation signs out existing sessions.</p>
   <label className={label}>Current Admin password<input className={line} type="password" autoComplete="current-password" required maxLength={256} value={password} onChange={e=>setPassword(e.target.value)}/></label>
   <label className={label}>Authenticator code<input className={line} type="text" inputMode="numeric" autoComplete="one-time-code" required pattern="[0-9]{6}" maxLength={6} value={code} onChange={e=>setCode(e.target.value.replace(/[^0-9]/g,""))}/></label>
   <button className={primary} disabled={busy||!password||code.length!==6}>{busy?"Enabling…":"Enable authenticator"}</button>
  </form>}
  {state&&!state.mfaAvailable&&!state.mfaPending&&<p className="text-sm text-ink-muted">A deployment operator must provision the setup key first. Return here to enable it with a code from your app.</p>}
 </Card>;
}
