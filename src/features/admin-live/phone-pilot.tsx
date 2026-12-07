"use client";

import {useEffect,useRef,useState,type FormEvent} from "react";
import Link from "next/link";
import {CircleStop,KeyRound,MapPin,Play,Smartphone,Trash2,Unlink,Wifi} from "lucide-react";
import {StatusBadge} from "@/components/ui";
import {ApiError} from "@/services/api-client";
import {ADMIN_LOGIN,ADMIN_ROOT} from "@/lib/admin-paths.mjs";
import {activeOrder,localDate,PilotOrders,type PilotMode,type PilotOrder,usePhonePilotResource} from "@/features/phone-pilot/common";
import {Alert,Card,Confirm,api,explain,label,line,newIdempotencyKey,primary,secondary,useAdmin} from "./common";

const base="/admin/phone-pilot";
type Device={id:string;name:string;driverEmail:string;businessSlug:string;latitude:number;longitude:number;radiusM:number;priceBma:number;paired:boolean;status:string;lastCheckInAt?:string|null;testPlayedAt?:string|null};
type Pilot={enabled:boolean;mode:PilotMode;device:Device|null;orders:PilotOrder[]};
type Pairing={code:string;expiresAt:string};
type Decision={order:PilotOrder;value:"approve"|"cancel"};
type Disconnect="unpair"|"remove";

export function AdminPhonePilot(){
 const {session}=useAdmin();
 const pilot=usePhonePilotResource<Pilot>(base);
 const [editing,setEditing]=useState(false);
 const [pairing,setPairing]=useState<Pairing|null>(null);
 const [decision,setDecision]=useState<Decision|null>(null);
 const [busy,setBusy]=useState("");
 const inFlight=useRef(false);
 const [error,setError]=useState("");
 const [requiresMfa,setRequiresMfa]=useState(false);
 const [confirmStop,setConfirmStop]=useState(false);
 const [confirmRepair,setConfirmRepair]=useState(false);
 const [disconnect,setDisconnect]=useState<Disconnect|null>(null);
 const [notice,setNotice]=useState("");
 const data=pilot.data,device=data?.device;
 useEffect(()=>{
  if(!pairing)return;
  const timeout=window.setTimeout(()=>setPairing(null),Math.max(0,Math.min(300_000,Date.parse(pairing.expiresAt)-Date.now())));
  return ()=>window.clearTimeout(timeout);
 },[pairing]);
 if(!data)return pilot.error?<Alert type="error">Phone pilot: {pilot.error} <button className="underline" type="button" onClick={()=>void pilot.refresh()}>Retry</button></Alert>:null;

 async function change<T>(resource:string,body:object,success:string){
  if(inFlight.current||pilot.error)return;
  inFlight.current=true;setBusy(resource);setError("");setNotice("");setRequiresMfa(false);
  try{
   const result=await api<T>(base+resource,{method:"POST",csrfToken:session.csrfToken,idempotencyKey:newIdempotencyKey(),body});
   setNotice(success);await pilot.refresh();
   return result;
  }catch(err){setError(explain(err));setRequiresMfa(err instanceof ApiError&&err.code==="MFA_REQUIRED");}
  finally{inFlight.current=false;setBusy("");}
 }
 async function save(event:FormEvent<HTMLFormElement>){
  event.preventDefault();
  const form=new FormData(event.currentTarget);
  const latitude=Number(form.get("latitude")),longitude=Number(form.get("longitude"));
  const radiusM=Number(form.get("radiusM")),priceBma=Number(form.get("priceBma"));
  const saved=await change("/configure",{name:String(form.get("name")??"").trim(),driverEmail:String(form.get("driverEmail")??"").trim(),
   businessSlug:String(form.get("businessSlug")??"").trim(),latitude,longitude,radiusM,priceBma},"Pilot phone configuration saved.");
  if(saved!==undefined){setEditing(false);setPairing(null);}
 }
 async function issue(){
  setPairing(null);
  const next=await change<Pairing>("/pairing",{},"Pairing code issued.");
  if(next?.code){setPairing(next);setConfirmRepair(false);}
 }
 async function decide(){
  if(!decision)return;
  const result=await change("/orders/"+encodeURIComponent(decision.order.id),{decision:decision.value},
   decision.value==="approve"?"Phone playback approved and scheduled.":"Pilot order cancelled.");
  if(result!==undefined)setDecision(null);
 }
 async function disconnectPhone(){
  if(!disconnect)return;
  const result=await change("/disconnect",{action:disconnect},
   disconnect==="unpair"?"Screen unlinked from the Driver account.":"Screen setup archived.");
  if(result!==undefined){setPairing(null);setDisconnect(null);setEditing(false);}
 }
 const issueMessage=error&&<Alert type="error">{error}{requiresMfa&&<Link className="ml-2 font-semibold underline" href={ADMIN_LOGIN+"?verify=authenticator&next="+encodeURIComponent(ADMIN_ROOT+"/screens")}>Verify Admin authenticator</Link>}</Alert>;
 const available=!busy&&!pilot.error;
 return <Card title="Private Prayagraj phone pilot" tools={
  <><StatusBadge tone={data.mode==="sandbox"?"info":"warning"}>{data.mode==="sandbox"?"Sandbox":"Live BMA"}</StatusBadge>
   <button type="button" className={secondary} onClick={()=>void pilot.refresh()}>Refresh status</button></>}>
  <div className="grid gap-3 rounded-xl border border-line bg-paper p-4 sm:grid-cols-[1fr_auto] sm:items-center">
   <div className="flex min-w-0 items-start gap-3">
    <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-signal-soft text-signal"><Smartphone size={20} aria-hidden="true"/></span>
    <div><p className="text-sm font-semibold text-ink">{device?.name??"No phone configured"}</p>
     <p className="mt-1 text-xs text-ink-muted">A stationary Android test device, not public screen inventory.</p></div>
   </div>
   {device&&<div className="flex flex-wrap gap-2">
    <StatusBadge tone={device.paired?"success":"warning"}>{device.paired?"Paired":"Not paired"}</StatusBadge>
    {device.status&&<StatusBadge tone={device.status==="online"||device.status==="inside"?"success":"neutral"}><span className="capitalize">{device.status.replaceAll("_"," ")}</span></StatusBadge>}
   </div>}
  </div>
  {data.mode==="sandbox"&&<p className="text-sm text-ink-muted">Sandbox runs never hold or charge real BMA.</p>}
  {pilot.error&&<Alert type="error">{pilot.error} Refresh before taking an action.</Alert>}
  {!disconnect&&issueMessage}
  {notice&&<Alert type="success">{notice}</Alert>}
  {device&&<div className="grid gap-2 text-sm text-ink-muted sm:grid-cols-2">
   <p className="min-w-0 break-words"><strong className="text-ink">Driver:</strong> {device.driverEmail}</p>
   <p className="min-w-0 break-words"><strong className="text-ink">Advertiser business:</strong> {device.businessSlug}</p>
  </div>}
  {(!device||editing)?<form onSubmit={event=>void save(event)} className="grid gap-3 rounded-xl border border-line p-4 sm:grid-cols-2">
   <label className={label}>Phone name<input className={line} defaultValue={device?.name??"Prayagraj Phone 01"} maxLength={80} name="name" required/></label>
   <label className={label}>Driver account email<input className={line} type="email" defaultValue={device?.driverEmail} name="driverEmail" required/></label>
   <label className={label}>Private advertiser business slug<input className={line} defaultValue={device?.businessSlug} name="businessSlug" required/></label>
   <label className={label}>Price for one play (BMA)<input className={line} type="number" step="1" min="1" max="100" defaultValue={device?.priceBma??1} name="priceBma" required/></label>
   <div className="flex items-start gap-2 text-xs text-ink-muted sm:col-span-2"><MapPin size={16} className="shrink-0 text-signal" aria-hidden="true"/>Enter the private test-area centre and radius. Do not enter a street address. Coordinates are only shown to Admin.</div>
   <label className={label}>Centre latitude<input className={line} type="number" step="any" min="-90" max="90" defaultValue={device?.latitude} name="latitude" required/></label>
   <label className={label}>Centre longitude<input className={line} type="number" step="any" min="-180" max="180" defaultValue={device?.longitude} name="longitude" required/></label>
   <label className={label}>Radius (metres)<input className={line} type="number" step="1" min="30" max="300" defaultValue={device?.radiusM??250} name="radiusM" required/></label>
   {device&&<p className="text-xs text-ink-muted sm:col-span-2">Saving changes disconnects the current phone. You’ll need to pair it again.</p>}
   <div className="flex flex-wrap items-end gap-2">
    <button className={primary} type="submit" disabled={!available}>Save pilot configuration</button>
    {device&&<button className={secondary} type="button" disabled={!!busy} onClick={()=>setEditing(false)}>Close editor</button>}
   </div>
  </form>:<button type="button" className={secondary} onClick={()=>setEditing(true)}>Edit pilot configuration</button>}
  {device&&<div className="space-y-3 rounded-xl border border-line p-4">
   <div className="flex items-start gap-2"><Wifi size={16} className="mt-0.5 shrink-0 text-signal" aria-hidden="true"/><p className="text-sm text-ink-muted">Open <Link href="/screen" className="font-semibold text-signal underline" target="_blank" rel="noreferrer">Screen Portal</Link> on the phone, sign in with the assigned Driver account, and enter the code there. Keep the player visible. A test clip does not debit the advertiser.</p></div>
   <p className="text-xs text-ink-muted">Last check-in: {device.lastCheckInAt?localDate(device.lastCheckInAt):"Not recorded"} · Test playback: {device.testPlayedAt?localDate(device.testPlayedAt):"Not confirmed"}</p>
   <div className="flex flex-wrap gap-2">
    <button className={primary} type="button" disabled={!available} onClick={()=>device.paired?setConfirmRepair(true):void issue()}><KeyRound size={15} aria-hidden="true"/> {device.paired?"Replace pairing":"Issue pairing code"}</button>
    <button className={secondary} type="button" disabled={!available||!device.paired||device.status!=="inside"} onClick={()=>void change("/test",{action:"play"},"Test clip queued. Check the phone player.")}><Play size={15} aria-hidden="true"/> Play test clip</button>
    <button className={secondary} type="button" disabled={!available||!device.paired} onClick={()=>setConfirmStop(true)}><CircleStop size={15} aria-hidden="true"/> Stop phone playback</button>
   </div>
   <div className="space-y-2 border-t border-line pt-3">
    <p className="text-xs font-medium text-ink-muted">Device access</p>
    <div className="flex flex-wrap gap-2">
     <button className={secondary} type="button" disabled={!available} onClick={()=>{setError("");setDisconnect("unpair");}}><Unlink size={15} aria-hidden="true"/> Unlink phone</button>
     <button className={secondary+" text-red-700"} type="button" disabled={!available} onClick={()=>{setError("");setDisconnect("remove");}}><Trash2 size={15} aria-hidden="true"/> Remove screen setup</button>
    </div>
   </div>
   {pairing&&<div className="rounded-lg border border-line bg-paper p-3">
    <p className="text-xs font-semibold text-ink-muted">One-time code for the assigned Driver account</p>
    <p className="mt-1 break-all font-mono text-xl font-semibold tracking-wide text-ink" aria-live="polite">{pairing.code}</p>
    <p className="mt-1 text-xs text-ink-muted">Expires {localDate(pairing.expiresAt)}. A new code replaces the previous one.</p>
    <button className="mt-2 text-xs font-semibold text-signal underline" type="button" onClick={()=>setPairing(null)}>Hide code</button>
   </div>}
  </div>}
  <div className="space-y-2">
   <h3 className="text-sm font-semibold text-ink">Approve and manage phone bookings</h3>
   <p className="text-xs text-ink-muted">Approval schedules one play on this phone. Playback and settlement require a completion signal from the player.</p>
   <PilotOrders orders={data.orders} actions={order=>activeOrder(order)?<>
    {order.state==="processing"&&<button type="button" disabled={!available||!device?.paired||device.status!=="inside"} className={primary} onClick={()=>setDecision({order,value:"approve"})}>Approve and schedule</button>}
    <button type="button" disabled={!available} className={secondary} onClick={()=>setDecision({order,value:"cancel"})}>Cancel order</button>
   </>:null}/>
  </div>
  <Confirm open={!!disconnect} onOpenChange={visible=>{if(!visible&&!busy)setDisconnect(null);}}
   title={disconnect==="remove"?"Remove screen setup?":"Unlink this phone?"}
   description={disconnect==="remove"?"This archives the setup and disconnects the phone. You can create a new setup. Past orders and receipts are kept.":"This disconnects the phone from the Driver account and invalidates its pairing code. The screen configuration and booking history are kept so you can pair again."}
   confirmLabel={disconnect==="remove"?"Archive and remove setup":"Unlink phone"} destructive busy={!!busy} confirmDisabled={!available}
   onConfirm={()=>void disconnectPhone()}>
    <p className="text-sm text-ink-muted">Unsettled orders are cancelled and their BMA holds released. Settled receipts are not changed.</p>
    {issueMessage}
   </Confirm>
  <Confirm open={confirmRepair} onOpenChange={value=>{if(!busy)setConfirmRepair(value);}} title="Replace the phone pairing?"
   description="The current phone session will disconnect. The new code works only for the assigned driver."
   confirmLabel="Issue new pairing code" destructive busy={!!busy} confirmDisabled={!available} onConfirm={()=>void issue()}/>
  <Confirm open={confirmStop} onOpenChange={value=>{if(!busy)setConfirmStop(value);}} title="Stop phone playback?"
   description="This stops the test clip and cancels any active phone pilot playback, releasing an unsettled live BMA hold."
   confirmLabel="Stop playback" destructive busy={!!busy} confirmDisabled={!available} onConfirm={()=>{
    void change("/test",{action:"stop"},"Stop command sent to the phone.").then(result=>{if(result!==undefined)setConfirmStop(false);});
   }}/>
  <Confirm open={!!decision} onOpenChange={value=>{if(!value&&!busy)setDecision(null);}}
   title={decision?.value==="cancel"?"Cancel phone booking?":"Approve phone playback?"}
   description={decision?.value==="cancel"?"This stops the remaining authorization and releases an unsettled live BMA hold.":"This schedules one play of the selected creative on the paired phone."}
   confirmLabel={decision?.value==="cancel"?"Cancel booking":"Approve booking"} destructive={decision?.value==="cancel"}
   busy={!!busy} confirmDisabled={!available} onConfirm={()=>void decide()}/>
 </Card>;
}
