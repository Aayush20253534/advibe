"use client";
import * as React from "react";
import {api,Card,Alert,Tag,FetchState,Pager,ActionResult,useRows,useAction,explain,primary,secondary,label,line,date} from "./common";
type Application={id:string;name:string;email:string;status:string;approvalBasis:string|null;submittedAt:string|null};
type Detail=Application&{verificationEnabled:boolean;documents:{id:string;kind:string;status:string;retentionUntil:string}[];reviewHistory:{id:string;action:string;createdAt:string}[]};
export function AdvertiserKycReview(){
 const [waiting,setWaiting]=React.useState(true);
 const list=useRows<Application>("/admin/advertiser-kyc?limit=30"+(waiting?"&queue=waiting":""));
 const [id,setId]=React.useState(""),[detail,setDetail]=React.useState<Detail|null>(null),[error,setError]=React.useState("");
 const [reason,setReason]=React.useState(""),[reference,setReference]=React.useState(""),[decision,setDecision]=React.useState("rejected");
 const [revision,setRevision]=React.useState(0);
 const action=useAction();
 React.useEffect(()=>{if(!id)return;const controller=new AbortController();void api<Detail>("/admin/advertiser-kyc/"+id,{signal:controller.signal}).then(d=>{if(!controller.signal.aborted){setDetail(d);setError("");}}).catch(e=>{if(!controller.signal.aborted)setError(explain(e));});return ()=>controller.abort();},[id,revision]);
 async function download(documentId:string){
  try{const data=await api<{url:string}>("/admin/advertiser-documents/"+documentId+"/download-url");const u=new URL(data.url);if(u.protocol!=="https:"||u.username||u.password)throw Error("Invalid private download URL");const a=document.createElement("a");a.href=u.href;a.target="_blank";a.rel="noopener noreferrer";a.click();}
  catch(e){setError(explain(e));}
 }
 async function review(e:React.FormEvent){e.preventDefault();if(!detail||detail.status!=="under_review")return;
  const ok=await action.mutate("/admin/advertiser-kyc/"+detail.id+"/decision","POST",{decision,reason,...(decision==="approved"?{verificationReference:reference}:{})},"Review decision recorded.");
  if(ok){setReason("");setReference("");if(waiting){setId("");setDetail(null);}else setRevision(x=>x+1);list.first();list.refresh();}
 }
 return <Card title="Advertiser onboarding & KYC" tools={<button className={secondary} onClick={list.refresh}>Refresh applications</button>}>
  <Alert>Document-receipt approval grants access under the configured launch policy; it does not establish identity or bank authenticity. Independent review is a separate approval basis.</Alert>
  <label className={label+" w-full max-w-xs"}>Advertiser KYC queue<select className={line} value={waiting?"waiting":"all"}
   onChange={e=>{setWaiting(e.target.value==="waiting");list.first();setId("");setDetail(null);setError("");action.clear();}}>
    <option value="waiting">Awaiting review</option><option value="all">All onboarding applications</option>
  </select></label>
  <FetchState state={list} empty={waiting?"No advertiser KYC applications awaiting review.":"No advertiser onboarding applications."}/>
  <ActionResult state={action}/>
  <div className="divide-y divide-line">{list.rows.map(row=><div key={row.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
   <div className="min-w-0"><p className="break-words font-semibold">{row.name}</p><p className="break-all text-sm text-ink-muted">{row.email}</p><p className="text-xs text-ink-muted">{row.approvalBasis==="document_receipt"?"Upload-only policy approval":row.approvalBasis==="manual_attestation"?"Independent review attestation":"No recorded approval basis"}</p></div>
   <div className="flex flex-wrap gap-2"><Tag value={row.status}/><button className={secondary} onClick={()=>{setDetail(null);setError("");setId(row.id);setRevision(x=>x+1);setReason("");setReference("");setDecision("rejected");action.clear();}}>Inspect KYC</button></div>
  </div>)}</div><Pager state={list}/>
  {error&&<Alert type="error">{error}</Alert>}
  {id&&<section className="space-y-4 rounded-xl border border-line p-4">
   <div className="flex flex-wrap justify-between gap-2"><h3 className="font-bold">Application details</h3><button className={secondary} onClick={()=>{setId("");setDetail(null);setError("");}}>Close</button></div>
   {detail?.id===id?<><p className="break-words">{detail.name} · <Tag value={detail.status}/></p><p className="text-xs text-ink-muted">Submitted: {date(detail.submittedAt)}</p>
    <div className="grid gap-2">{detail.documents.map(doc=><div key={doc.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line p-3"><span className="uppercase text-sm font-semibold">{doc.kind}</span><Tag value={doc.status}/>{doc.status==="scan_clean"&&["under_review","approved"].includes(detail.status)&&<button className={secondary} onClick={()=>void download(doc.id)}>Download private file</button>}</div>)}</div>
    <div><h4 className="font-semibold">Review history</h4>{detail.reviewHistory.map(row=><p key={row.id} className="break-words text-xs text-ink-muted">{date(row.createdAt)} · {row.action}</p>)}</div>
    {detail.status==="under_review"&&<form className="space-y-3" onSubmit={e=>void review(e)}>
     <label className={label}>Decision<select className={line} value={decision} onChange={e=>setDecision(e.target.value)}><option value="rejected">Return for corrections / reject</option><option value="approved">Approve independent review</option></select></label>
     {decision==="approved"&&<><Alert type="warning">Only approve after an authorized independent verification procedure. Do not enter Aadhaar, PAN or bank numbers in this reference.</Alert><label className={label}>Independent review reference<input className={line} value={reference} onChange={e=>setReference(e.target.value)} required minLength={6} maxLength={100}/></label></>}
     <label className={label}>Reason (no sensitive identifiers)<textarea className={line} value={reason} onChange={e=>setReason(e.target.value)} required minLength={10} maxLength={500}/></label>
     <button className={primary} disabled={action.busy||reason.trim().length<10||decision==="approved"&&(!detail.verificationEnabled||reference.length<6)}>Record review decision</button>
    </form>}
   </>:<p role="status">Loading selected application…</p>}
  </section>}
 </Card>;
}
