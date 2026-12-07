"use client";

import {useId,useRef,useState} from "react";
import Link from "next/link";
import {ArrowRight,Clapperboard,Coins,LockKeyhole,Smartphone} from "lucide-react";
import {Button,Dialog,StatusBadge} from "@/components/ui";
import {ApiError,api,newIdempotencyKey} from "@/services/api-client";
import {activeOrder,amountText,PilotOrders,usePhonePilotResource,type PilotMode,type PilotOrder} from "@/features/phone-pilot/common";
import {Notice,Panel,field,label,message,primary,secondary,useAuth} from "./common";

const base="/phone-pilot/advertiser";
type Pilot={enabled:boolean;mode:PilotMode;liveCampaigns?:boolean;bookingEnabled?:boolean;businessId:string;availableBma:number|string;priceBma:number|string;availableScreens?:number;queuedOrders?:number;creatives:{id:string;title:string}[];orders:PilotOrder[]};
type Confirmation={id:string;title:string;amount:string;key:string;mode:PilotMode};
const canAfford=(balance:number|string,price:number|string)=>/^(0|[1-9]\d*)$/.test(String(balance))&&/^[1-9]\d*$/.test(String(price))&&BigInt(String(balance))>=BigInt(String(price));

export function AdvertiserPhonePilot({view}:{view:"checkout"|"billing"|"report"}){
 const {business}=useAuth();
 if(!business)return null;
 return <Workspace key={business.id+":"+view} businessId={business.id} view={view}/>;
}
function Workspace({businessId,view}:{businessId:string;view:"checkout"|"billing"|"report"}){
 const {session}=useAuth();
 const pilot=usePhonePilotResource<Pilot>(base);
 const [creativeId,setCreativeId]=useState("");
 const creativeInputId=useId();
 const [confirmation,setConfirmation]=useState<Confirmation|null>(null);
 const [busy,setBusy]=useState(false);
 const [error,setError]=useState("");
 const [notice,setNotice]=useState("");
 const inFlight=useRef(false);
 const keys=useRef(new Map<string,string>());
 const data=pilot.data;
 if(!data||data.businessId!==businessId||(view==="checkout"&&data.liveCampaigns))return null;
 const pending=data.orders.some(activeOrder);
 const creative=data.creatives.find(item=>item.id===creativeId);
 const sufficient=data.mode==="sandbox"||canAfford(data.availableBma,data.priceBma);
 const canReview=data.bookingEnabled!==false&&!!creative&&sufficient&&!pending&&!pilot.error&&!busy;
 const canSubmit=!!confirmation&&!!creative&&canReview&&confirmation.id===creative.id&&confirmation.amount===String(data.priceBma)&&confirmation.mode===data.mode;
 function review(){
  if(!creative||!canReview||!data)return;
  const amount=String(data.priceBma);
  const intent=[data.mode,creative.id,amount].join(":");
  let key=keys.current.get(intent);
  if(!key){key=newIdempotencyKey();keys.current.set(intent,key);}
  setError("");setNotice("");setConfirmation({id:creative.id,title:creative.title,amount,key,mode:data.mode});
 }
 async function submit(){
  if(!confirmation||!canSubmit||inFlight.current)return;
  inFlight.current=true;setBusy(true);setError("");setNotice("");
  try{
   await api<PilotOrder>(base+"/orders",{method:"POST",csrfToken:session.csrfToken,idempotencyKey:confirmation.key,
    body:{creativeId:confirmation.id,expectedBma:confirmation.amount,expectedMode:confirmation.mode}});
   keys.current.delete([confirmation.mode,confirmation.id,confirmation.amount].join(":"));
   setConfirmation(null);setNotice(confirmation.mode==="sandbox"?"Test booking sent for review. No real BMA was held.":"BMA hold placed. The phone booking is processing.");
   window.dispatchEvent(new Event("bma:wallet-updated"));
   await pilot.refresh();
  }catch(err){
   setError(message(err));
   if(err instanceof ApiError&&err.status>=400&&err.status<500){
    keys.current.delete([confirmation.mode,confirmation.id,confirmation.amount].join(":"));
    setConfirmation(null);
    await pilot.refresh();
   }
  }finally{inFlight.current=false;setBusy(false);}
 }
 const amounts=data.mode==="sandbox"?"Test value":"BMA for one play";
 return <Panel title={view==="report"?"Private phone pilot delivery":view==="billing"?"Private phone pilot receipts":"Book a private phone test"} description="One play on the next available eligible screen in the private Prayagraj pilot area. Not public inventory."
  action={<div className="flex flex-wrap items-center gap-2"><StatusBadge tone={data.mode==="sandbox"?"info":"warning"}>{data.mode==="sandbox"?"Sandbox":data.bookingEnabled===false?"Checkout off":"Live BMA"}</StatusBadge>
  <button type="button" className={secondary} disabled={busy} onClick={()=>void pilot.refresh()}>Refresh pilot</button></div>}>
  {pilot.error&&<Notice kind="error">{pilot.error} Refresh before placing another booking.</Notice>}
  {error&&!confirmation&&<Notice kind="error">{error}</Notice>}
  {notice&&<Notice kind="success">{notice}</Notice>}
  {view==="checkout"&&<>
   {data.bookingEnabled===false&&<Notice kind="warning">BMA checkout is off until real screen playback is verified.</Notice>}
   <div className="grid gap-2 sm:grid-cols-2">
    <div className="flex items-center gap-3 rounded-xl border border-line bg-paper p-3"><Smartphone size={20} className="shrink-0 text-signal" aria-hidden="true"/><div><p className="text-sm font-semibold text-ink">10-second slot</p><p className="text-xs text-ink-muted">One completed play. The screen is assigned automatically.</p></div></div>
    <div className="flex items-center gap-3 rounded-xl border border-line bg-paper p-3"><Coins size={20} className="shrink-0 text-signal" aria-hidden="true"/><div><p className="text-sm font-semibold text-ink">{amountText(data.priceBma)} BMA</p><p className="text-xs text-ink-muted">{amounts}{data.mode==="live"?" · "+amountText(data.availableBma)+" available":""}</p></div></div>
   </div>
   <div className="flex flex-wrap gap-x-4 gap-y-1 rounded-xl border border-line bg-paper px-3 py-2 text-xs text-ink-muted" aria-label="Private area capacity">
    <span>{data.availableScreens==null?"Screen availability not reported":data.availableScreens+" ready "+(data.availableScreens===1?"screen":"screens")}</span>
    {data.queuedOrders!=null&&<span>{data.queuedOrders} active {data.queuedOrders===1?"booking":"bookings"}</span>}
    {data.availableScreens===0&&<p className="w-full">No screen is ready right now. Approved bookings wait in the area queue until a screen becomes eligible or the booking expires.</p>}
   </div>
   {data.mode==="sandbox"?<Notice>Sandbox only. No real credits are held or spent. Choose the built-in test clip to try the flow without an upload.</Notice>:<p className="flex items-center gap-2 text-xs text-ink-muted"><LockKeyhole size={14} aria-hidden="true"/>Real BMA is held during review and only spent for completed playback.</p>}
   <div className="flex flex-wrap items-end gap-3">
    <div className="min-w-0 flex-1 basis-60">
     <label htmlFor={creativeInputId} className={label}>Approved creative</label>
     <select id={creativeInputId} className={field+" w-full"} disabled={busy||pending||!data.creatives.length} value={creativeId} onChange={event=>setCreativeId(event.target.value)}>
      <option value="">Choose an eligible video</option>
      {data.creatives.map(item=><option key={item.id} value={item.id}>{item.title}</option>)}
     </select>
    </div>
    <button type="button" className={primary} disabled={!canReview} onClick={review}><Clapperboard size={16} aria-hidden="true"/>Review phone booking</button>
   </div>
   {!data.creatives.length&&<p className="text-sm text-ink-muted">Use an approved, processed Bike Bag MP4 shorter than 10 seconds. <Link href="/advertiser/creatives" className="font-semibold text-signal underline">Open Creative Library</Link></p>}
   {!sufficient&&<Notice kind="warning">There isn’t enough available BMA to place this hold.</Notice>}
   {pending&&<p className="text-sm text-ink-muted">There is already a phone booking in progress. Refresh to check its status.</p>}
  </>}
  {view==="report"&&<p className="text-sm text-ink-muted">Completed plays reflect player reports. They are not verified audience impressions.</p>}
  {view==="billing"&&<Link href="/advertiser/create-campaign#phone-pilot" className="inline-flex items-center gap-2 text-sm font-semibold text-signal">Open phone pilot booking <ArrowRight size={15} aria-hidden="true"/></Link>}
  <PilotOrders orders={data.orders}/>
  <Dialog open={!!confirmation} onOpenChange={open=>{if(!open&&!busy)setConfirmation(null);}} title="Confirm one phone playback"
   description={confirmation?.mode==="sandbox"?"This sandbox run cannot change real BMA.":"This authorizes a real BMA hold. There is no rupee charge."}
   footer={<><Button variant="ghost" disabled={busy} onClick={()=>setConfirmation(null)}>Back</Button><Button loading={busy} disabled={!canSubmit} onClick={()=>void submit()}>{confirmation?.mode==="sandbox"?"Submit test booking":"Hold "+amountText(confirmation?.amount??0)+" BMA"}</Button></>}>
    {confirmation&&<p className="break-words text-sm text-ink">One 10-second slot for <strong>{confirmation.title}</strong> in the private Prayagraj pilot area. The first eligible screen is assigned automatically.</p>}
    {error&&<Notice kind="error">{error} {confirmation&&"Retrying this confirmation won’t create a duplicate."}</Notice>}
    {confirmation&&(!creative||confirmation.amount!==String(data.priceBma)||confirmation.mode!==data.mode)&&<Notice kind="warning">The booking changed. Go back and review it again.</Notice>}
  </Dialog>
 </Panel>;
}
