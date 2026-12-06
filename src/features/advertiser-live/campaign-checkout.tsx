"use client";

import * as React from "react";
import Link from "next/link";
import { ArrowRight, ReceiptText, ShieldCheck } from "lucide-react";
import { api, newIdempotencyKey } from "@/services/api-client";
import {
 CollectionNotice, formatDate, money, Notice, Pagination, Panel, field, label, message, primary, secondary,
 useAuth, useCollection, type Campaign, type Quote,
} from "./common";
import { SlotPlanner } from "./slot-planner";
import { TokenBooking } from "./token-booking";

type Inventory={id:string;placement:string;location:string;city:string};
type Wallet={balanceTokens:string;bookingRedemptionEnabled:boolean};

export function CampaignCheckout({campaign}:{campaign:Campaign}){
 if(campaign.planning?.slotDurationSeconds||campaign.planning?.slotSelection)return <section id="campaign-checkout" className="scroll-mt-24"><Panel title="Slot campaign checkout">
  <p className="text-sm text-ink-muted">BMA is the planned payment method. Slot checkout is not available until shared-slot reservations and delivery are enabled; this plan has not been booked or charged.</p>
  <button type="button" disabled className={secondary}>Rupee funds (unavailable)</button>
 </Panel></section>;
 return <ExclusiveCampaignCheckout campaign={campaign}/>;
}
function ExclusiveCampaignCheckout({campaign}:{campaign:Campaign}){
 const {session}=useAuth();
 const businessId=encodeURIComponent(campaign.ownerBusinessId);
 const validForCheckout=campaign.status==="approved";
 const placement=campaign.creative?.placement;
 const screens=useCollection<Inventory>(validForCheckout
  ?"/inventory/screens?limit=100"+(placement?"&placement="+encodeURIComponent(placement):""):null);
 const quotes=useCollection<Quote>(validForCheckout
  ?"/pricing/quotes?limit=12&businessId="+businessId+"&campaignId="+encodeURIComponent(campaign.id):null);
 const [selected,setSelected]=React.useState(()=>campaign.planning?.screenIds??[]);
 const [discount,setDiscount]=React.useState("");
 const [wallet,setWallet]=React.useState<Wallet|null>(null);
 const [walletVersion,refreshWallet]=React.useReducer((n:number)=>n+1,0);
 const [error,setError]=React.useState("");
 const [success,setSuccess]=React.useState("");
 const [busy,setBusy]=React.useState(false);
 const inProgress=React.useRef(false);
 const key=React.useRef<{payload:string;id:string}|null>(null);
 React.useEffect(()=>{
  if(!validForCheckout)return;
  const controller=new AbortController();
  void api<Wallet>("/me/token-wallet/"+businessId,{signal:controller.signal})
   .then(row=>{if(!controller.signal.aborted)setWallet(row);})
   .catch(()=>{if(!controller.signal.aborted)setWallet(null);});
  return ()=>controller.abort();
 },[businessId,validForCheckout,walletVersion]);

 const validIds=selected.filter(id=>screens.rows.some(s=>s.id===id));
 async function requestQuote(event:React.FormEvent){
  event.preventDefault();
  if(!validForCheckout||inProgress.current||!validIds.length)return;
  inProgress.current=true;setBusy(true);setError("");setSuccess("");
  const code=discount.trim().toUpperCase();
  const body={businessId:campaign.ownerBusinessId,campaignId:campaign.id,screenIds:validIds,
   startDate:campaign.startDate,endDate:campaign.endDate,weekdays:campaign.weekdays,...(code?{discountCode:code}:{})};
  try{
   const payload=JSON.stringify(body);
   if(key.current?.payload!==payload)key.current={payload,id:newIdempotencyKey()};
   const result=await api<Quote>("/pricing/quotes",{method:"POST",csrfToken:session.csrfToken,idempotencyKey:key.current.id,body});
   key.current=null;
   setSuccess("Quote ready: "+money(result.totalPaise)+". Expires "+formatDate(result.expiresAt)+".");
   quotes.refresh();
  }catch(e){setError(message(e));}
  finally{inProgress.current=false;setBusy(false);}
 }

 if(!validForCheckout)return <section id="campaign-checkout" className="scroll-mt-24"><Panel title="Campaign checkout">
  <Notice>Checkout opens after this campaign is approved. Saving a draft or requesting an estimate does not reserve a screen or charge you.</Notice>
 </Panel></section>;

 return <section id="campaign-checkout" className="space-y-5 scroll-mt-24 bma-phase08" aria-label="Campaign checkout">
  <Panel title="Campaign checkout" description="Get a current quote, reserve screens, and confirm the booking here.">
   <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line bg-blue-50/60 p-4">
    <span className="flex items-center gap-2 text-sm font-semibold"><ShieldCheck size={18} aria-hidden="true"/>Approved campaign</span>
    <p className="text-sm text-ink-muted">{wallet?.bookingRedemptionEnabled
     ?<>Available for booking: <strong className="text-ink">{wallet.balanceTokens}</strong> operating tokens</>
     :"Checkout options are shown when enabled for this business."}</p>
    <Link href="/advertiser/billing" className="inline-flex items-center gap-1 text-sm font-semibold text-signal"><ReceiptText size={16} aria-hidden="true"/>Payment history <ArrowRight size={14} aria-hidden="true"/></Link>
   </div>
   <form onSubmit={e=>void requestQuote(e)} className="grid gap-4">
    <fieldset><legend className={label}>Choose screens for this campaign</legend>
     <CollectionNotice busy={screens.busy} error={screens.error} length={screens.rows.length} empty="No screens are available to quote yet."/>
     {screens.rows.length>0&&<div className="grid max-h-64 gap-2 overflow-y-auto rounded-xl border border-line p-3">
      {screens.rows.map(s=><label key={s.id} className="flex gap-3 rounded-lg p-2 text-sm hover:bg-paper">
       <input type="checkbox" disabled={busy} checked={selected.includes(s.id)} onChange={e=>setSelected(x=>e.target.checked?[...new Set([...x,s.id])]:x.filter(i=>i!==s.id))}/>
       <span><strong>{s.placement.replaceAll("_"," ")}</strong> · {s.location}, {s.city}</span>
      </label>)}
     </div>}
    </fieldset>
    <label className={label}>Discount code (optional)<input maxLength={40} value={discount} className={field} disabled={busy} onChange={e=>setDiscount(e.target.value)}/></label>
    <div><button type="submit" className={primary} disabled={busy||!validIds.length}>{busy?"Requesting…":"Request a quote"}</button></div>
   </form>
   {error&&<Notice kind="error">{error}</Notice>}
   {success&&<Notice kind="success">{success}</Notice>}
  </Panel>
  <Panel title="Campaign quotes" description="A quote isn’t a charge. Review the amount before confirming your booking." action={<button type="button" className={secondary} onClick={quotes.refresh}>Refresh quotes</button>}>
   <CollectionNotice busy={quotes.busy} error={quotes.error} length={quotes.rows.length} empty="No quotes issued for this campaign yet."/>
   <div className="bma-quote-grid">{quotes.rows.map(q=><article className="bma-quote-card" key={q.id}>
    <div className="bma-quote-header"><span>QUOTATION</span><span>{q.expired===true?"Expired":"Issued"}</span></div>
    <h3>{q.campaignTitle??campaign.title}</h3>
    <div className="bma-quote-amount"><span>Quoted total</span><strong>{money(q.totalPaise)}</strong></div>
    <dl><div><dt>Tax included</dt><dd>{money(q.taxPaise)}</dd></div><div><dt>Selected screens</dt><dd>{q.screenIds.length}</dd></div><div><dt>Expires</dt><dd>{formatDate(q.expiresAt)}</dd></div></dl>
    {wallet?.bookingRedemptionEnabled? <TokenBooking quote={q} csrfToken={session.csrfToken} onBalanceChange={refreshWallet}/>:<p>Booking is not enabled for this quote.</p>}
   </article>)}</div>
   <Pagination hasPrevious={quotes.hasPrevious} busy={quotes.busy} next={quotes.next} more={quotes.more} first={quotes.first}/>
  </Panel>
  <SlotPlanner businessId={campaign.ownerBusinessId} campaigns={[campaign]} screens={screens.rows} csrfToken={session.csrfToken}/>
 </section>;
}
