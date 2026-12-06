"use client";

import * as React from "react";
import {Search, ShieldCheck} from "lucide-react";
import {api,apiPage,ApiError} from "@/services/api-client";
import {Alert,Card,Tag,explain,label,line,primary,secondary,useAdmin,type User} from "./common";

type Business={id:string;displayName:string;industry:string|null;website:string|null};
type Profile={id:string;displayName:string;city:string|null;revision:string;businesses:Business[]};

export function AdvertiserProfileAdmin(){
 const {session}=useAdmin();
 const [search,setSearch]=React.useState<{query:string;cursor?:string}|null>(null);
 const [selected,setSelected]=React.useState<{id:string}|null>(null);
 const [rows,setRows]=React.useState<User[]>([]),[next,setNext]=React.useState<string|null>(null);
 const [searching,setSearching]=React.useState(false),[loading,setLoading]=React.useState(false);
 const [profile,setProfile]=React.useState<Profile|null>(null),[businessId,setBusinessId]=React.useState("");
 const [searchError,setSearchError]=React.useState(""),[error,setError]=React.useState(""),[success,setSuccess]=React.useState("");
 const [saving,setSaving]=React.useState(false),[conflict,setConflict]=React.useState(false);

 React.useEffect(()=>{
  if(!search)return;
  const controller=new AbortController();
  const params=new URLSearchParams({search:search.query,role:"ADVERTISER",limit:"15"});
  if(search.cursor)params.set("cursor",search.cursor);
  void apiPage<User>("/admin/users?"+params,controller.signal).then(result=>{
   if(controller.signal.aborted)return;
   setRows(result.data);
   setNext(typeof result.meta?.nextCursor==="string"?result.meta.nextCursor:null);
  }).catch(e=>{if(!controller.signal.aborted)setSearchError(explain(e));})
   .finally(()=>{if(!controller.signal.aborted)setSearching(false);});
  return ()=>controller.abort();
 },[search]);
 React.useEffect(()=>{
  if(!selected)return;
  const controller=new AbortController();
  void api<Profile>("/admin/advertisers/"+selected.id+"/profile",{signal:controller.signal}).then(result=>{
   if(controller.signal.aborted)return;
   setProfile(result);setBusinessId(result.businesses[0]?.id??"");
  }).catch(e=>{if(!controller.signal.aborted)setError(explain(e));})
   .finally(()=>{if(!controller.signal.aborted)setLoading(false);});
  return ()=>controller.abort();
 },[selected]);
 function run(query:string,cursor?:string){
  setRows([]);setNext(null);setSearching(true);setSearchError("");setSearch({query,cursor});
 }
 function open(id:string){
  setProfile(null);setError("");setSuccess("");setConflict(false);setLoading(true);setSelected({id});
 }
 const business=profile?.businesses.find(item=>item.id===businessId);
 async function submit(event:React.FormEvent<HTMLFormElement>){
  event.preventDefault();
  if(!profile||saving||conflict)return;
  const form=new FormData(event.currentTarget);
  const value=(key:string)=>String(form.get(key)??"").trim();
  setSaving(true);setError("");setSuccess("");
  try{
   const updated=await api<Profile>("/admin/advertisers/"+profile.id+"/profile",{
    method:"PATCH",csrfToken:session.csrfToken,body:{
     revision:profile.revision,reason:value("reason"),displayName:value("displayName"),city:value("city")||null,
     business:business?{id:business.id,displayName:value("businessName"),industry:value("industry")||null,website:value("website")||null}:null,
    },
   });
   setProfile(updated);
   setRows(current=>current.map(row=>row.id===updated.id?{...row,displayName:updated.displayName}:row));
   setSuccess("Profile saved and recorded in the audit log.");
  }catch(e){
   if(e instanceof ApiError&&e.status===409){
    setConflict(true);setError("This profile changed since you opened it. Copy any unsaved edits, then reload the profile.");
   }else setError(explain(e));
  }finally{setSaving(false);}
 }

 return <Card title="Advertiser profile editor">
  <div className="space-y-5">
   <p className="flex items-start gap-2 text-sm text-ink-muted">
    <ShieldCheck className="mt-0.5 size-4 shrink-0" aria-hidden="true"/>
    Edit presentation details only. Verified identity, contact details, BMA ID and payment records are not changed here.
   </p>
   <form className="flex flex-wrap items-end gap-3" onSubmit={e=>{
    e.preventDefault();
    const query=String(new FormData(e.currentTarget).get("search")??"").trim();
    if(query.length<2){setSearchError("Enter at least 2 characters to search.");return;}
    run(query);
   }}>
    <label className={label+" min-w-0 flex-1 basis-52"}>Find an advertiser
     <input className={line+" w-full"} name="search" placeholder="Name, email, business or BMA ID" minLength={2} maxLength={80} required />
    </label>
    <button className={secondary} disabled={searching}><Search className="size-4" aria-hidden="true"/> Search</button>
   </form>
   {searchError&&<Alert type="error">{searchError}</Alert>}
   {searching&&<p role="status" className="text-sm text-ink-muted">Searching advertisers…</p>}
   {search&&!searching&&!searchError&&!rows.length&&<p className="text-sm text-ink-muted">No matching advertisers on this page.</p>}
   {rows.length>0&&<ul className="grid gap-2 md:grid-cols-2">
    {rows.map(row=><li key={row.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-ink/10 p-3">
     <div className="min-w-0"><p className="break-words font-semibold">{row.displayName}</p><p className="break-all text-sm text-ink-muted">{row.email}</p><Tag value={row.status}/></div>
     <button className={secondary} type="button" disabled={saving||row.status==="closed"} aria-pressed={selected?.id===row.id} onClick={()=>open(row.id)}>Inspect</button>
    </li>)}
   </ul>}
   {search&&(search.cursor||next)&&<div className="flex flex-wrap gap-2">
    {search.cursor&&<button type="button" className={secondary} disabled={searching} onClick={()=>run(search.query)}>First results</button>}
    {next&&<button type="button" className={secondary} disabled={searching} onClick={()=>run(search.query,next)}>More results</button>}
   </div>}
   {loading&&<p role="status" className="text-sm text-ink-muted">Loading profile…</p>}
   {error&&<Alert type="error">{error}</Alert>}
   {success&&<Alert type="success">{success}</Alert>}
   {conflict&&selected&&<button type="button" className={secondary} onClick={()=>open(selected.id)}>Reload profile</button>}
   {profile&&<div className="space-y-4 rounded-xl border border-ink/10 p-4 sm:p-5">
    <h3 className="font-semibold">Editing {profile.displayName}</h3>
    {profile.businesses.length>1&&<label className={label}>Owned business
     <select className={line+" w-full"} value={businessId} disabled={saving||conflict} onChange={e=>setBusinessId(e.currentTarget.value)}>
      {profile.businesses.map(item=><option key={item.id} value={item.id}>{item.displayName}</option>)}
     </select>
    </label>}
    <form key={profile.revision+":"+businessId} className="space-y-4" onSubmit={submit}>
     <fieldset className="grid min-w-0 gap-4 sm:grid-cols-2" disabled={saving}>
      <label className={label}>Display name<input className={line+" w-full"} name="displayName" minLength={2} maxLength={160} required defaultValue={profile.displayName}/></label>
      <label className={label}>Profile city<input className={line+" w-full"} name="city" maxLength={100} defaultValue={profile.city??""}/></label>
      {business&&<>
       <label className={label}>Business display name<input className={line+" w-full"} name="businessName" minLength={2} maxLength={180} required defaultValue={business.displayName}/></label>
       <label className={label}>Industry<input className={line+" w-full"} name="industry" maxLength={100} defaultValue={business.industry??""}/></label>
       <label className={label+" sm:col-span-2"}>Website<input className={line+" w-full"} name="website" type="url" placeholder="https://example.com" maxLength={255} defaultValue={business.website??""}/></label>
      </>}
      <label className={label+" sm:col-span-2"}>Reason for editing
       <textarea className={line+" w-full"} name="reason" required minLength={20} maxLength={500} rows={3} placeholder="Explain the correction, without entering sensitive details."/>
       <span className="text-xs font-normal text-ink-muted">20–500 characters. This reason is written to the audit log.</span>
      </label>
     </fieldset>
     <button className={primary} type="submit" disabled={saving||conflict}>{saving?"Saving…":"Save profile changes"}</button>
    </form>
   </div>}
  </div>
 </Card>;
}
