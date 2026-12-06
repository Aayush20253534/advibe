"use client";

import { useRef, useState } from "react";
import type { ReactNode } from "react";
import { Alert } from "@/components/ui";
import { ApiError, api, liveSession } from "@/services/api-client";

type Consent={purposeVersion:string;expiresAt:string};
type TripVehicle={vehicleId:string;vehicle:string;screenId:string|null;openTripId:string|null;consent:Consent|null};
export type DriverGpsSnapshot={purposeVersion:string|null;vehicles:TripVehicle[];truncated?:boolean};
type Action="grant"|"start"|"stop"|"revoke";

const resultText:Record<Action,string>={
  grant:"Consent saved. A trip has not started.",
  start:"Trip started. Only the approved paired screen can send location during this trip.",
  stop:"Trip stopped. The screen can no longer send location for this trip.",
  revoke:"Consent withdrawn and open trips stopped. Fine-grained location for the withdrawn consent was deleted.",
};
const actionLabel:Record<Action,string>={
  grant:"Save consent", start:"Start trip", stop:"Stop trip", revoke:"Withdraw consent and delete location",
};

const buttonStyle="min-h-11 rounded-lg border border-line px-3 py-2 text-sm font-semibold text-ink hover:bg-panel disabled:opacity-50";
function Button({action,busy,disabled,onClick}:{action:Action;busy:boolean;disabled?:boolean;onClick:()=>void}){
  return <button type="button" className={buttonStyle} disabled={disabled||busy} onClick={onClick}>{actionLabel[action]}</button>;
}

export function DriverGpsControls({gps,asOf,allowStart,onChanged}:{gps:DriverGpsSnapshot|null;asOf:string;allowStart:boolean;onChanged:(message:string)=>void}){
  const [acknowledged,setAcknowledged]=useState<string|null>(null);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");
  const inFlight=useRef(false);
  const purpose=gps?.purposeVersion??null;
  const enabled=allowStart&&purpose!==null;
  const vehicles=(gps?.vehicles??[]).filter(v=>v.consent||v.openTripId||(enabled&&v.screenId));

  async function perform(action:Action,v:TripVehicle){
    if(inFlight.current)return;
    const path=action==="grant"?"/drivers/vehicles/"+v.vehicleId+"/gps-consent":
      action==="revoke"?"/drivers/vehicles/"+v.vehicleId+"/gps-consent/revoke":
      action==="start"&&v.screenId?"/drivers/screens/"+v.screenId+"/trips/start":
      action==="stop"&&v.openTripId?"/drivers/trips/"+v.openTripId+"/stop":null;
    if(!path||((action==="grant"||action==="start")&&!enabled)||
      (action==="grant"&&acknowledged!==v.vehicleId))return;
    inFlight.current=true;
    setBusy(true);setError("");
    try{
      const session=await liveSession();
      if(session.role!=="driver")throw new ApiError(403,"DRIVER_REQUIRED","This action requires a driver session.");
      await api(path,{method:"POST",csrfToken:session.csrfToken,
        body:action==="grant"?{acknowledged:true,purposeVersion:purpose}:{}});
      setAcknowledged(null);
      onChanged(resultText[action]);
    }catch(e){
      setError(e instanceof Error?e.message:"Trip action could not be confirmed. Refresh before trying again.");
    }finally{inFlight.current=false;setBusy(false);}
  }

  return <section className="space-y-3 rounded-xl border border-line p-4" aria-label="Trip privacy controls" aria-busy={busy}>
    <h2 className="font-semibold text-ink">Trip privacy controls</h2>
    <p className="text-sm text-ink-muted">This page never reads your phone’s location. An approved paired screen can send location only during an eligible trip with your explicit consent.</p>
    {!enabled&&<p className="text-sm text-ink-muted">Starting new tracking here is not available. You can still stop an open trip or withdraw existing consent below.</p>}
    {error&&<Alert tone="danger">{error}</Alert>}
    {gps?.truncated&&<Alert tone="warning">Some older records are not shown. Withdraw or stop what is listed to see more, or contact support.</Alert>}
    {!vehicles.length&&<p className="text-sm text-ink-muted">No trip controls are available for your linked vehicles.</p>}
    {vehicles.map(v=>{
      const valid=Boolean(v.consent&&purpose&&v.consent.purposeVersion===purpose&&Date.parse(v.consent.expiresAt)>Date.parse(asOf));
      const consentKey="driver-consent-"+v.vehicleId;
      let consentForm:ReactNode=null;
      if(enabled&&v.screenId&&!valid&&!v.openTripId){
        consentForm=<fieldset className="space-y-2 rounded-lg border border-line p-3">
          <legend className="px-1 text-sm font-semibold">Review GPS consent</legend>
          <p className="text-sm text-ink-muted">Purpose: support trip verification and proof of ad playback. The paired screen can report precise location during your eligible trip. Consent expires after 24 hours, does not start a trip, and can be withdrawn to stop collection and delete fine-grained samples for the withdrawn consent. Policy version: {purpose}.</p>
          <label htmlFor={consentKey} className="flex min-h-11 items-center gap-2 text-sm">
            <input id={consentKey} type="checkbox" checked={acknowledged===v.vehicleId} disabled={busy}
              onChange={e=>setAcknowledged(e.target.checked?v.vehicleId:null)}/>
            I agree to this use of location for this vehicle.
          </label>
          <Button action="grant" busy={busy} disabled={acknowledged!==v.vehicleId} onClick={()=>void perform("grant",v)}/>
        </fieldset>;
      }
      return <article key={v.vehicleId} className="space-y-2 border-t border-line pt-3">
        <h3 className="font-medium text-ink">{v.vehicle}</h3>
        <p className="text-sm text-ink-muted">{v.consent?valid?"Current consent on record.":"A prior consent is on record.":"No consent on record."} {v.openTripId?"An open trip can be closed here.":""}</p>
        {consentForm}
        <div className="flex flex-wrap gap-2">
          {v.openTripId&&<Button action="stop" busy={busy} onClick={()=>void perform("stop",v)}/>}
          {enabled&&v.screenId&&valid&&!v.openTripId&&<Button action="start" busy={busy} onClick={()=>void perform("start",v)}/>}
        </div>
        {v.consent&&<details className="rounded-lg border border-line p-3 text-sm">
          <summary className="cursor-pointer font-medium">Withdraw existing consent</summary>
          <p className="my-2 text-ink-muted">This stops open trips and deletes fine-grained location collected under the withdrawn consent. Existing proof-of-play aggregates are not erased.</p>
          <Button action="revoke" busy={busy} onClick={()=>void perform("revoke",v)}/>
        </details>}
      </article>;
    })}
  </section>;
}
