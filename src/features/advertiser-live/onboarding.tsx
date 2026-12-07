"use client";

import * as React from "react";
import Link from "next/link";
import {indiaRegionCode} from "@/data/india-regions";
import { IndiaRegionOptions } from "./region-options";
import {Check, CheckCircle2, LockKeyhole, ShieldCheck, UploadCloud, FileText, ArrowRight, ArrowLeft, Mail, UserRound, IdCard, Landmark, Building2, LifeBuoy, LogOut, Info, RefreshCw} from "lucide-react";
import {BrandLogo} from "@/components/brand/brand-logo";
import { uploadCloudinaryForm, type CloudinaryUploadFields } from "@/services/cloudinary-upload";
import {useWorkflowProgress} from "./workflow-progress";
import {api,type LiveSession} from "@/services/api-client";
import {message,field,label,primary,secondary,Notice,type Business} from "./common";

type State={name:string;email:string;referralCode?:string|null;status:string;approved:boolean;profileSaved:boolean;profile:Business|null;
 identityVerificationAvailable:boolean;bankVerificationAvailable:boolean;termsAvailable:boolean};
const initial={name:"",organizationType:"individual",businessName:"",industry:"",addressLine:"",city:"",billingState:"",postalCode:""};
const classifications=[["individual","Individual"],["proprietorship","Proprietorship"],["firm","Firm / partnership"],["company","Company"],["trust_society","Trust / society"],["government","Government organization"],["other","Other organization"]];
type DocumentState={readiness?:{storageEnabled:boolean;policyConfigured:boolean};verificationEnabled:boolean;safetyCheckEnabled?:boolean;legal:{terms:string;privacy:string;digest:string}|null;documents:{id:string;kind:string;status:string;retentionUntil:string}[]};
const documentKinds=[
 ["aadhaar","Aadhaar (approved masked copy)","Use a masked Aadhaar copy with only the last four digits visible.",IdCard],
 ["pan","PAN document","Upload the PAN document associated with your advertiser profile.",FileText],
 ["bank","Bank account evidence","Provide private evidence of the account used for your business.",Landmark],
 ["gst","GST document (optional)","Provide your GST registration document if applicable.",Building2],
] as const;
const docStatus=(status:string|undefined)=>status==="scan_clean"?"Safety check passed":status==="uploaded"?"Safety check pending":status==="scan_rejected"?"Safety check failed · replace file":status==="pending_upload"?"Upload incomplete":"Not uploaded";
function OnboardingDocuments({session,initialReferral,onApproved,onSave,onEdit,review,onReview}:{session:LiveSession;initialReferral:string;onApproved:()=>void;onSave:()=>void;onEdit:()=>void;review:boolean;onReview:(v:boolean)=>void}){
 const observe=useWorkflowProgress("onboarding",session.csrfToken);
 const [data,setData]=React.useState<DocumentState|null>(null);
 const [referralCode,setReferralCode]=React.useState(initialReferral);
 const [error,setError]=React.useState("");
 const [notice,setNotice]=React.useState("");
 const [busy,setBusy]=React.useState(false);
 const [transfer,setTransfer]=React.useState<{kind:string;stage:"preparing"|"uploading"|"confirming"}|null>(null);
 const [statusError,setStatusError]=React.useState("");
 const [statusCurrent,setStatusCurrent]=React.useState(false);
 const transferLock=React.useRef(false);
 const [termsDigest,setTermsDigest]=React.useState(""),[privacyDigest,setPrivacyDigest]=React.useState("");
 const terms=!!data?.legal&&termsDigest===data.legal.digest,privacy=!!data?.legal&&privacyDigest===data.legal.digest;
 const setTerms=(accepted:boolean)=>setTermsDigest(accepted?data?.legal?.digest??"":"");
 const setPrivacy=(accepted:boolean)=>setPrivacyDigest(accepted?data?.legal?.digest??"":"");
 const [bank,setBank]=React.useState({holder:"",ifsc:"",accountNumber:""});
 const bankReady=bank.holder.trim().length>=2&&/^[A-Z]{4}0[A-Z0-9]{6}$/.test(bank.ifsc)&&/^\d{6,34}$/.test(bank.accountNumber);
 const [revision,setRevision]=React.useState(0);
 React.useEffect(()=>{
  const controller=new AbortController();let active=true;let reportedLoadError=false;let timer:ReturnType<typeof setTimeout>|undefined;
  async function refresh(){
   try{
    const value=await api<DocumentState>("/me/onboarding/documents",{signal:controller.signal});
    if(!active)return;
    setData(value);setStatusCurrent(true);setStatusError("");
    const pending=value.safetyCheckEnabled!==false&&documentKinds.some(([kind])=>value.documents.find(d=>d.kind===kind)?.status==="uploaded");
    if(pending)timer=setTimeout(()=>void refresh(),3000);
   }catch(e){
    if(!active)return;
    setStatusCurrent(false);setStatusError(message(e));
    if(!reportedLoadError){observe("documents","load_failed");reportedLoadError=true;}
    timer=setTimeout(()=>void refresh(),10000);
   }
  }
  void refresh();
  return ()=>{active=false;controller.abort();if(timer!==undefined)clearTimeout(timer);};
 },[observe,revision]);
 function refreshStatus(){setStatusCurrent(false);setRevision(x=>x+1);}
 async function upload(kind:string,file:File){
  if(!data?.legal||!privacy||busy||transferLock.current||!statusCurrent)return;
  transferLock.current=true;setBusy(true);setError("");setNotice("");setTransfer({kind,stage:"preparing"});
  try{
   if(!["application/pdf","image/jpeg","image/png"].includes(file.type)||file.size<1||file.size>10485760)throw Error("Choose a PDF, JPEG or PNG up to 10 MB.");
   const intent=await api<{id:string;uploadUrl:string;requiredHeaders:Record<string,string>;uploadMethod?:"PUT"|"POST";uploadFields?:CloudinaryUploadFields}>("/me/onboarding/documents",{method:"POST",csrfToken:session.csrfToken,body:{kind,contentType:file.type,sizeBytes:file.size,privacyDigest:data.legal.digest,acceptPrivacy:true}});
   const target=new URL(intent.uploadUrl);
   if(target.protocol!=="https:"||target.username||target.password)throw Error("Secure upload destination unavailable.");
   setTransfer({kind,stage:"uploading"});
   const response=intent.uploadMethod==="POST"?await uploadCloudinaryForm(intent.uploadUrl,intent.uploadFields,file):await fetch(target,{method:"PUT",body:file,headers:intent.requiredHeaders,credentials:"omit",redirect:"error",referrerPolicy:"no-referrer",signal:AbortSignal.timeout(60000)});
   if(!response.ok)throw Error("Private document upload failed. Please retry.");
   setTransfer({kind,stage:"confirming"});
   await api("/me/onboarding/documents/"+intent.id+"/complete",{method:"POST",csrfToken:session.csrfToken,body:{}});
   setNotice(data.safetyCheckEnabled===false?"Document received. Malware scanning is disabled.":"Document received. Safety-check status updates automatically.");
  }catch(e){setError(message(e));observe("documents","upload_failed");}finally{refreshStatus();setTransfer(null);transferLock.current=false;setBusy(false);}
 }
 async function submit(){
  if(!data?.legal||!terms||!privacy||!bankReady||busy||!ready||!statusCurrent)return;
  setBusy(true);setError("");
  try{await api("/me/onboarding/submit",{method:"POST",csrfToken:session.csrfToken,body:{termsDigest:data.legal.digest,acceptTerms:true,acceptPrivacy:true,bank:{holder:bank.holder,ifsc:bank.ifsc,last4:bank.accountNumber.slice(-4)},referralCode:referralCode.trim()||null}});setBank(v=>({...v,accountNumber:""}));onApproved();}
  catch(e){setError(message(e));observe("terms","submit_failed");}finally{setBusy(false);}
 }
 if(!data)return <div><p role="status">{statusError?"Document requirements could not be loaded.":"Loading document requirements…"}</p>{statusError&&<Notice kind="error">{statusError}</Notice>}<button type="button" className={secondary} onClick={refreshStatus}>Retry</button></div>;
 const latest=documentKinds.map(([kind])=>data.documents.find(d=>d.kind===kind));
 const scanRequired=data.safetyCheckEnabled!==false;
 const accepted=(d:typeof latest[number])=>d?.status==="scan_clean"||(!scanRequired&&d?.status==="uploaded");
 const ready=latest.slice(0,3).every(accepted)&&(!latest[3]||accepted(latest[3]));
 const canUpload=!!data.legal&&privacy&&!busy&&statusCurrent;
 const requiredClean=latest.slice(0,3).filter(accepted).length;
 return <div className="bma-onboard-docflow">
  <div className="bma-onboard-heading"><span className="bma-onboard-eyebrow">Step {review?4:3} of 5</span><h2>{review?"Terms & review":"Identity & business verification"}</h2><p>{review?"Confirm your bank summary and review the current terms before submitting your application.":"Upload the required identity and bank documents for your advertiser account. Your profile is already saved."}</p></div>
  {error&&<Notice kind="error">{error}</Notice>}{statusError&&<Notice kind="warning">Document status could not be refreshed. Retrying automatically; continuing is disabled until current status is confirmed.</Notice>}{notice&&<Notice kind="success">{notice}</Notice>}
  {!review?<><div className="bma-onboard-doc-grid">{documentKinds.map(([kind,title,description,Icon],index)=>{
   const status=latest[index]?.status;
   const stage=transfer?.kind===kind?transfer.stage:status==="uploaded"&&scanRequired?"scanning":null;
   const processing=!!stage;
   const rowCanUpload=canUpload&&!processing;
   const progressTitle=stage==="preparing"?"Preparing secure upload":stage==="uploading"?"Uploading document":stage==="confirming"?"Confirming receipt":"Safety checks in progress";
   return <article key={kind} className="bma-onboard-doc" data-status={processing?"processing":status??"missing"}>
    <div className="bma-onboard-doc-icon"><Icon size={25} strokeWidth={1.8} aria-hidden="true"/></div>
    <div className="bma-onboard-doc-copy"><div className="bma-onboard-doc-title"><h3>{title}</h3><span className={kind==="gst"?"bma-doc-optional":"bma-doc-required"}>{kind==="gst"?"Optional":"Required"}</span></div><p>{description}</p><div className="bma-onboard-doc-meta"><FileText size={13} aria-hidden="true"/> PDF, JPG, PNG <span aria-hidden="true">|</span> Max 10 MB</div><small className="bma-onboard-doc-status">{status==="scan_clean"&&<CheckCircle2 size={13}/>} {processing?progressTitle:!scanRequired&&status==="uploaded"?"Received · not malware scanned":docStatus(status)}</small></div>
    {processing?<div className="bma-onboard-upload-progress" role="status" aria-label={title+": "+progressTitle}><div className="bma-onboard-ring"><svg viewBox="0 0 48 48" aria-hidden="true"><circle cx="24" cy="24" r="20" className="bma-onboard-ring-track"/><circle cx="24" cy="24" r="20" className="bma-onboard-ring-arc"/></svg>{stage==="scanning"?<ShieldCheck size={20}/>:<UploadCloud size={20}/>}</div><div><strong>{progressTitle}</strong><small>{stage==="scanning"?"Waiting for the server’s safety result.":stage==="confirming"?"Checking the received file.":"Keep this page open during transfer."}</small></div></div>:<label className="bma-onboard-upload" aria-disabled={!rowCanUpload} onDragOver={event=>{event.preventDefault();event.dataTransfer.dropEffect=rowCanUpload?"copy":"none";}} onDrop={event=>{event.preventDefault();if(!rowCanUpload)return;const file=event.dataTransfer.files[0];if(file)void upload(kind,file);}}>
      {status==="scan_clean"?<CheckCircle2 size={25} className="bma-onboard-clean-icon" aria-hidden="true"/>:<UploadCloud size={25} strokeWidth={1.8} aria-hidden="true"/>}<span>{!data.legal?(data.readiness?.policyConfigured===false?"Document policy unavailable":"Secure storage unavailable"):!statusCurrent?"Checking status":!privacy?"Accept privacy notice first":busy?"Another upload in progress":status==="scan_clean"?"Safety check passed":!scanRequired&&status==="uploaded"?"Received · unscanned":status==="scan_rejected"?"Choose a replacement":"Drag & drop your file, or"}</span><span className="bma-onboard-choose">{latest[index]?"Replace file":"Choose file"}</span><input aria-label={"Upload "+title} type="file" accept="application/pdf,image/jpeg,image/png" disabled={!rowCanUpload} className="sr-only" onChange={event=>{const file=event.target.files?.[0];if(file&&rowCanUpload)void upload(kind,file);event.target.value="";}}/>
    </label>}
   </article>;
  })}</div>
  <div className="bma-onboard-info"><Info size={19} aria-hidden="true"/><p><strong>{scanRequired?"Documents must pass safety checks before approval.":"Malware scanning is temporarily disabled. Documents remain private and unscanned."}</strong> {data.verificationEnabled?"Independent verification and review are required.":"Document-upload-only mode: identity and bank authenticity are not independently verified."}</p></div>
  {!data.legal?<div className="bma-onboard-blocked" role="status"><LockKeyhole size={18}/><div><h3>Secure uploads are temporarily unavailable</h3><p>{data.readiness?.storageEnabled===false?"Private document storage has not been enabled.":data.readiness?.policyConfigured===false?"The required document policy is not configured.":"Private storage or document policy is not ready."} Do not send sensitive documents through support.</p><button type="button" className="bma-onboard-text-button" onClick={refreshStatus}><RefreshCw size={14}/> Check upload availability</button></div></div>:<div className="bma-onboard-policy"><details><summary>Read document privacy notice</summary><p>{data.legal.privacy}</p></details><label><input type="checkbox" checked={privacy} disabled={busy} onChange={e=>setPrivacy(e.target.checked)}/>I acknowledge the privacy notice and consent to the described document processing.</label></div>}
  <div className="bma-onboard-actions"><button type="button" className="bma-onboard-primary" disabled={!data.legal||!privacy||!ready||busy||!statusCurrent} onClick={()=>onReview(true)}>Continue to terms review <ArrowRight size={17}/></button><button type="button" className="bma-onboard-secondary" disabled={busy} onClick={onSave}>Save &amp; exit</button><button type="button" className="bma-onboard-text-button" disabled={busy} onClick={refreshStatus}><RefreshCw size={15}/> Refresh document status</button></div>
  <div className="bma-onboard-completion" role="status"><div><strong>{requiredClean} of 3 required documents ready</strong><span>{ready&&statusCurrent?(scanRequired?"All required safety checks passed. Continue to terms review.":"Required documents received. Continue to terms review."):(scanRequired?"The next step unlocks after all required safety checks pass.":"The next step unlocks after required documents are received.")}</span></div><progress max={3} value={requiredClean} aria-label="Required documents ready"/></div><p className="bma-onboard-footnote">GST is optional; if uploaded, it must meet the current requirements. Unscanned files are not marked safe.</p>
  </>:<><div className="bma-onboard-info"><ShieldCheck size={19}/><p><strong>{requiredClean} of 3 required documents {scanRequired?"passed safety checks":"received"}.</strong> {scanRequired?"Safety checks do not independently verify identity or bank ownership.":"Malware scanning is disabled; identity and bank ownership are not independently verified."}</p></div>
  {!data.legal||!ready||!privacy?<div className="bma-onboard-blocked"><LockKeyhole size={18}/><p>Return to documents to complete the required checks and consent.</p></div>:<>
  <section className="bma-onboard-review-card"><h3>Bank account details</h3><p>Enter the account holder, IFSC and full account number. Only the last four digits are sent and saved in this summary. Your private bank document provides the full details.</p><div className="grid gap-3 sm:grid-cols-2"><label className={label}>Account holder<input className={field} maxLength={160} value={bank.holder} onChange={e=>setBank(v=>({...v,holder:e.target.value}))}/></label><label className={label}>IFSC code<input className={field} maxLength={11} value={bank.ifsc} onChange={e=>setBank(v=>({...v,ifsc:e.target.value.toUpperCase()}))}/></label><label className={label}>Bank account number<input className={field} type="text" inputMode="numeric" autoComplete="off" spellCheck={false} maxLength={34} value={bank.accountNumber} onChange={e=>setBank(v=>({...v,accountNumber:e.target.value.replace(/[^0-9]/g,"")}))}/></label></div></section>
  <section className="bma-onboard-review-card">
   <h3>Referral code <span className="bma-doc-optional">Optional</span></h3>
   <p>Enter the account ID of the advertiser who referred you. A qualifying referral earns you 500 BMA in campaign credits only after full advertiser onboarding is approved. Email verification alone does not credit BMA. BMA isn’t cash or admin-added funds.</p>
   <label className={label}>Referrer’s account ID<input className={field} maxLength={65} autoComplete="off" autoCapitalize="characters" spellCheck={false}
    placeholder="BMA-UTT-LKW-ADV-012345" value={referralCode} onChange={e=>setReferralCode(e.target.value.toUpperCase())} disabled={busy}/></label>
  </section>
  <section className="bma-onboard-review-card bma-onboard-policy"><h3>Advertiser terms</h3><details><summary>Read terms and conditions</summary><p>{data.legal.terms}</p></details><label><input type="checkbox" checked={terms} disabled={busy} onChange={e=>setTerms(e.target.checked)}/>I accept the terms and conditions.</label></section>
  </>}
  <div className="bma-onboard-actions"><button type="button" className="bma-onboard-primary" disabled={busy||!data.legal||!ready||!terms||!privacy||!bankReady||!statusCurrent} onClick={()=>void submit()}>{busy?"Processing…":"Submit onboarding"}<ArrowRight size={17}/></button><button type="button" className="bma-onboard-secondary" disabled={busy} onClick={()=>{setBank(v=>({...v,accountNumber:""}));onReview(false);}}><ArrowLeft size={16}/> Back to documents</button></div>
  </>}
  <div className="bma-onboard-help"><button type="button" className="bma-onboard-text-button" disabled={busy} onClick={onEdit}>Edit saved profile</button><button type="button" className="bma-onboard-text-button" disabled={busy} onClick={onApproved}>Refresh approval status</button><Link href="/contact"><LifeBuoy size={16}/> Need help? Contact BlinkMyAd</Link></div>
 </div>;
}

const stages=[["Email verification","Email verified at signup",Mail],["Account type & profile","Account type and basic information",UserRound],["Documents & bank evidence","Provide required private documents",IdCard],["Terms & review","Review and accept advertiser terms",FileText],["Approval","Account access after approval",CheckCircle2]] as const;
function SecurityArt(){return <div className="bma-onboard-art" aria-hidden="true"><svg viewBox="0 0 300 150" fill="none"><defs><linearGradient id="ob-shield" x1="100" y1="12" x2="200" y2="116" gradientUnits="userSpaceOnUse"><stop stopColor="#83c8ff"/><stop offset="1" stopColor="#1245f5"/></linearGradient><linearGradient id="ob-base" x1="150" y1="115" x2="150" y2="150" gradientUnits="userSpaceOnUse"><stop stopColor="#59aaff"/><stop offset="1" stopColor="#1440ba"/></linearGradient></defs><path d="M45 132h210v18H45z" fill="url(#ob-base)"/><ellipse cx="150" cy="132" rx="105" ry="18" fill="#4594ff" stroke="#84c4ff" strokeWidth="1.5"/><path d="M150 9C131 22 112 26 98 28v40c0 30 21 50 52 64 31-14 52-34 52-64V28c-14-2-33-6-52-19Z" fill="url(#ob-shield)" stroke="#9cd7ff" strokeWidth="4"/><path d="M150 19c-14 9-30 15-43 17v32c0 24 17 42 43 55 26-13 43-31 43-55V36c-13-2-29-8-43-17Z" fill="#1555db" stroke="#519aff" strokeWidth="2"/><rect x="133" y="61" width="34" height="29" rx="5" fill="#eaf6ff"/><path d="M140 61v-8a10 10 0 0 1 20 0v8" stroke="#eaf6ff" strokeWidth="5" strokeLinecap="round"/><path d="M150 71v9" stroke="#1754d7" strokeWidth="4" strokeLinecap="round"/><circle cx="225" cy="47" r="3" fill="#a8dcff"/><circle cx="69" cy="68" r="2" fill="#a8dcff"/></svg></div>; }

export function AdvertiserOnboarding({session,onSignOut,onRefresh}:{session:LiveSession;onSignOut:()=>void;onRefresh:()=>void}){
 const observe=useWorkflowProgress("onboarding",session.csrfToken);
 const [data,setData]=React.useState<State|null>(null);
 const [form,setForm]=React.useState(initial);
 const [error,setError]=React.useState("");
 const [saved,setSaved]=React.useState("");
 const [busy,setBusy]=React.useState(false);
 const [revision,setRevision]=React.useState(0);
 const [editing,setEditing]=React.useState(false);
 const [review,setReview]=React.useState(false);
 React.useEffect(()=>{
  let active=true;const controller=new AbortController();
  void api<State>("/me/onboarding",{signal:controller.signal}).then(value=>{
   if(!active)return;
   setData(value);setError("");setForm({name:value.name,organizationType:value.profile?.organizationType??"individual",
    businessName:value.profile?.legalName??(value.profile?.organizationType!=="individual"?value.profile?.displayName??"":""),industry:value.profile?.industry??"",addressLine:value.profile?.addressLine??"",
    city:value.profile?.city??"",billingState:indiaRegionCode(value.profile?.billingState??""),postalCode:value.profile?.postalCode??""});
  }).catch(e=>{if(active){setError(message(e));observe("profile","load_failed");}});
  return ()=>{active=false;controller.abort();};
 },[observe,revision]);
 const update=(key:keyof typeof initial,value:string)=>setForm(previous=>({...previous,[key]:value}));
 async function save(event:React.FormEvent){
  event.preventDefault();setBusy(true);setError("");setSaved("");
  try{await api("/me/onboarding/profile",{method:"PATCH",csrfToken:session.csrfToken,body:form});
   setEditing(false);setSaved("Profile saved. Complete the remaining onboarding steps.");setRevision(x=>x+1);
  }catch(e){setError(message(e));observe("profile","save_failed");}finally{setBusy(false);}
 }
 const locked=data?.status==="under_review"||data?.status==="approved";
 const step=locked?4:data?.profileSaved&&!editing?(review?3:2):1;
 const readyToObserve=Boolean(data);
 React.useEffect(()=>{if(readyToObserve)observe(step===4?"approval":step===3?"terms":step===2?"documents":"profile");},[readyToObserve,observe,step]);
 return <main className="bma-onboard min-h-screen bg-[#f4f7fc] text-[#171a20]" data-advertiser-onboarding="true">
  <header className="bma-onboard-header"><div className="bma-onboard-header-inner"><BrandLogo href="" inverse width={170}/><button type="button" onClick={onSignOut}><LogOut size={17}/> Save &amp; exit</button></div></header>
  <div className="bma-onboard-shell">
   <div className="bma-onboard-intro"><div className="bma-onboard-hero-icon"><ShieldCheck size={32} strokeWidth={1.7}/></div><div className="bma-onboard-hero-copy"><p>Secure onboarding</p><h1>Let’s get your account ready.</h1><span>The advertiser workspace unlocks only after successful KYC approval.</span></div><SecurityArt/></div>
   <div className="bma-onboard-layout">
    <aside className="bma-onboard-stepper" aria-label="Onboarding progress"><h2>Your onboarding</h2><p>Complete these 5 steps to start advertising on BlinkMyAd.</p><ol>{stages.map(([title,detail,Icon],index)=>{
     const done=index===0||(index===1&&!!data?.profileSaved&&!editing)||(index===2&&review&&!!data?.profileSaved&&!editing)||(locked&&index<4)||(data?.approved&&index===4);
     const active=index===step&&!done;
     return <li key={title} aria-current={active?"step":undefined} data-done={done?"true":undefined} data-active={active?"true":undefined}><span className="bma-onboard-step-number">{done?<Check size={14} strokeWidth={3}/>:index+1}</span><div className="bma-onboard-step-body"><span className="bma-onboard-step-icon"><Icon size={20} strokeWidth={1.8}/></span><div><strong>{index+1}. {title}</strong><small>{detail}</small></div></div></li>;
    })}</ol><div className="bma-onboard-step-note"><ShieldCheck size={18}/><span>Your saved profile and received documents are retained according to the document policy.</span></div></aside>
    <section className="bma-onboard-panel">
     {error&&<Notice kind="error">{error}</Notice>}
     {saved&&<Notice kind="success">{saved}</Notice>}
     {!data?<div className="space-y-4"><p role="status">{error?"Could not retrieve onboarding progress.":"Loading your saved onboarding progress…"}</p>{error&&<button className={secondary} onClick={()=>setRevision(x=>x+1)}>Retry</button>}</div>:
      locked?<div className="space-y-4"><h2 className="text-2xl font-bold">Verification status</h2><p>{data.approved?"Your account is approved. Refresh access to continue.":"Your application is under review. Portal access remains locked."}</p><button type="button" className={primary} onClick={onRefresh}>Refresh approval status</button></div>:
      step===1?<form onSubmit={e=>void save(e)} className="space-y-5">
       <div><p className="text-xs font-bold uppercase tracking-wider text-[#1958f5]">Step 2 of 5</p><h2 className="mt-1 text-2xl font-bold">Account type &amp; profile</h2><p className="mt-2 text-sm text-[#536078]">Provide basic information. Saving this step does not verify your identity.</p></div>
       <div className="grid gap-4 sm:grid-cols-2">
        <label className={label}>Full name<input required maxLength={100} className={field} value={form.name} onChange={e=>update("name",e.target.value)}/></label>
        <label className={label}>Verified email<input className={field} value={data.email} readOnly/></label>
        <label className={label}>Account / organization type<select aria-label="Account / organization type" className={field} value={form.organizationType} onChange={e=>update("organizationType",e.target.value)}>{classifications.map(([value,title])=><option key={value} value={value}>{title}</option>)}</select></label>
        <label className={label}>Legal business name{form.organizationType==="individual"&&<span className="text-xs text-[#536078]">Optional for individuals</span>}<input aria-label="Legal business name" required={form.organizationType!=="individual"} minLength={2} maxLength={160} autoComplete="organization" placeholder="e.g. Amplify World" className={field} value={form.businessName} onChange={e=>update("businessName",e.target.value)}/></label>
        <label className={label}>Industry / category<input required maxLength={100} className={field} value={form.industry} onChange={e=>update("industry",e.target.value)}/></label>
        <label className={label+" sm:col-span-2"}>Address<input required maxLength={250} className={field} value={form.addressLine} onChange={e=>update("addressLine",e.target.value)}/></label>
        <label className={label}>City<input required maxLength={40} className={field} value={form.city} onChange={e=>update("city",e.target.value)}/></label>
        <label className={label}>State or union territory<select aria-label="State or union territory" required className={field} value={form.billingState} onChange={e=>update("billingState",e.target.value)}><IndiaRegionOptions/></select></label>
        <label className={label}>PIN code<input required inputMode="numeric" pattern="[1-9][0-9]{5}" maxLength={6} className={field} value={form.postalCode} onChange={e=>update("postalCode",e.target.value)}/></label>
       </div><p className="text-sm text-ink-muted">Your state and city are part of your shareable account ID. Your street address is not included.</p><button className="bma-onboard-primary" disabled={busy}>{busy?"Saving…":"Save & continue"}<ArrowRight size={16} aria-hidden="true"/></button>
      </form>:<div className="space-y-3">
       {data.status==="rejected"&&<Notice kind="error">Verification requires corrections. Contact support for the next steps.</Notice>}
       <OnboardingDocuments session={session} initialReferral={data.referralCode??""} onApproved={onRefresh} onSave={onSignOut} onEdit={()=>{setReview(false);setEditing(true);}} review={review} onReview={value=>{setReview(value);document.querySelector(".bma-onboard-panel")?.scrollIntoView({block:"start",behavior:"instant"});}}/>
      </div>}
     {(step===1||locked)&&<div className="bma-onboard-help"><Link href="/contact"><LifeBuoy size={16}/> Need help? Contact BlinkMyAd</Link></div>}

    </section>
   </div>
  </div>
 </main>;
}
