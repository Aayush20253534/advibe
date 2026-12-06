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

type Contact={email:string;phone:string|null;phoneVerified:boolean;smsAvailable:boolean};
type Preferences={notificationView:"all"|"unread";marketingEmailOptIn:boolean};
type Deactivation={id:string;status:string;createdAt:string};
type Invitation={id:string;name:string;role:string;expiresAt:string};
function ContactSettings(){
 const {session}=useAuth(),router=useRouter();
 const [value,setValue]=React.useState<Contact|null>(null);
 const [channel,setChannel]=React.useState<"email"|"phone">("email");
 const [target,setTarget]=React.useState(""),[password,setPassword]=React.useState(""),[code,setCode]=React.useState(""),[challenge,setChallenge]=React.useState("");
 const [busy,setBusy]=React.useState(false),[error,setError]=React.useState(""),[revision,setRevision]=React.useState(0);
 React.useEffect(()=>{const controller=new AbortController();void api<Contact>("/me/contact",{signal:controller.signal}).then(v=>{if(!controller.signal.aborted)setValue(v);}).catch(e=>{if(!controller.signal.aborted)setError(message(e));});return ()=>controller.abort();},[revision]);
 async function submit(e:React.FormEvent){e.preventDefault();setBusy(true);setError("");try{
  if(challenge){await api("/me/contact/verify",{method:"POST",csrfToken:session.csrfToken,body:{challengeId:challenge,code}});setCode("");router.replace("/login");router.refresh();}
  else{const result=await api<{challengeId:string}>("/me/contact/start",{method:"POST",csrfToken:session.csrfToken,body:{channel,target,currentPassword:password}});setPassword("");setChallenge(result.challengeId);}
 }catch(e){setError(message(e));}finally{setBusy(false);}}
 return <div className="space-y-3">
  {error&&<Notice kind="error">{error}</Notice>}
  {value?.email?<><p className="break-all text-sm text-ink-muted">Email: {value.email}</p><p className="text-sm text-ink-muted">Mobile: {value.phoneVerified?value.phone:"Not verified"}</p>
   <form className="grid gap-3" onSubmit={e=>void submit(e)}>
    {challenge?<><p className="text-sm">Enter the code sent to the new contact. Changing it signs out all sessions.</p><label className={label}>New contact code<input className={field} value={code} onChange={e=>setCode(e.target.value)} required inputMode="numeric" pattern="[0-9]{6}" maxLength={6} autoComplete="one-time-code"/></label><button type="submit" className={primary} disabled={busy}>Verify &amp; update</button><button type="button" className={secondary} disabled={busy} onClick={()=>{setChallenge("");setCode("");}}>Start over</button></>:<>
     <label className={label}>Contact type<select className={field} value={channel} onChange={e=>{setChannel(e.target.value as "email"|"phone");setTarget("");}}><option value="email">Email address</option><option value="phone" disabled={!value.smsAvailable}>Mobile number</option></select></label>
     {!value.smsAvailable&&<p className="text-xs text-ink-muted">SMS verification is not configured; email changes remain available.</p>}
     <label className={label}>{channel==="email"?"New email address":"New mobile number (international format)"}<input className={field} required type={channel==="email"?"email":"tel"} value={target} onChange={e=>setTarget(e.target.value)} maxLength={channel==="email"?320:16}/></label>
     <label className={label}>Password for contact change<input className={field} required type="password" autoComplete="current-password" maxLength={256} value={password} onChange={e=>setPassword(e.target.value)}/></label>
     <button type="submit" className={primary} disabled={busy}>Send verification code</button>
    </>}
   </form></>:<button type="button" className={secondary} onClick={()=>setRevision(v=>v+1)}>Refresh contact details</button>}
 </div>;
}
function NotificationPreferences(){
 const {session}=useAuth();
 const [prefs,setPrefs]=React.useState<Preferences|null>(null),[error,setError]=React.useState(""),[success,setSuccess]=React.useState(""),[busy,setBusy]=React.useState(false);
 React.useEffect(()=>{const controller=new AbortController();void api<Preferences>("/me/notification-preferences",{signal:controller.signal}).then(v=>{if(!controller.signal.aborted&&["all","unread"].includes(v.notificationView))setPrefs(v);}).catch(e=>{if(!controller.signal.aborted)setError(message(e));});return ()=>controller.abort();},[]);
 async function save(e:React.FormEvent){e.preventDefault();if(!prefs)return;setBusy(true);setError("");setSuccess("");try{await api("/me/notification-preferences",{method:"PATCH",csrfToken:session.csrfToken,body:prefs});setSuccess("Notification preferences saved.");}catch(e){setError(message(e));}finally{setBusy(false);}}
 return <Panel title="Notification preferences" description="Security and essential account notices cannot be turned off.">
  {error&&<Notice kind="error">{error}</Notice>}{success&&<Notice kind="success">{success}</Notice>}
  {prefs?<form className="grid gap-3" onSubmit={e=>void save(e)}><label className={label}>Default notification view<select className={field} value={prefs.notificationView} onChange={e=>setPrefs({...prefs,notificationView:e.target.value as "all"|"unread"})}><option value="all">All notifications</option><option value="unread">Unread only</option></select></label>
   <label className="flex items-start gap-2 text-sm"><input type="checkbox" checked={prefs.marketingEmailOptIn} onChange={e=>setPrefs({...prefs,marketingEmailOptIn:e.target.checked})}/>I agree to receive optional marketing emails when available.</label><button className={primary} disabled={busy}>Save notification preferences</button></form>:<p className="text-sm text-ink-muted">Preferences unavailable.</p>}
 </Panel>;
}
function DeactivationRequest(){
 const {session}=useAuth();
 const [request,setRequest]=React.useState<Deactivation|null>(null),[reason,setReason]=React.useState(""),[confirmed,setConfirmed]=React.useState(false),[busy,setBusy]=React.useState(false),[error,setError]=React.useState("");
 React.useEffect(()=>{const controller=new AbortController();void api<Deactivation|null>("/me/deactivation",{signal:controller.signal}).then(v=>{if(!controller.signal.aborted&&v?.id)setRequest(v);}).catch(e=>{if(!controller.signal.aborted)setError(message(e));});return ()=>controller.abort();},[]);
 async function submit(e:React.FormEvent){e.preventDefault();setBusy(true);setError("");try{const v=await api<Deactivation>("/me/deactivation",{method:"POST",csrfToken:session.csrfToken,body:{reason,confirm:confirmed}});setRequest(v);setReason("");setConfirmed(false);}catch(e){setError(message(e));}finally{setBusy(false);}}
 const pending=request&&["open","in_progress"].includes(request.status);
 return <Panel title="Account deactivation" description="Request BMA review without deleting your account, campaigns or financial records.">
  {error&&<Notice kind="error">{error}</Notice>}
  {request&&<Notice kind="info">Latest request: {request.status.replaceAll("_"," ")} · {date(request.createdAt)}. The support team reviews outstanding obligations.</Notice>}
  {!pending&&<form className="grid gap-3" onSubmit={e=>void submit(e)}><label className={label}>Reason for deactivation<textarea className={field} minLength={12} maxLength={1000} required value={reason} onChange={e=>setReason(e.target.value)}/></label><label className="flex items-start gap-2 text-sm"><input type="checkbox" required checked={confirmed} onChange={e=>setConfirmed(e.target.checked)}/>I understand this is a request for review, not immediate account deletion.</label><button className={secondary} disabled={busy||!confirmed||reason.trim().length<12}>Request account deactivation</button></form>}
  <Link href="/advertiser/support" className={secondary}>View support</Link>
 </Panel>;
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
     <h3 className="mb-3 font-semibold">Verified contact details</h3><ContactSettings/>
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
  <NotificationPreferences/><DeactivationRequest/>
 </div>;
}

export function BusinessTeam(){
 const {business,session,reloadBusinesses}=useAuth();
 const team=useCollection<TeamRecord>(business?"/businesses/"+business.id+"/team":null);
 const [pending,setPending]=React.useState<string|null>(null);
 const [busy,setBusy]=React.useState(false);
 const [error,setError]=React.useState("");
 const [success,setSuccess]=React.useState("");
 const owner=team.rows.some(row=>row.current&&row.role==="owner");
 const incoming=useCollection<Invitation>("/me/team-invitations");
 const outgoing=useCollection<Invitation>(business&&owner?"/businesses/"+business.id+"/invitations":null);
 const [inviteEmail,setInviteEmail]=React.useState(""),[inviteRole,setInviteRole]=React.useState("VIEWER");
 async function teamAction(path:string,method:"POST"|"PATCH"|"DELETE",body:object,done:string){
  setBusy(true);setError("");setSuccess("");try{await api(path,{method,csrfToken:session.csrfToken,body});setSuccess(done);team.refresh();incoming.refresh();outgoing.refresh();await reloadBusinesses();}catch(e){setError(message(e));}finally{setBusy(false);}
 }
 async function invite(e:React.FormEvent){e.preventDefault();if(!business||!owner)return;await teamAction("/businesses/"+business.id+"/invitations","POST",{email:inviteEmail,role:inviteRole},"Invitation recorded. The recipient must accept it.");setInviteEmail("");}

 async function remove(id:string){
  if(!business||!owner)return;
  setBusy(true);setError("");setSuccess("");
  try{
   await api("/businesses/"+business.id+"/team/"+id,{method:"DELETE",csrfToken:session.csrfToken});
   setPending(null);setSuccess("Team access removed.");team.refresh();
  }catch(e){setError(message(e));}finally{setBusy(false);}
 }
 return <Panel title="Team management" description="Review active access to the selected business."
  action={<button type="button" className={secondary} disabled={team.busy||busy} onClick={team.refresh}>Refresh</button>}>
  {error&&<Notice kind="error">{error}</Notice>}{success&&<Notice kind="success">{success}</Notice>}
  <div className="space-y-2"><h3 className="font-semibold">Invitations for you</h3><CollectionNotice busy={incoming.busy} error={incoming.error} length={incoming.rows.length} empty="No pending invitations."/>{incoming.rows.map(v=><div key={v.id} className="flex flex-wrap items-center justify-between gap-2 rounded border border-line p-3"><span>{v.name} · {v.role}</span><button type="button" className={secondary} disabled={busy} onClick={()=>void teamAction("/me/team-invitations/"+v.id+"/accept","POST",{},"Invitation accepted.")}>Accept invitation</button></div>)}</div>
  {business&&owner&&<div className="space-y-3 rounded-lg border border-line p-3"><h3 className="font-semibold">Invite a team member</h3><p className="text-xs text-ink-muted">Invite an existing approved advertiser. Access is granted only after acceptance.</p><form onSubmit={e=>void invite(e)} className="grid gap-3 sm:grid-cols-2"><label className={label}>Invitee email<input type="email" required className={field} maxLength={320} value={inviteEmail} onChange={e=>setInviteEmail(e.target.value)}/></label><label className={label}>Invitee role<select className={field} value={inviteRole} onChange={e=>setInviteRole(e.target.value)}><option value="VIEWER">Viewer</option><option value="MANAGER">Manager</option></select></label><button type="submit" className={primary} disabled={busy}>Send invitation</button></form>
   <CollectionNotice busy={outgoing.busy} error={outgoing.error} length={outgoing.rows.length} empty="No sent invitations awaiting acceptance."/>
   {outgoing.rows.map(v=><div key={v.id} className="flex flex-wrap items-center justify-between gap-2"><span>{v.name} · {v.role}</span><button className={secondary} disabled={busy} onClick={()=>void teamAction("/businesses/"+business.id+"/invitations/"+v.id,"DELETE",{},"Invitation revoked.")}>Revoke invitation</button></div>)}</div>}
  <CollectionNotice busy={team.busy} error={team.error} length={team.rows.length} empty="No active team members were returned."/>
  <div className="divide-y divide-line">
   {team.rows.map(row=><article key={row.id} className="flex flex-wrap items-center justify-between gap-3 py-4">
    <div className="min-w-0"><h3 className="break-words font-semibold">{row.name}{row.current?" (you)":""}</h3><p className="text-sm text-ink-muted">Joined {date(row.joinedAt)}</p></div>
    <div className="flex flex-wrap items-center gap-2"><StatusTag value={row.role}/>
     {business&&owner&&!row.current&&["manager","viewer"].includes(row.role)&&<button className={secondary} disabled={busy} onClick={()=>void teamAction("/businesses/"+business.id+"/team/"+row.id,"PATCH",{role:row.role==="manager"?"VIEWER":"MANAGER"},"Team role updated.")}>Change to {row.role==="manager"?"viewer":"manager"}</button>}
     {owner&&!row.current&&row.role!=="owner"&&(pending===row.id?<><button type="button" className={secondary} disabled={busy} onClick={()=>void remove(row.id)}>Confirm removal</button><button type="button" className={secondary} disabled={busy} onClick={()=>setPending(null)}>Cancel</button></>:<button type="button" className={secondary} disabled={busy} onClick={()=>setPending(row.id)}>Remove access</button>)}
    </div>
   </article>)}
  </div>
  <Notice>Owners can change manager/viewer access. Ownership cannot be transferred through this screen.</Notice>
  <Link href="/advertiser/support" className={secondary}>Contact support</Link>
 </Panel>;
}
