"use client";

import * as React from "react";
import Link from "next/link";
import {CheckCircle2, LockKeyhole, ShieldCheck} from "lucide-react";
import {BrandLogo} from "@/components/brand/brand-logo";
import {api,type LiveSession} from "@/services/api-client";
import {message,field,label,primary,secondary,Notice,type Business} from "./common";

type State={name:string;email:string;status:string;approved:boolean;profileSaved:boolean;profile:Business|null;
 identityVerificationAvailable:boolean;bankVerificationAvailable:boolean;termsAvailable:boolean};
const initial={name:"",organizationType:"individual",businessName:"",industry:"",addressLine:"",city:"",billingState:"",postalCode:""};
const classifications=[["individual","Individual"],["proprietorship","Proprietorship"],["firm","Firm / partnership"],["company","Company"],["trust_society","Trust / society"],["government","Government organization"],["other","Other organization"]];
const stages=["Verified email","Account type & profile","Identity & business verification","Bank verification","Terms & review","KYC approval"];

export function AdvertiserOnboarding({session,onSignOut,onRefresh}:{session:LiveSession;onSignOut:()=>void;onRefresh:()=>void}){
 const [data,setData]=React.useState<State|null>(null);
 const [form,setForm]=React.useState(initial);
 const [error,setError]=React.useState("");
 const [saved,setSaved]=React.useState("");
 const [busy,setBusy]=React.useState(false);
 const [revision,setRevision]=React.useState(0);
 const [editing,setEditing]=React.useState(false);
 React.useEffect(()=>{
  let active=true;const controller=new AbortController();
  void api<State>("/me/onboarding",{signal:controller.signal}).then(value=>{
   if(!active)return;
   setData(value);setError("");setForm({name:value.name,organizationType:value.profile?.organizationType??"individual",
    businessName:value.profile?.displayName??"",industry:value.profile?.industry??"",addressLine:value.profile?.addressLine??"",
    city:value.profile?.city??"",billingState:value.profile?.billingState??"",postalCode:value.profile?.postalCode??""});
  }).catch(e=>{if(active)setError(message(e));});
  return ()=>{active=false;controller.abort();};
 },[revision]);
 const update=(key:keyof typeof initial,value:string)=>setForm(previous=>({...previous,[key]:value}));
 async function save(event:React.FormEvent){
  event.preventDefault();setBusy(true);setError("");setSaved("");
  try{await api("/me/onboarding/profile",{method:"PATCH",csrfToken:session.csrfToken,body:{...form,businessName:form.organizationType==="individual"?"":form.businessName}});
   setEditing(false);setSaved("Profile saved. Identity verification and KYC approval are still required.");setRevision(x=>x+1);
  }catch(e){setError(message(e));}finally{setBusy(false);}
 }
 const step=data?.profileSaved&&!editing?2:1;
 const locked=data?.status==="under_review"||data?.status==="approved";
 return <main className="min-h-screen bg-[#f4f7fc] text-[#171a20]" data-advertiser-onboarding="true">
  <header className="bg-[#0b1c38] text-white"><div className="mx-auto flex max-w-[1200px] flex-wrap items-center justify-between gap-3 px-4 py-4 sm:px-8">
   <BrandLogo href="" inverse width={170}/><button type="button" onClick={onSignOut} className="rounded-lg border border-white/40 px-4 py-2 text-sm font-semibold">Save &amp; exit</button>
  </div></header>
  <div className="mx-auto max-w-[1200px] px-4 py-8 sm:px-8 sm:py-12">
   <div className="mb-7 flex items-start gap-3"><ShieldCheck className="mt-1 shrink-0 text-[#1958f5]" size={30}/><div><p className="text-xs font-bold uppercase tracking-[.16em] text-[#1958f5]">Secure onboarding</p><h1 className="mt-1 text-3xl font-bold tracking-tight sm:text-4xl">Let’s get your account ready.</h1><p className="mt-2 text-sm text-[#4b586d]">The advertiser workspace unlocks only after successful KYC approval.</p></div></div>
   <div className="grid gap-5 lg:grid-cols-[260px_minmax(0,1fr)]">
    <aside className="rounded-2xl border border-[#dce4f1] bg-white p-5" aria-label="Onboarding progress">
     <p className="mb-4 text-xs font-bold tracking-wider text-[#536078]">YOUR ONBOARDING</p>
     <ol className="grid gap-3">{stages.map((stage,index)=><li key={stage} aria-current={index===step?"step":undefined} className={"flex items-center gap-3 rounded-lg p-2 text-sm "+(index===step?"bg-[#e9efff] font-bold text-[#1745bd]":"text-[#536078]")}>
      {index===0||(index===1&&data?.profileSaved)?<CheckCircle2 size={18} className="shrink-0 text-[#12805b]" aria-hidden="true"/>:index>step?<LockKeyhole size={17} className="shrink-0" aria-hidden="true"/>:<span className="grid h-[18px] w-[18px] shrink-0 place-items-center rounded-full bg-[#1958f5] text-[10px] text-white">{index+1}</span>}{stage}
     </li>)}</ol>
     <p className="mt-5 border-t border-[#e4e9f2] pt-4 text-xs text-[#536078]">Your saved profile is retained when you sign out.</p>
    </aside>
    <section className="min-w-0 rounded-2xl border border-[#dce4f1] bg-white p-5 shadow-sm sm:p-8">
     {error&&<Notice kind="error">{error}</Notice>}
     {saved&&<Notice kind="success">{saved}</Notice>}
     {!data?<div className="space-y-4"><p role="status">{error?"Could not retrieve onboarding progress.":"Loading your saved onboarding progress…"}</p>{error&&<button className={secondary} onClick={()=>setRevision(x=>x+1)}>Retry</button>}</div>:
      locked?<div className="space-y-4"><h2 className="text-2xl font-bold">Verification status</h2><p>{data.approved?"Your account is approved. Refresh access to continue.":"Your application is under review. Portal access remains locked."}</p><button type="button" className={primary} onClick={onRefresh}>Refresh approval status</button></div>:
      step===1?<form onSubmit={e=>void save(e)} className="space-y-5">
       <div><p className="text-xs font-bold uppercase tracking-wider text-[#1958f5]">Step 2 of 6</p><h2 className="mt-1 text-2xl font-bold">Account type &amp; profile</h2><p className="mt-2 text-sm text-[#536078]">Provide basic information. Saving this step does not verify your identity.</p></div>
       <div className="grid gap-4 sm:grid-cols-2">
        <label className={label}>Full name<input required maxLength={100} className={field} value={form.name} onChange={e=>update("name",e.target.value)}/></label>
        <label className={label}>Verified email<input className={field} value={data.email} readOnly/></label>
        <label className={label}>Account / organization type<select className={field} value={form.organizationType} onChange={e=>update("organizationType",e.target.value)}>{classifications.map(([value,title])=><option key={value} value={value}>{title}</option>)}</select></label>
        {form.organizationType!=="individual"&&<label className={label}>Business name<input required maxLength={160} className={field} value={form.businessName} onChange={e=>update("businessName",e.target.value)}/></label>}
        <label className={label}>Industry / category<input required maxLength={100} className={field} value={form.industry} onChange={e=>update("industry",e.target.value)}/></label>
        <label className={label+" sm:col-span-2"}>Address<input required maxLength={250} className={field} value={form.addressLine} onChange={e=>update("addressLine",e.target.value)}/></label>
        <label className={label}>City<input required maxLength={100} className={field} value={form.city} onChange={e=>update("city",e.target.value)}/></label>
        <label className={label}>State<input required maxLength={100} className={field} value={form.billingState} onChange={e=>update("billingState",e.target.value)}/></label>
        <label className={label}>PIN code<input required inputMode="numeric" pattern="[1-9][0-9]{5}" maxLength={6} className={field} value={form.postalCode} onChange={e=>update("postalCode",e.target.value)}/></label>
       </div><button className={primary} disabled={busy}>{busy?"Saving…":"Save & continue"}</button>
      </form>:<div className="space-y-5"><div><p className="text-xs font-bold uppercase tracking-wider text-[#1958f5]">Step 3 of 6</p><h2 className="mt-1 text-2xl font-bold">Identity &amp; business verification</h2><p className="mt-2 text-sm text-[#536078]">Your basic profile has been saved. Complete the required verification steps before submitting for approval.</p></div>
       {data.status==="rejected"&&<Notice kind="error">Verification requires corrections. Contact support for the next steps.</Notice>}
       <div className="grid gap-3">{["Aadhaar authentication","PAN verification","GST document (optional)","Bank verification","Terms & conditions"].map(item=><div key={item} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#e0e6f1] p-3"><span className="font-semibold text-sm">{item}</span><span className="text-xs text-[#536078]">Not yet available</span></div>)}</div>
       <Notice kind="warning">Secure verification is not configured yet. Do not send identity documents or bank details through support. No approval can be issued from this screen.</Notice>
       <div className="flex flex-wrap gap-2"><button type="button" className={secondary} onClick={()=>setEditing(true)}>Edit saved profile</button><button type="button" className={primary} onClick={onRefresh}>Refresh approval status</button></div>
      </div>}
     <div className="mt-7 border-t border-[#e4e9f2] pt-4 text-sm text-[#536078]">Need help? <Link href="/contact" className="font-semibold text-[#1745bd] underline">Contact BlinkMyAd</Link></div>
    </section>
   </div>
  </div>
 </main>;
}
