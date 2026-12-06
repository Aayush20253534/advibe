"use client";

import * as React from "react";
import Link from "next/link";
import {CheckCircle2, LockKeyhole, ShieldCheck, UploadCloud, FileText, ArrowRight, MailCheck, Building2, LifeBuoy} from "lucide-react";
import {BrandLogo} from "@/components/brand/brand-logo";
import { uploadCloudinaryForm, type CloudinaryUploadFields } from "@/services/cloudinary-upload";
import {api,type LiveSession} from "@/services/api-client";
import {message,field,label,primary,secondary,Notice,type Business} from "./common";

type State={name:string;email:string;status:string;approved:boolean;profileSaved:boolean;profile:Business|null;
 identityVerificationAvailable:boolean;bankVerificationAvailable:boolean;termsAvailable:boolean};
const initial={name:"",organizationType:"individual",businessName:"",industry:"",addressLine:"",city:"",billingState:"",postalCode:""};
const classifications=[["individual","Individual"],["proprietorship","Proprietorship"],["firm","Firm / partnership"],["company","Company"],["trust_society","Trust / society"],["government","Government organization"],["other","Other organization"]];
type DocumentState={readiness?:{storageEnabled:boolean;policyConfigured:boolean};verificationEnabled:boolean;legal:{terms:string;privacy:string;digest:string}|null;documents:{id:string;kind:string;status:string;retentionUntil:string}[]};
const documentKinds=[["aadhaar","Aadhaar (approved masked copy)"],["pan","PAN document"],["bank","Bank account evidence"],["gst","GST document (optional)"]] as const;
function OnboardingDocuments({session,onApproved}:{session:LiveSession;onApproved:()=>void}){
 const [data,setData]=React.useState<DocumentState|null>(null);
 const [error,setError]=React.useState("");
 const [notice,setNotice]=React.useState("");
 const [busy,setBusy]=React.useState(false);
 const [terms,setTerms]=React.useState(false),[privacy,setPrivacy]=React.useState(false);
 const [bank,setBank]=React.useState({holder:"",ifsc:"",last4:""});
 const bankReady=bank.holder.trim().length>=2&&/^[A-Z]{4}0[A-Z0-9]{6}$/.test(bank.ifsc)&&/^\d{4}$/.test(bank.last4);
 const [revision,setRevision]=React.useState(0);
 React.useEffect(()=>{const controller=new AbortController();let active=true;
  void api<DocumentState>("/me/onboarding/documents",{signal:controller.signal}).then(value=>{if(active)setData(value);}).catch(e=>{if(active)setError(message(e));});
  return ()=>{active=false;controller.abort();};
 },[revision]);
 async function upload(kind:string,file:File){
  if(!data?.legal||!privacy)return;
  setBusy(true);setError("");setNotice("");
  try{
   if(!["application/pdf","image/jpeg","image/png"].includes(file.type)||file.size<1||file.size>10485760)throw Error("Choose a PDF, JPEG or PNG up to 10 MB.");
   const intent=await api<{id:string;uploadUrl:string;requiredHeaders:Record<string,string>;uploadMethod?:"PUT"|"POST";uploadFields?:CloudinaryUploadFields}>("/me/onboarding/documents",{method:"POST",csrfToken:session.csrfToken,body:{kind,contentType:file.type,sizeBytes:file.size,privacyDigest:data.legal.digest,acceptPrivacy:true}});
   const target=new URL(intent.uploadUrl);
   if(target.protocol!=="https:"||target.username||target.password)throw Error("Secure upload destination unavailable.");
   const response=intent.uploadMethod==="POST"?await uploadCloudinaryForm(intent.uploadUrl,intent.uploadFields,file):await fetch(target,{method:"PUT",body:file,headers:intent.requiredHeaders,credentials:"omit",redirect:"error",referrerPolicy:"no-referrer",signal:AbortSignal.timeout(60000)});
   if(!response.ok)throw Error("Private document upload failed. Please retry.");
   await api("/me/onboarding/documents/"+intent.id+"/complete",{method:"POST",csrfToken:session.csrfToken,body:{}});
   setNotice("Document received. Refresh to see its safety-check status.");setRevision(x=>x+1);
  }catch(e){setError(message(e));}finally{setBusy(false);}
 }
 async function submit(){
  if(!data?.legal||!terms||!privacy||!bankReady)return;
  setBusy(true);setError("");
  try{await api("/me/onboarding/submit",{method:"POST",csrfToken:session.csrfToken,body:{termsDigest:data.legal.digest,acceptTerms:true,acceptPrivacy:true,bank}});onApproved();}
  catch(e){setError(message(e));}finally{setBusy(false);}
 }
 if(!data)return <div><p role="status">Loading document requirements…</p>{error&&<Notice kind="error">{error}</Notice>}<button type="button" className={secondary} onClick={()=>setRevision(x=>x+1)}>Retry</button></div>;
 const latest=documentKinds.map(([kind])=>data.documents.find(d=>d.kind===kind));
 const ready=latest.slice(0,3).every(d=>d?.status==="scan_clean")&&(!latest[3]||latest[3].status==="scan_clean");
 return <div className="space-y-4">
  {error&&<Notice kind="error">{error}</Notice>}{notice&&<Notice kind="success">{notice}</Notice>}
  <Notice kind="warning">{data.verificationEnabled?"Independent verification and review are required before approval.":"Document-upload-only mode: identity and bank authenticity are not independently verified. Required uploads and safety checks remain compulsory."}</Notice>
  {!data.legal?<><div className="bma-onboard-blocked" role="status"><LockKeyhole size={22}/><div><h3>Secure uploads are temporarily unavailable</h3><p>{data.readiness?.storageEnabled===false?"Private document storage has not been enabled.":data.readiness?.policyConfigured===false?"The required document policy is not configured.":"Private storage or document policy is not ready."} Your profile has been saved. Do not send identity or bank documents through email or support.</p><button type="button" className={secondary} onClick={()=>setRevision(x=>x+1)}>Check upload availability</button></div></div><div className="bma-onboard-doc-grid">{documentKinds.map(([kind,title])=><div key={kind} className="bma-onboard-doc"><FileText size={24} aria-hidden="true"/><h3>{title}</h3><p>{kind==="gst"?"Optional":"Required"} · PDF, JPEG or PNG · up to 10 MB</p><button type="button" disabled className="bma-onboard-upload"><UploadCloud size={17}/> Upload document</button><small>Available when secure storage is ready</small></div>)}</div></>:<>
   <div className="space-y-3 rounded-lg border border-[#e0e6f1] p-4"><details><summary className="cursor-pointer font-semibold">Read privacy notice before uploading</summary><p className="mt-2 whitespace-pre-wrap break-words text-sm">{data.legal.privacy}</p></details><label className="flex items-start gap-2 text-sm"><input type="checkbox" checked={privacy} onChange={e=>setPrivacy(e.target.checked)}/>I acknowledge the privacy notice and consent to the described document processing.</label></div>
   <div className="bma-onboard-doc-grid">{documentKinds.map(([kind,title],index)=><div key={kind} className="bma-onboard-doc"><FileText size={24} aria-hidden="true"/>
    <h3>{title}</h3><p>{kind==="gst"?"Optional":"Required"} · PDF, JPEG or PNG · up to 10 MB</p><label className="bma-onboard-upload" aria-disabled={busy||!privacy}><UploadCloud size={17} aria-hidden="true"/> {latest[index]?"Replace document":"Upload document"}<input aria-label={"Upload "+title} type="file" accept="application/pdf,image/jpeg,image/png" disabled={busy||!privacy} className="sr-only" onChange={e=>{const file=e.target.files?.[0];if(file)void upload(kind,file);e.target.value="";}}/></label>
    <p className="mt-2 text-xs text-[#536078]">{latest[index]?.status==="scan_clean"?"Received — safety check passed; not independently verified":latest[index]?.status==="uploaded"?"Safety check pending":latest[index]?.status==="scan_rejected"?"Safety check failed; upload a replacement":latest[index]?.status==="pending_upload"?"Upload incomplete":"Not uploaded"}</p>
   </div>)}</div>
   <button type="button" disabled={busy} className={secondary} onClick={()=>setRevision(x=>x+1)}>Refresh document status</button>
   <div className="space-y-3 rounded-lg border border-[#e0e6f1] p-4"><h3 className="font-bold">Bank account details</h3><p className="text-xs text-[#536078]">Enter the holder, IFSC and last four digits only. The private bank evidence supplies the full account information; this summary does not verify ownership.</p><div className="grid gap-3 sm:grid-cols-2"><label className={label}>Account holder<input className={field} maxLength={160} value={bank.holder} onChange={e=>setBank(v=>({...v,holder:e.target.value}))}/></label><label className={label}>IFSC code<input className={field} maxLength={11} value={bank.ifsc} onChange={e=>setBank(v=>({...v,ifsc:e.target.value.toUpperCase()}))}/></label><label className={label}>Last four account digits<input className={field} inputMode="numeric" maxLength={4} value={bank.last4} onChange={e=>setBank(v=>({...v,last4:e.target.value.replace(/[^0-9]/g,"")}))}/></label></div></div>
   <div className="space-y-3 rounded-lg border border-[#e0e6f1] p-4">
    <h3 className="font-bold">Terms &amp; review</h3>
    <details><summary className="cursor-pointer font-semibold">Read terms and conditions</summary><p className="mt-2 whitespace-pre-wrap break-words text-sm">{data.legal.terms}</p></details>
    <label className="flex items-start gap-2 text-sm"><input type="checkbox" checked={terms} onChange={e=>setTerms(e.target.checked)}/>I accept the terms and conditions.</label>
   </div>
   <button type="button" className={primary} disabled={busy||!ready||!terms||!privacy||!bankReady} onClick={()=>void submit()}>{busy?"Processing…":"Submit onboarding"}</button>
   {!ready&&<p className="text-xs text-[#536078]">Complete required uploads and safety checks first. GST is optional.</p>}
  </>}
 </div>;
}
const stages=["Email verified at signup","Account type & profile","Documents & bank evidence","Terms & review","Approval"];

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
   setEditing(false);setSaved("Profile saved. Complete the remaining onboarding steps.");setRevision(x=>x+1);
  }catch(e){setError(message(e));}finally{setBusy(false);}
 }
 const step=data?.profileSaved&&!editing?2:1;
 const locked=data?.status==="under_review"||data?.status==="approved";
 return <main className="bma-onboard min-h-screen bg-[#f4f7fc] text-[#171a20]" data-advertiser-onboarding="true">
  <header className="bg-[#0b1c38] text-white"><div className="mx-auto flex max-w-[1200px] flex-wrap items-center justify-between gap-3 px-4 py-4 sm:px-8">
   <BrandLogo href="" inverse width={170}/><button type="button" onClick={onSignOut} className="rounded-lg border border-white/40 px-4 py-2 text-sm font-semibold">Save &amp; exit</button>
  </div></header>
  <div className="mx-auto max-w-[1200px] px-4 py-8 sm:px-8 sm:py-12">
   <div className="bma-onboard-intro mb-7 flex items-start gap-3"><ShieldCheck className="mt-1 shrink-0 text-[#1958f5]" size={30}/><div><p className="text-xs font-bold uppercase tracking-[.16em] text-[#1958f5]">Secure onboarding</p><h1 className="mt-1 text-3xl font-bold tracking-tight sm:text-4xl">Let’s get your account ready.</h1><p className="mt-2 text-sm text-[#4b586d]">The advertiser workspace unlocks only after successful KYC approval.</p></div></div>
   <div className="grid gap-5 lg:grid-cols-[260px_minmax(0,1fr)]">
    <aside className="rounded-2xl border border-[#dce4f1] bg-white p-5" aria-label="Onboarding progress">
     <p className="mb-4 text-xs font-bold tracking-wider text-[#536078]">YOUR ONBOARDING</p>
     <ol className="grid gap-3">{stages.map((stage,index)=><li key={stage} aria-current={index===step?"step":undefined} className={"flex items-center gap-3 rounded-lg p-2 text-sm "+(index===step?"bg-[#e9efff] font-bold text-[#1745bd]":"text-[#536078]")}>
      {index===0||(index===1&&data?.profileSaved)?<CheckCircle2 size={18} className="shrink-0 text-[#12805b]" aria-hidden="true"/>:index>step?<LockKeyhole size={17} className="shrink-0" aria-hidden="true"/>:<span className="grid h-[18px] w-[18px] shrink-0 place-items-center rounded-full bg-[#1958f5] text-[10px] text-white">{index+1}</span>}{stage}
     </li>)}</ol>
     <div className="bma-onboard-assurance"><MailCheck size={18}/><div><strong>Email verified</strong><small>Signup completed</small></div></div><div className="bma-onboard-assurance"><Building2 size={18}/><div><strong>Business workspace</strong><small>{data?.profileSaved?"Profile saved":"Profile setup pending"}</small></div></div><p className="mt-5 border-t border-[#e4e9f2] pt-4 text-xs text-[#536078]">Your saved profile is retained when you sign out.</p>
    </aside>
    <section className="bma-onboard-panel min-w-0 rounded-2xl border border-[#dce4f1] bg-white p-5 shadow-sm sm:p-8">
     {error&&<Notice kind="error">{error}</Notice>}
     {saved&&<Notice kind="success">{saved}</Notice>}
     {!data?<div className="space-y-4"><p role="status">{error?"Could not retrieve onboarding progress.":"Loading your saved onboarding progress…"}</p>{error&&<button className={secondary} onClick={()=>setRevision(x=>x+1)}>Retry</button>}</div>:
      locked?<div className="space-y-4"><h2 className="text-2xl font-bold">Verification status</h2><p>{data.approved?"Your account is approved. Refresh access to continue.":"Your application is under review. Portal access remains locked."}</p><button type="button" className={primary} onClick={onRefresh}>Refresh approval status</button></div>:
      step===1?<form onSubmit={e=>void save(e)} className="space-y-5">
       <div><p className="text-xs font-bold uppercase tracking-wider text-[#1958f5]">Step 2 of 5</p><h2 className="mt-1 text-2xl font-bold">Account type &amp; profile</h2><p className="mt-2 text-sm text-[#536078]">Provide basic information. Saving this step does not verify your identity.</p></div>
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
       </div><button className={primary} disabled={busy}>{busy?"Saving…":"Save & continue"}<ArrowRight size={16} aria-hidden="true"/></button>
      </form>:<div className="space-y-5"><div><p className="text-xs font-bold uppercase tracking-wider text-[#1958f5]">Steps 3–4 of 5</p><h2 className="mt-1 text-2xl font-bold">Identity &amp; business verification</h2><p className="mt-2 text-sm text-[#536078]">Your basic profile has been saved. Upload the required documents and review the terms before submitting. No second email OTP is needed.</p></div>
       {data.status==="rejected"&&<Notice kind="error">Verification requires corrections. Contact support for the next steps.</Notice>}
       <OnboardingDocuments session={session} onApproved={onRefresh}/>
       <div className="flex flex-wrap gap-2"><button type="button" className={secondary} onClick={()=>setEditing(true)}>Edit saved profile</button><button type="button" className={primary} onClick={onRefresh}>Refresh approval status</button></div>
      </div>}
     <div className="mt-7 border-t border-[#e4e9f2] pt-4 text-sm text-[#536078]"><LifeBuoy size={17} aria-hidden="true" className="mr-2 inline"/>Need help? <Link href="/contact" className="font-semibold text-[#1745bd] underline">Contact BlinkMyAd</Link></div>
    </section>
   </div>
  </div>
 </main>;
}
