"use client";

import * as React from "react";
import {Button} from "@/components/ui";

type PreviewPhase="closed"|"agreement"|"private-details"|"review"|"done";

/** Only a step checkpoint survives a refresh; field values and files never leave the page. */
export function DriverOnboardingPreview({city,vehicle,placement,progressKey}:{city:string;vehicle:string;placement:string;progressKey:string}){
 const [phase,setPhase]=React.useState<PreviewPhase>("closed");
 const [accepted,setAccepted]=React.useState(false),[privacy,setPrivacy]=React.useState(false),[ready,setReady]=React.useState(false);
 const [licence,setLicence]=React.useState(false),[pan,setPan]=React.useState(false),[aadhaar,setAadhaar]=React.useState(false),[detailsError,setDetailsError]=React.useState("");
 const checkpointKey="bma-driver-preview-step:"+progressKey;
 function advance(next:Exclude<PreviewPhase,"closed"|"agreement">){
  try{sessionStorage.setItem(checkpointKey,next);}catch{/* storage may be unavailable */}
  setPhase(next);
 }
 function restart(){
  try{sessionStorage.removeItem(checkpointKey);}catch{/* storage may be unavailable */}
  setAccepted(false);setPrivacy(false);setReady(false);setLicence(false);setPan(false);setAadhaar(false);setDetailsError("");setPhase("agreement");
 }
 function chooseDocument(event:React.ChangeEvent<HTMLInputElement>,setReady:(value:boolean)=>void){
  const file=event.currentTarget.files?.[0];
  setDetailsError("");
  const allowed=Boolean(file&&file.size>0&&file.size<=10*1024*1024&&["image/jpeg","image/png","application/pdf"].includes(file.type));
  if(file&&!allowed)setDetailsError("Choose a PDF, JPEG or PNG up to 10 MB.");
  setReady(allowed);
  event.currentTarget.value="";
 }
 function reviewDetails(event:React.FormEvent<HTMLFormElement>){
  event.preventDefault();
  const form=event.currentTarget,data=new FormData(form);
  if(!licence||!pan){setDetailsError("Choose your driving licence and PAN first.");return;}
  if(data.get("account")!==data.get("confirmAccount")){setDetailsError("Account numbers don’t match.");return;}
  // Keep no document, identifier, field value or filename. Nothing is sent.
  form.reset();
  setLicence(false);setPan(false);setAadhaar(false);setDetailsError("");advance("review");
 }
 function open(){
  let checkpoint:string|null=null;
  try{checkpoint=sessionStorage.getItem(checkpointKey);}catch{/* storage may be unavailable */}
  if(checkpoint==="private-details"||checkpoint==="review"||checkpoint==="done"){setPhase(checkpoint);return;}
  restart();
 }
 if(phase==="closed")return <Button className="mt-3" type="button" variant="outline" onClick={open}>Preview steps 4 and 5</Button>;
 return <section aria-labelledby="driver-test-onboarding" className="mt-4 space-y-4 rounded-lg border border-line bg-paper p-4">
  <h3 id="driver-test-onboarding" className="font-semibold text-ink">Onboarding preview · test only</h3>
  <p className="text-sm text-ink-muted">Only the current preview step is remembered in this tab. This walkthrough does not accept legal terms, submit your application or activate a screen.</p>
  {phase==="agreement"&&<>
   <div className="space-y-2 rounded-lg border border-line p-3">
    <h4 className="font-semibold">Sample partner agreement</h4>
    <p className="text-sm text-ink-muted">For this test, pretend you reviewed the application terms. No operating agreement is published here.</p>
    <h4 className="font-semibold">Sample privacy notice</h4>
    <p className="text-sm text-ink-muted">These checkboxes stay in this page. Nothing is recorded or sent from the walkthrough.</p>
   </div>
   <label className="flex items-start gap-2 text-sm"><input type="checkbox" checked={accepted} onChange={e=>setAccepted(e.target.checked)}/> I reviewed the sample agreement.</label>
   <label className="flex items-start gap-2 text-sm"><input type="checkbox" checked={privacy} onChange={e=>setPrivacy(e.target.checked)}/> I reviewed the sample privacy notice.</label>
   <Button type="button" disabled={!accepted||!privacy} onClick={()=>advance("private-details")}>Continue preview</Button>
  </>}
  {phase==="private-details"&&<form className="space-y-3" onSubmit={reviewDetails} autoComplete="off">
   <h4 className="font-semibold">Documents and bank details</h4>
   <p className="text-sm text-ink-muted">Try your own details in this tab. Files are not uploaded. Everything you enter is cleared when you continue, close this preview or refresh.</p>
   {detailsError&&<p className="text-sm text-danger-fg" role="alert">{detailsError}</p>}
   <div className="grid gap-3 sm:grid-cols-2">
    <label className="grid gap-1 text-sm font-semibold">Driving licence file
     <input type="file" accept="application/pdf,image/jpeg,image/png" className="w-full text-sm" onChange={e=>chooseDocument(e,setLicence)}/>
     {licence&&<span className="text-xs font-normal" role="status">Licence selected for this test</span>}
    </label>
    <label className="grid gap-1 text-sm font-semibold">PAN card file
     <input type="file" accept="application/pdf,image/jpeg,image/png" className="w-full text-sm" onChange={e=>chooseDocument(e,setPan)}/>
     {pan&&<span className="text-xs font-normal" role="status">PAN selected for this test</span>}
    </label>
   </div>
   <label className="grid gap-1 text-sm font-semibold">Masked Aadhaar file (optional)
    <input type="file" accept="application/pdf,image/jpeg,image/png" className="w-full text-sm" onChange={e=>chooseDocument(e,setAadhaar)}/>
    <span className="text-xs font-normal text-ink-muted">Select only a masked copy. This preview does not upload or save the file.</span>
    {aadhaar&&<span className="text-xs font-normal" role="status">Masked Aadhaar selected for this test</span>}
   </label>
   <fieldset className="grid gap-3 rounded-lg border border-line p-3 sm:grid-cols-2">
    <legend className="px-1 text-sm font-semibold">Bank details</legend>
    <label className="grid gap-1 text-sm font-semibold">Account holder
     <input name="holder" required minLength={2} maxLength={120} className="rounded-md border border-line bg-surface p-2" autoComplete="off"/>
    </label>
    <label className="grid gap-1 text-sm font-semibold">IFSC
     <input name="ifsc" required pattern="[A-Za-z]{4}0[A-Za-z0-9]{6}" maxLength={11} className="rounded-md border border-line bg-surface p-2 uppercase" autoComplete="off"/>
    </label>
    <label className="grid gap-1 text-sm font-semibold">Account number
     <input name="account" type="password" inputMode="numeric" required pattern="[0-9]{9,18}" maxLength={18} className="rounded-md border border-line bg-surface p-2" autoComplete="new-password"/>
    </label>
    <label className="grid gap-1 text-sm font-semibold">Confirm account number
     <input name="confirmAccount" type="password" inputMode="numeric" required pattern="[0-9]{9,18}" maxLength={18} className="rounded-md border border-line bg-surface p-2" autoComplete="new-password"/>
    </label>
   </fieldset>
   <Button type="submit" disabled={!licence||!pan}>Continue to final check</Button>
  </form>}
  {phase==="review"&&<>
   <h4 className="font-semibold">Final check</h4>
   <dl className="grid gap-3 rounded-lg border border-line p-3 text-sm sm:grid-cols-2">
    <div><dt className="font-semibold">Launch city</dt><dd>{city}</dd></div>
    <div><dt className="font-semibold">Vehicle</dt><dd>{vehicle}</dd></div>
    <div><dt className="font-semibold">Placement</dt><dd>{placement}</dd></div>
   </dl>
   <label className="flex items-start gap-2 text-sm"><input type="checkbox" checked={ready} onChange={e=>setReady(e.target.checked)}/> I checked my details for this test.</label>
   <Button type="button" disabled={!ready} onClick={()=>advance("done")}>Simulate submission</Button>
  </>}
  {phase==="done"&&<p role="status" className="text-sm font-semibold text-ink">Preview complete. No application was submitted.</p>}
  <div className="flex flex-wrap gap-2">
   <Button type="button" variant="ghost" onClick={()=>{setReady(false);setLicence(false);setPan(false);setAadhaar(false);setDetailsError("");setPhase("closed");}}>Close preview</Button>
   <Button type="button" variant="ghost" onClick={restart}>Reset preview progress</Button>
  </div>
 </section>;
}
