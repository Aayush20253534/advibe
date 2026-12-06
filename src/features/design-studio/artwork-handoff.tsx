"use client";

import * as React from "react";
import Link from "next/link";
import {Paperclip} from "lucide-react";
import {Button} from "@/components/ui";
import {api,apiPage,newIdempotencyKey} from "@/services/api-client";
import {prepareSupportScreenshot,type ScreenshotDraft} from "@/features/support/screenshots";

type Request={id:string;designName:string|null;status:string;estimate:{label:string};finalQuote?:{payment?:unknown}|null};
type Props={businessId:string;csrfToken:string;source:File|null;latestRequestId:string;productName:string;scale:number;offset:number;offsetX:number};

export function StudioArtworkHandoff({businessId,csrfToken,source,latestRequestId,productName,scale,offset,offsetX}:Props){
 const [requests,setRequests]=React.useState<Request[]>([]);
 const [requestId,setRequestId]=React.useState("");
 const [status,setStatus]=React.useState<{open:boolean;progress?:string;error?:string;ticket?:string}>({open:false});
 const attempt=React.useRef<{key:string;signature:string;draft:ScreenshotDraft;ticket?:string}|null>(null);
 const pending=React.useRef(false);
 const headingId=React.useId();
 const open=status.open;
 React.useEffect(()=>{
  if(!open||!source)return;
  const controller=new AbortController();
  void apiPage<Request>("/businesses/"+encodeURIComponent(businessId)+"/studio/quote-requests?view=open",controller.signal).then(({data})=>{
   if(controller.signal.aborted)return;
   const choices=data.filter(row=>row.status==="REQUESTED"||row.status==="REVIEWED").filter(row=>!row.finalQuote?.payment);
   setRequests(choices);
   setRequestId(current=>choices.some(row=>row.id===latestRequestId)?latestRequestId:
    choices.some(row=>row.id===current)?current:choices[0]?.id??"");
  }).catch(e=>{if(!controller.signal.aborted)setStatus({open:true,error:e instanceof Error?e.message:"Could not load your quote requests."});});
  return ()=>controller.abort();
 },[open,source,businessId,latestRequestId]);
 async function send(){
  if(!source||pending.current||!requests.some(row=>row.id===requestId))return;
  const signature=JSON.stringify([businessId,requestId,productName,scale,offset,offsetX]);
  if(attempt.current?.signature!==signature||attempt.current.draft.file!==source)
   attempt.current={signature,key:newIdempotencyKey(),draft:{file:source}};
  const current=attempt.current;
  if(current.ticket){setStatus({open:true,ticket:current.ticket});return;}
  pending.current=true;
  setStatus({open:true,progress:"Preparing private upload…"});
  try{
   const screenshotId=await prepareSupportScreenshot(current.draft,businessId,csrfToken,progress=>setStatus({open:true,progress:progress.replace(/screenshot/i,"artwork")}));
   setStatus({open:true,progress:"Sending artwork to Studio support…"});
   const data=await api<{id:string}>("/support/tickets",{csrfToken,method:"POST",idempotencyKey:current.key,body:{
    category:"DESIGN_STUDIO",businessId,screenshotId,subject:"Studio artwork for "+requestId,
    description:"Design Studio quote request: "+requestId+"\nOriginal PNG for production review; not an approved print proof. "+
      "Current preview: "+productName+"; scale "+scale+"%; horizontal position "+offsetX+"%; vertical position "+offset+"%.",
   }});
   current.ticket=data.id;
   setStatus({open:true,ticket:data.id});
  }catch(e){setStatus({open:true,error:e instanceof Error?e.message:"The artwork was not sent. Try again."});}
  finally{pending.current=false;}
 }
 return <section aria-labelledby={headingId} className="grid min-w-0 gap-3 rounded-2xl border border-line bg-surface p-5">
  <h2 id={headingId} className="flex items-center gap-2 font-heading text-lg font-bold text-ink"><Paperclip size={17} aria-hidden="true"/> Artwork handoff</h2>
  <p className="text-sm text-ink-muted">Previewing doesn’t send your PNG. After you request a quote, you can share the original PNG privately with Studio support for print review.</p>
  {!open?<Button type="button" variant="outline" onClick={()=>setStatus({open:true})} disabled={!source}>Choose a quote to share artwork</Button>:<>
   {!source?<p className="text-sm text-ink-muted">Choose your print artwork above.</p>:<>
    <label className="grid min-w-0 gap-1 text-sm font-semibold">Studio quote request
     <select className="min-h-10 min-w-0 rounded-lg border border-line bg-white px-3 py-2 text-sm" value={requestId} disabled={!!status.progress||!requests.length}
      onChange={e=>{setRequestId(e.target.value);setStatus({open:true});}}>
      <option value="">Choose a request</option>
      {requests.map(row=><option key={row.id} value={row.id}>{row.designName||row.estimate.label} · {row.id.slice(0,8)}</option>)}
     </select>
    </label>
    {!requests.length&&!status.error&&<p className="text-sm text-ink-muted">No open requests found yet. Request a quote to attach artwork.</p>}
    <Button type="button" disabled={!requestId||!!status.progress||!!status.ticket} onClick={()=>void send()}>
     {status.progress??"Send PNG privately to Studio support"}
    </Button>
   </>}
   {status.progress&&<p role="status" className="text-sm text-ink-muted">{status.progress}</p>}
   {status.error&&<p role="alert" className="text-sm text-red-700">{status.error}</p>}
   {status.ticket&&<p role="status" className="break-all text-sm text-ink-muted">Artwork sent for review. Ticket {status.ticket}. <Link href="/advertiser/support" className="font-semibold text-signal underline">Open Help &amp; Support</Link></p>}
  </>}
 </section>;
}
