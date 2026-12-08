"use client";

import * as React from "react";
import {Button} from "@/components/ui";

const samples=[
 {id:"licence",label:"Driving licence",sample:"Sample licence card"},
 {id:"aadhaar",label:"Aadhaar",sample:"Sample identity check · no number"},
 {id:"pan",label:"PAN",sample:"Sample tax ID · no number"},
 {id:"bank",label:"Bank details",sample:"Sample account · no account number"},
] as const;
type SampleKind=(typeof samples)[number]["id"];

/** A local walkthrough only. Never calls the onboarding, consent, or submission API. */
export function DriverOnboardingPreview({city,vehicle,placement}:{city:string;vehicle:string;placement:string}){
 const [phase,setPhase]=React.useState<"closed"|"agreement"|"documents"|"review"|"done">("closed");
 const [accepted,setAccepted]=React.useState(false),[privacy,setPrivacy]=React.useState(false),[ready,setReady]=React.useState(false);
 const [selected,setSelected]=React.useState<SampleKind[]>([]);
 function open(){
  setAccepted(false);setPrivacy(false);setReady(false);setSelected([]);setPhase("agreement");
 }
 if(phase==="closed")return <Button className="mt-3" type="button" variant="outline" onClick={open}>Preview steps 4 and 5</Button>;
 return <section aria-labelledby="driver-test-onboarding" className="mt-4 space-y-4 rounded-lg border border-line bg-paper p-4">
  <h3 id="driver-test-onboarding" className="font-semibold text-ink">Onboarding preview · test only</h3>
  <p className="text-sm text-ink-muted">This walkthrough does not accept legal terms, submit your actual application or activate a screen.</p>
  {phase==="agreement"&&<>
   <div className="space-y-2 rounded-lg border border-line p-3">
    <h4 className="font-semibold">Sample partner agreement</h4>
    <p className="text-sm text-ink-muted">For this test, pretend you reviewed the application terms. No operating agreement is published here.</p>
    <h4 className="font-semibold">Sample privacy notice</h4>
    <p className="text-sm text-ink-muted">These checkboxes stay in this page. Nothing is recorded or sent from the walkthrough.</p>
   </div>
   <label className="flex items-start gap-2 text-sm"><input type="checkbox" checked={accepted} onChange={e=>setAccepted(e.target.checked)}/> I reviewed the sample agreement.</label>
   <label className="flex items-start gap-2 text-sm"><input type="checkbox" checked={privacy} onChange={e=>setPrivacy(e.target.checked)}/> I reviewed the sample privacy notice.</label>
   <Button type="button" disabled={!accepted||!privacy} onClick={()=>setPhase("documents")}>Continue preview</Button>
  </>}
  {phase==="documents"&&<>
   <h4 className="font-semibold">Documents and payout setup</h4>
   <p className="text-sm text-ink-muted">Use the built-in samples. No uploads, identifiers or bank details are collected in this preview.</p>
   <ul className="divide-y divide-line rounded-lg border border-line px-3">
    {samples.map(item=><li key={item.id} className="flex flex-wrap items-center justify-between gap-2 py-3">
     <div><p className="font-semibold">{item.label}</p><p className="text-xs text-ink-muted">{item.sample}</p></div>
     <Button type="button" variant="outline" onClick={()=>
      setSelected(previous=>previous.includes(item.id)?previous.filter(id=>id!==item.id):[...previous,item.id])}>
      {selected.includes(item.id)?"Remove ":"Use "}{item.label} sample
     </Button>
    </li>)}
   </ul>
   <Button type="button" disabled={selected.length!==samples.length} onClick={()=>setPhase("review")}>Continue to final check</Button>
  </>}
  {phase==="review"&&<>
   <h4 className="font-semibold">Final check</h4>
   <dl className="grid gap-3 rounded-lg border border-line p-3 text-sm sm:grid-cols-2">
    <div><dt className="font-semibold">Launch city</dt><dd>{city}</dd></div>
    <div><dt className="font-semibold">Vehicle</dt><dd>{vehicle}</dd></div>
    <div><dt className="font-semibold">Placement</dt><dd>{placement}</dd></div>
   </dl>
   <label className="flex items-start gap-2 text-sm"><input type="checkbox" checked={ready} onChange={e=>setReady(e.target.checked)}/> I checked my details for this test.</label>
   <Button type="button" disabled={!ready} onClick={()=>setPhase("done")}>Simulate submission</Button>
  </>}
  {phase==="done"&&<p role="status" className="text-sm font-semibold text-ink">Preview complete. No application was submitted.</p>}
  <Button type="button" variant="ghost" onClick={()=>setPhase("closed")}>Close preview</Button>
 </section>;
}
