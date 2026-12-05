"use client";
import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { api } from "@/services/api-client";
import { useAuth, useCollection, Panel, Notice, CollectionNotice, StatusTag, secondary, primary, field, label, message } from "./common";

type SessionRecord={id:string;current:boolean;createdAt:string;expiresAt:string;lastSeenAt:string|null};
type TeamRecord={id:string;name:string;role:string;current:boolean;joinedAt:string};
const date=(value:string|null)=>value?new Date(value).toLocaleString("en-IN",{dateStyle:"medium",timeStyle:"short"}):"Not recorded";

function PasswordChange(){
 const {session}=useAuth();const router=useRouter();
 const [current,setCurrent]=React.useState(""),[next,setNext]=React.useState(""),[confirm,setConfirm]=React.useState("");
 const [busy,setBusy]=React.useState(false),[error,setError]=React.useState("");
 async function submit(event:React.FormEvent){event.preventDefault();setError("");if(next!==confirm){setError("New passwords do not match.");return;}setBusy(true);try{await api("/me/password",{method:"POST",csrfToken:session.csrfToken,body:{currentPassword:current,newPassword:next}});setCurrent("");setNext("");setConfirm("");router.replace("/login");router.refresh();}catch(e){setError(message(e));}finally{setBusy(false);}}
 return <form onSubmit={e=>void submit(e)} className="mt-3 grid gap-3">{error&&<Notice kind="error">{error}</Notice>}
 <label className={label}>Current password<input type="password" autoComplete="current-password" required maxLength={256} className={field} value={current} onChange={e=>setCurrent(e.target.value)}/></label>
 <label className={label}>New password<input type="password" autoComplete="new-password" required minLength={12} maxLength={128} className={field} value={next} onChange={e=>setNext(e.target.value)}/></label>
 <label className={label}>Confirm new password<input type="password" autoComplete="new-password" required minLength={12} maxLength={128} className={field} value={confirm} onChange={e=>setConfirm(e.target.value)}/></label>
 <p className="text-xs text-ink-muted">Use at least 12 characters, upper and lower case letters and a symbol. Changing your password signs out every session.</p><button className={primary} disabled={busy}>Change password</button></form>;
}

export function AccountSecurity(){
 const {session}=useAuth();
 const sessions=useCollection<SessionRecord>("/me/sessions");
 const [pending,setPending]=React.useState<string|null>(null);
 const [busy,setBusy]=React.useState(false);
 const [error,setError]=React.useState("");
 const [success,setSuccess]=React.useState("");
 async function revoke(id:string){
  setBusy(true);setError("");setSuccess("");
  try{
   await api("/me/sessions/"+id,{method:"DELETE",csrfToken:session.csrfToken});
   setPending(null);setSuccess("The other session has been signed out.");sessions.refresh();
  }catch(e){setError(message(e));}finally{setBusy(false);}
 }
 return <div className="space-y-5" id="security">
  <Panel title="Account security" description="Protect access to your BlinkMyAd account.">
   <div className="grid gap-3 sm:grid-cols-2">
    <div className="rounded-lg border border-line p-4">
     <h3 className="font-semibold">Password</h3><p className="mt-2 text-sm text-ink-muted">Change your password using your current password, or use email recovery if you have forgotten it.</p>
     <PasswordChange/><Link className={secondary+" mt-3"} href="/forgot-password">Forgot password?</Link>
    </div>
    <div className="rounded-lg border border-line p-4">
     <h3 className="font-semibold">Verified contact details</h3><p className="mt-2 text-sm text-ink-muted">Email and phone changes require a dedicated verification workflow. Contact support for assistance; never share a password or code.</p>
     <Link className={secondary+" mt-3"} href="/advertiser/support">Contact support</Link>
    </div>
   </div>
  </Panel>
  <Panel title="Active sessions" description="Review recent authenticated sessions and sign out any you do not recognize."
   action={<button type="button" className={secondary} disabled={sessions.busy||busy} onClick={sessions.refresh}>Refresh</button>}>
   {error&&<Notice kind="error">{error}</Notice>}{success&&<Notice kind="success">{success}</Notice>}
   <CollectionNotice busy={sessions.busy} error={sessions.error} length={sessions.rows.length} empty="No active sessions were returned."/>
   <div className="divide-y divide-line">
    {sessions.rows.map(row=><article className="flex flex-wrap items-start justify-between gap-3 py-4" key={row.id}>
     <div className="min-w-0"><h3 className="font-semibold">{row.current?"Current session":"Other session"}</h3>
      <p className="mt-1 text-sm text-ink-muted">Signed in {date(row.createdAt)}</p>
      <p className="text-sm text-ink-muted">Expires {date(row.expiresAt)}</p>
      {row.lastSeenAt&&<p className="text-sm text-ink-muted">Last recorded activity {date(row.lastSeenAt)}</p>}
     </div>
     {!row.current&&(pending===row.id?<div className="space-y-2"><p className="text-sm">Sign out this session?</p><div className="flex flex-wrap gap-2">
      <button type="button" className={secondary} disabled={busy} onClick={()=>void revoke(row.id)}>Confirm sign out</button>
      <button type="button" className={secondary} disabled={busy} onClick={()=>setPending(null)}>Cancel</button>
     </div></div>:<button type="button" className={secondary} disabled={busy} onClick={()=>setPending(row.id)}>Sign out</button>)}
    </article>)}
   </div>
   <p className="text-xs text-ink-muted">Shows up to 100 active sessions. Device names and IP addresses are not collected by this view.</p>
  </Panel>
  <Panel title="Account deactivation">
   <p className="text-sm text-ink-muted">Contact support to request deactivation. Your account is not automatically deleted, and existing campaigns or financial obligations need to be reviewed first.</p>
   <Link href="/advertiser/support" className={secondary}>Request assistance</Link>
  </Panel>
 </div>;
}

export function BusinessTeam(){
 const {business,session}=useAuth();
 const team=useCollection<TeamRecord>(business?"/businesses/"+business.id+"/team":null);
 const [pending,setPending]=React.useState<string|null>(null);
 const [busy,setBusy]=React.useState(false);
 const [error,setError]=React.useState("");
 const [success,setSuccess]=React.useState("");
 const owner=team.rows.some(row=>row.current&&row.role==="owner");
 async function remove(id:string){
  if(!business||!owner)return;
  setBusy(true);setError("");setSuccess("");
  try{
   await api("/businesses/"+business.id+"/team/"+id,{method:"DELETE",csrfToken:session.csrfToken});
   setPending(null);setSuccess("Team access removed.");team.refresh();
  }catch(e){setError(message(e));}finally{setBusy(false);}
 }
 if(!business)return null;
 return <Panel title="Team management" description="Review active access to the selected business."
  action={<button type="button" className={secondary} disabled={team.busy||busy} onClick={team.refresh}>Refresh</button>}>
  {error&&<Notice kind="error">{error}</Notice>}{success&&<Notice kind="success">{success}</Notice>}
  <CollectionNotice busy={team.busy} error={team.error} length={team.rows.length} empty="No active team members were returned."/>
  <div className="divide-y divide-line">
   {team.rows.map(row=><article key={row.id} className="flex flex-wrap items-center justify-between gap-3 py-4">
    <div className="min-w-0"><h3 className="break-words font-semibold">{row.name}{row.current?" (you)":""}</h3><p className="text-sm text-ink-muted">Joined {date(row.joinedAt)}</p></div>
    <div className="flex flex-wrap items-center gap-2"><StatusTag value={row.role}/>
     {owner&&!row.current&&row.role!=="owner"&&(pending===row.id?<><button type="button" className={secondary} disabled={busy} onClick={()=>void remove(row.id)}>Confirm removal</button><button type="button" className={secondary} disabled={busy} onClick={()=>setPending(null)}>Cancel</button></>:<button type="button" className={secondary} disabled={busy} onClick={()=>setPending(row.id)}>Remove access</button>)}
    </div>
   </article>)}
  </div>
  <Notice>New team invitations and role changes require the approved invitation workflow. Contact support for assistance.</Notice>
  <Link href="/advertiser/support" className={secondary}>Contact support</Link>
 </Panel>;
}
