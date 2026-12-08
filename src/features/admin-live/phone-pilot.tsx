"use client";

import {useEffect,useRef,useState,type FormEvent} from "react";
import Link from "next/link";
import {CircleStop,KeyRound,MapPin,Play,Plus,Smartphone,Trash2,Unlink,Wifi} from "lucide-react";
import {StatusBadge} from "@/components/ui";
import {ApiError} from "@/services/api-client";
import {ADMIN_LOGIN,ADMIN_ROOT} from "@/lib/admin-paths.mjs";
import {activeOrder,localDate,PilotOrders,type PilotMode,type PilotOrder,usePhonePilotResource} from "@/features/phone-pilot/common";
import {Alert,Card,Confirm,api,explain,label,line,newIdempotencyKey,primary,secondary,useAdmin} from "./common";

const base="/admin/phone-pilot";
type Area={id:string;name:string;latitude:number;longitude:number;radiusM:number;maxRadiusM?:number};
type Device={areaId?:string|null;areaName?:string|null;playerLocked?:boolean;id:string;name:string;driverEmail:string;businessSlug:string;latitude:number;longitude:number;radiusM:number;priceBma:number;paired:boolean;status:string;lastCheckInAt?:string|null;testPlayedAt?:string|null};
type Pilot={enabled:boolean;mode:PilotMode;liveCampaigns?:boolean;bookingEnabled?:boolean;areas?:Area[];devices?:Pick<Device,"id"|"name"|"driverEmail"|"paired"|"status">[];device:Device|null;orders:PilotOrder[]};
type Pairing={code:string;expiresAt:string};
type Decision={order:PilotOrder;value:"approve"|"cancel"};
type Disconnect="unpair"|"remove";

export function AdminPhonePilot(){
 const {session}=useAdmin();
 const [selectedId,setSelectedId]=useState("");
 const pilot=usePhonePilotResource<Pilot>(selectedId?base+"?deviceId="+encodeURIComponent(selectedId):base);
 const [editing,setEditing]=useState<"edit"|"add"|null>(null);
 const [areaChoice,setAreaChoice]=useState<string|null>(null);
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
 const devices=data?.devices??(device?[device]:[]);
 const adding=editing==="add";
 const sharedLocked=adding||devices.length>1;
 const areaId=areaChoice??device?.areaId??"";
 const area=data?.areas?.find(item=>item.id===areaId);
 const target=device?{deviceId:device.id}:{};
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
  const latitude=area?.latitude??Number(form.get("latitude")),longitude=area?.longitude??Number(form.get("longitude"));
  const radiusM=Number(form.get("radiusM")),priceBma=Number(form.get("priceBma"));
  const saved=await change("/configure",{name:String(form.get("name")??"").trim(),driverEmail:String(form.get("driverEmail")??"").trim(),
   businessSlug:String(form.get("businessSlug")??"").trim(),latitude,longitude,radiusM,priceBma,
   ...(areaId?{areaId}:{}),...(adding?{addScreen:true}:target)},"Pilot phone configuration saved.");
  if(saved!==undefined){setEditing(null);setPairing(null);setAreaChoice(null);}
 }
 async function issue(){
  setPairing(null);
  const next=await change<Pairing>("/pairing",target,"Pairing code issued.");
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
  const result=await change("/disconnect",{action:disconnect,...target},
   disconnect==="unpair"?"Screen unlinked from the Driver account.":"Screen setup archived.");
  if(result!==undefined){setPairing(null);setDisconnect(null);setEditing(null);if(disconnect==="remove")setSelectedId("");}
 }
 const issueMessage=error&&<Alert type="error">{error}{requiresMfa&&<Link className="ml-2 font-semibold underline" href={ADMIN_LOGIN+"?verify=authenticator&next="+encodeURIComponent(ADMIN_ROOT+"/screens")}>Verify Admin authenticator</Link>}</Alert>;
 const available=!busy&&!pilot.error;
 const screenAvailable=available&&(!selectedId||selectedId===device?.id);
 return <Card title={data.liveCampaigns?"Prayagraj campaign screens":"Private Prayagraj phone pilot"} tools={
  <><StatusBadge tone={data.mode==="sandbox"?"info":"warning"}>{data.mode==="sandbox"?"Sandbox":data.liveCampaigns?"Campaign playback live":data.bookingEnabled===false?"Real screens":"Live BMA"}</StatusBadge>
   <button type="button" className={secondary} onClick={()=>void pilot.refresh()}>Refresh status</button></>}>
  {!!devices.length&&<div className="flex flex-wrap items-end gap-3">
   <label className={label+" min-w-0 grow"}>Manage screen<select className={line} disabled={!!busy} value={devices.some(item=>item.id===selectedId)?selectedId:device?.id??""} onChange={event=>{
    setSelectedId(event.currentTarget.value);setEditing(null);setAreaChoice(null);setPairing(null);setError("");setNotice("");
   }}>{devices.map(item=><option key={item.id} value={item.id}>{item.name} · {item.paired?item.status.replaceAll("_"," "):"Not paired"}</option>)}</select></label>
   <button type="button" className={secondary} disabled={!screenAvailable} onClick={()=>{setEditing("add");setPairing(null);}}><Plus size={16} aria-hidden="true"/> Add phone screen</button>
  </div>}
  <div className="grid gap-3 rounded-xl border border-line bg-paper p-4 sm:grid-cols-[1fr_auto] sm:items-center">
   <div className="flex min-w-0 items-start gap-3">
    <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-signal-soft text-signal"><Smartphone size={20} aria-hidden="true"/></span>
    <div><p className="text-sm font-semibold text-ink">{device?.name??"No phone configured"}</p>
     <p className="mt-1 text-xs text-ink-muted">Stationary Android phones share the private Prayagraj pilot area. Not public screen inventory.</p></div>
   </div>
   {device&&<div className="flex flex-wrap gap-2">
    <StatusBadge tone={device.paired?"success":"warning"}>{device.paired?"Paired":"Not paired"}</StatusBadge>
    {device.status&&<StatusBadge tone={device.status==="online"||device.status==="inside"?"success":"neutral"}><span className="capitalize">{device.status.replaceAll("_"," ")}</span></StatusBadge>}
   </div>}
  </div>
  {data.liveCampaigns?<Alert>Manage paid campaigns in <Link className="underline" href={ADMIN_ROOT+"/approvals"}>Approvals</Link>. This page controls pairing and player locks.</Alert>:data.bookingEnabled===false&&<Alert>BMA checkout is off until real screen playback is verified. Pairing and test playback are still available.</Alert>}
  {data.mode==="sandbox"&&<p className="text-sm text-ink-muted">Sandbox runs never hold or charge real BMA.</p>}
  {pilot.error&&<Alert type="error">{pilot.error} Refresh before taking an action.</Alert>}
  {!disconnect&&issueMessage}
  {notice&&<Alert type="success">{notice}</Alert>}
  {device&&<div className="grid gap-2 text-sm text-ink-muted sm:grid-cols-2">
   <p className="min-w-0 break-words"><strong className="text-ink">Area:</strong> {device.areaName??"Private Prayagraj pin"}</p>
   <p className="min-w-0 break-words"><strong className="text-ink">Driver:</strong> {device.driverEmail}</p>
   <p className="min-w-0 break-words"><strong className="text-ink">Advertiser business:</strong> {device.businessSlug}</p>
  </div>}
  {(!device||editing)?<form key={(device?.id??"new")+":"+editing} onSubmit={event=>void save(event)} className="grid gap-3 rounded-xl border border-line p-4 sm:grid-cols-2">
   <label className={label}>Phone name<input className={line} defaultValue={adding?"":device?.name??"Prayagraj Phone 01"} maxLength={80} name="name" required/></label>
   <label className={label}>Driver account email<input className={line} type="email" defaultValue={adding?"":device?.driverEmail} name="driverEmail" required/></label>
   <label className={label}>Private advertiser business slug<input className={line} defaultValue={device?.businessSlug} name="businessSlug" readOnly={sharedLocked} required/></label>
   <label className={label}>Price for one play (BMA)<input className={line} type="number" step="1" min="1" max="100" defaultValue={device?.priceBma??1} name="priceBma" readOnly={sharedLocked} required/></label>
   {!!data.areas?.length&&<label className={label+" sm:col-span-2"}>Prayagraj area<select className={line} disabled={sharedLocked} value={areaId} onChange={event=>setAreaChoice(event.currentTarget.value)}>
    <option value="">Set a private pin manually</option>
    {data.areas.map(item=><option key={item.id} value={item.id}>{item.name}</option>)}
   </select></label>}
   <div className="flex items-start gap-2 text-xs text-ink-muted sm:col-span-2"><MapPin size={16} className="shrink-0 text-signal" aria-hidden="true"/>{area?"This published area supplies the centre. The radius applies only to this private pilot. Coordinates are only shown to Admin.":"Enter the private test-area centre and radius. Do not enter a street address. Coordinates are only shown to Admin."}</div>
   <label className={label}>Centre latitude<input className={line} type="number" step="any" min="-90" max="90" defaultValue={area?.latitude??device?.latitude} key={"latitude-"+areaId} name="latitude" readOnly={sharedLocked||!!area} required/></label>
   <label className={label}>Centre longitude<input className={line} type="number" step="any" min="-180" max="180" defaultValue={area?.longitude??device?.longitude} key={"longitude-"+areaId} name="longitude" readOnly={sharedLocked||!!area} required/></label>
   <label className={label}>Radius (metres)<input className={line} type="number" step="1" min="30" max={area?(area.maxRadiusM??5000):300} defaultValue={(device?.areaId??"")===areaId?device?.radiusM??area?.radiusM??250:area?.radiusM??250} key={"radiusM-"+areaId} name="radiusM" readOnly={sharedLocked} required/></label>
   {device&&<p className="text-xs text-ink-muted sm:col-span-2">{adding?"This screen shares the pilot’s advertiser, geofence and price. Assign a different Driver account.":"Saving changes disconnects the selected phone. You’ll need to pair it again."}</p>}
   {sharedLocked&&!adding&&<p className="text-xs text-ink-muted sm:col-span-2">The advertiser, geofence and price are shared and cannot be edited while multiple screens are configured.</p>}
   <div className="flex flex-wrap items-end gap-2">
    <button className={primary} type="submit" disabled={!screenAvailable}>Save pilot configuration</button>
    {device&&<button className={secondary} type="button" disabled={!!busy} onClick={()=>{setEditing(null);setAreaChoice(null);}}>Close editor</button>}
   </div>
  </form>:<button type="button" className={secondary} disabled={!screenAvailable} onClick={()=>setEditing("edit")}>Edit pilot configuration</button>}
  {device&&<div className="space-y-3 rounded-xl border border-line p-4">
   <div className="flex items-start gap-2"><Wifi size={16} className="mt-0.5 shrink-0 text-signal" aria-hidden="true"/><p className="text-sm text-ink-muted">Open <Link href="/screen" className="font-semibold text-signal underline" target="_blank" rel="noreferrer">Screen Portal</Link> on the phone, sign in with the assigned Driver account, and enter the code there. Keep the player visible. {data.liveCampaigns?"Approved campaigns play automatically while locked and inside their eligible area.":"A test clip does not debit the advertiser."}</p></div>
   <p className="text-xs text-ink-muted">Last check-in: {device.lastCheckInAt?localDate(device.lastCheckInAt):"Not recorded"} {!data.liveCampaigns&&<> · Test playback: {device.testPlayedAt?localDate(device.testPlayedAt):"Not confirmed"}</>}</p>
   <div className="flex flex-wrap gap-2">
    <button className={primary} type="button" disabled={!screenAvailable} onClick={()=>device.paired?setConfirmRepair(true):void issue()}><KeyRound size={15} aria-hidden="true"/> {device.paired?"Replace pairing":"Issue pairing code"}</button>
    {!data.liveCampaigns&&<button className={secondary} type="button" disabled={!screenAvailable||!device.paired||device.status!=="inside"} onClick={()=>void change("/test",{action:"play",...target},"Test clip queued. Check the phone player.")}><Play size={15} aria-hidden="true"/> Play test clip</button>}
    {!data.liveCampaigns&&<button className={secondary} type="button" disabled={!screenAvailable||!device.paired} onClick={()=>setConfirmStop(true)}><CircleStop size={15} aria-hidden="true"/> Stop phone playback</button>}
   </div>
   <div className="space-y-2 border-t border-line pt-3">
    <p className="text-xs font-medium text-ink-muted">Device access · {device.playerLocked?"Player locked":"Player unlocked"}</p>
    <div className="flex flex-wrap gap-2">
     <button className={secondary} type="button" disabled={!screenAvailable} onClick={()=>void pilot.refresh()}>Refresh device status</button>
     {device.playerLocked&&<button className={secondary} type="button" disabled={!screenAvailable} onClick={()=>void change("/unlock",target,"Player unlocked. The phone stays paired.")}>Unlock player</button>}
     <button className={secondary} type="button" disabled={!screenAvailable} onClick={()=>{setError("");setDisconnect("unpair");}}><Unlink size={15} aria-hidden="true"/> Unlink phone</button>
     <button className={secondary+" text-red-700"} type="button" disabled={!screenAvailable} onClick={()=>{setError("");setDisconnect("remove");}}><Trash2 size={15} aria-hidden="true"/> Remove screen setup</button>
    </div>
   </div>
   {pairing&&<div className="rounded-lg border border-line bg-paper p-3">
    <p className="text-xs font-semibold text-ink-muted">One-time code for the assigned Driver account</p>
    <p className="mt-1 break-all font-mono text-xl font-semibold tracking-wide text-ink" aria-live="polite">{pairing.code}</p>
    <p className="mt-1 text-xs text-ink-muted">Expires {localDate(pairing.expiresAt)}. A new code replaces the previous one.</p>
    <button className="mt-2 text-xs font-semibold text-signal underline" type="button" onClick={()=>setPairing(null)}>Hide code</button>
   </div>}
  </div>}
  {(!data.liveCampaigns||data.orders.length>0)&&<div className="space-y-2">
   <h3 className="text-sm font-semibold text-ink">{data.liveCampaigns?"Earlier private phone bookings":"Review the Prayagraj booking queue"}</h3>
   <p className="text-xs text-ink-muted">Approval queues one play. The first eligible phone to check in inside the area takes the order automatically. Playback and settlement still require a completion signal.</p>
   <PilotOrders orders={data.orders} actions={order=>activeOrder(order)?<>
    {order.state==="processing"&&<button type="button" disabled={!available||data.bookingEnabled===false} className={primary} onClick={()=>setDecision({order,value:"approve"})}>Approve and schedule</button>}
    <button type="button" disabled={!available} className={secondary} onClick={()=>setDecision({order,value:"cancel"})}>Cancel order</button>
   </>:null}/>
  </div>}
  <Confirm open={!!disconnect} onOpenChange={visible=>{if(!visible&&!busy)setDisconnect(null);}}
   title={disconnect==="remove"?"Remove screen setup?":"Unlink this phone?"}
   description={disconnect==="remove"?"This archives the selected screen and disconnects the phone. Other screens and past receipts are kept.":"This disconnects the phone from the Driver account and invalidates its pairing code. The screen configuration and booking history are kept so you can pair again."}
   confirmLabel={disconnect==="remove"?"Archive and remove setup":"Unlink phone"} destructive busy={!!busy} confirmDisabled={!available}
   onConfirm={()=>void disconnectPhone()}>
    <p className="text-sm text-ink-muted">Unfinished plays assigned to this phone are cancelled and their BMA holds released. Unlinking the last paired phone also cancels the remaining area queue. Settled receipts are not changed.</p>
    {issueMessage}
   </Confirm>
  <Confirm open={confirmRepair} onOpenChange={value=>{if(!busy)setConfirmRepair(value);}} title="Replace the phone pairing?"
   description="The current phone session will disconnect. The new code works only for the assigned driver."
   confirmLabel="Issue new pairing code" destructive busy={!!busy} confirmDisabled={!available} onConfirm={()=>void issue()}/>
  <Confirm open={confirmStop} onOpenChange={value=>{if(!busy)setConfirmStop(value);}} title="Stop phone playback?"
   description="This stops the selected phone’s test clip or active booking and may release its unsettled live BMA hold."
   confirmLabel="Stop playback" destructive busy={!!busy} confirmDisabled={!available} onConfirm={()=>{
    void change("/test",{action:"stop",...target},"Stop command sent to the phone.").then(result=>{if(result!==undefined)setConfirmStop(false);});
   }}/>
  <Confirm open={!!decision} onOpenChange={value=>{if(!value&&!busy)setDecision(null);}}
   title={decision?.value==="cancel"?"Cancel phone booking?":"Approve phone playback?"}
   description={decision?.value==="cancel"?"This stops the remaining authorization and releases an unsettled live BMA hold.":"This queues one play of the selected creative on the next eligible phone in Prayagraj. No screen is chosen manually."}
   confirmLabel={decision?.value==="cancel"?"Cancel booking":"Approve booking"} destructive={decision?.value==="cancel"}
   busy={!!busy} confirmDisabled={!available||(decision?.value==="approve"&&data.bookingEnabled===false)} onConfirm={()=>void decide()}/>
 </Card>;
}
