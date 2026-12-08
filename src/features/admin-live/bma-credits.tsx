"use client";

import {useRef,useState} from "react";
import {Button,StatusBadge} from "@/components/ui";
import {api,ApiError,newIdempotencyKey} from "@/services/api-client";
import {Alert,Card,Confirm,Table,Tag,explain,label,line,useAdmin} from "./common";

type Adjustment={id:string;delta:number;reason:string;createdAt:string;expiresAt:string|null;adminUserId:string};
type Wallet={
 account:{id:string;displayName:string;accountCode:string|null;status:string;canGrant:boolean};
 balance:string;asOf:string;nextExpiry:string|null;
 availableBySource:{signup:string;referral:string;admin:string};
 adjustments:Adjustment[];olderAdjustments:boolean;grantPolicyReady:boolean;
 adjustmentLimits?:{grant:number;deduct:number};
};
type Proposed={id:string;delta:number;reason:string;key:string};
const units=(value:string|number)=>BigInt(value).toLocaleString("en-IN");
const when=(value:string)=>Intl.DateTimeFormat("en-IN",{
 dateStyle:"medium",timeStyle:"short",timeZone:"Asia/Kolkata",
}).format(new Date(value));

export function BmaCredits(){
 const {session}=useAdmin();
 const [query,setQuery]=useState(""),[wallet,setWallet]=useState<Wallet|null>(null);
 const [finding,setFinding]=useState(false),[findError,setFindError]=useState("");
 const [direction,setDirection]=useState<"add"|"deduct">("add");
 const [quantity,setQuantity]=useState(""),[reason,setReason]=useState("");
 const [proposal,setProposal]=useState<Proposed|null>(null);
 const [saving,setSaving]=useState(false),[saveError,setSaveError]=useState(""),[saved,setSaved]=useState("");
 const pending=useRef<Proposed|null>(null);
 const inFlight=useRef(false);
 const updateWallet=async(account:string)=>{
  setFinding(true);setFindError("");
  try{setWallet(await api<Wallet>("/admin/bma?"+new URLSearchParams({account})));return true;}
  catch(error){setWallet(null);setFindError(explain(error));return false;}
  finally{setFinding(false);}
 };
 const clearDraft=()=>{setDirection("add");setQuantity("");setReason("");setSaveError("");};
 const submit=async()=>{
  if(!proposal||inFlight.current)return;
  const {id,delta,reason,key}=proposal;
  inFlight.current=true;
  setSaving(true);setSaved("");setSaveError("");
  pending.current=proposal;
  try{
   await api("/admin/bma/"+id+"/adjustments",{
    method:"POST",body:{delta,reason},csrfToken:session.csrfToken,idempotencyKey:key,
   });
   pending.current=null;
   setProposal(null);clearDraft();
   setSaved(`${units(Math.abs(delta))} BMA ${delta>0?"added":"deducted"}. The adjustment is in the audit trail.`);
   await updateWallet(id);
  }catch(error){
   const uncertain=!(error instanceof ApiError)||error.status>=500;
   // An ambiguous network response could mean the server committed the change.
   // Keep the exact proposal and original idempotency key until its outcome resolves.
   if(!uncertain){pending.current=null;setProposal(null);}
   setSaveError(explain(error)+(uncertain?" Confirm again to retry the same adjustment.":""));
  }finally{inFlight.current=false;setSaving(false);}
 };
 const canAdd=!!wallet?.account.canGrant&&wallet.grantPolicyReady;
 const canDeduct=!!wallet&&BigInt(wallet.balance)>BigInt(0);
 const amount=Number(quantity);
 const limit=(direction==="add"?wallet?.adjustmentLimits?.grant:wallet?.adjustmentLimits?.deduct)??10_000;
 const invalid=!Number.isInteger(amount)||amount<1||amount>limit||reason.trim().length<12||
  direction==="add"&&!canAdd||direction==="deduct"&&(!canDeduct||BigInt(amount)>BigInt(wallet?.balance??"0"));
 return <div className="space-y-5">
  <Card title="Find an advertiser">
   <p className="mb-4 text-sm text-ink-muted">Manage promotional BMA credits without touching available funds, operating tokens or payment records.</p>
   <form className="flex flex-wrap items-end gap-3" onSubmit={e=>{
    e.preventDefault();
    if(!query.trim()||finding||saving||pending.current)return;
    setWallet(null);setSaved("");clearDraft();void updateWallet(query.trim());
   }}>
    <label className={label+" min-w-0 flex-1 basis-56"}>BMA account ID or user UUID
     <input value={query} maxLength={65} onChange={e=>setQuery(e.target.value)} placeholder="BMA-UTT-LKW-ADV-000001" className={line} autoComplete="off" required disabled={finding||saving||!!proposal}/>
    </label>
    <Button type="submit" loading={finding} disabled={saving||!!proposal}>Find account</Button>
   </form>
  </Card>
  {findError&&<Alert type="error">{findError}</Alert>}
  {saved&&<Alert type="success">{saved}</Alert>}
  {wallet&&<div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
   <Card title="Promotional balance" tools={<Tag value={wallet.account.status}/>}>
    <h3 className="text-lg font-semibold text-ink">{wallet.account.displayName}</h3>
    <p className="mt-1 break-all font-mono text-xs text-ink-muted">{wallet.account.accountCode??wallet.account.id}</p>
    <div className="mt-5 rounded-xl border border-line bg-paper p-4">
     <p className="text-sm font-semibold text-ink-muted">Available BMA</p>
     <p className="mt-1 text-4xl font-semibold tabular-nums tracking-tight text-ink">{units(wallet.balance)} <span className="text-base text-ink-muted">BMA</span></p>
     <p className="mt-2 text-xs text-ink-muted">Campaign credits only. Not a cash balance.</p>
    </div>
    <dl className="mt-4 grid grid-cols-3 divide-x divide-line rounded-xl border border-line">
     {Object.entries(wallet.availableBySource).map(([source,value])=><div key={source} className="min-w-0 p-3">
      <dt className="text-xs font-medium capitalize text-ink-muted">{source==="admin"?"Admin grants":source}</dt>
      <dd className="mt-1 break-words font-semibold tabular-nums text-ink">{units(value)}</dd>
     </div>)}
    </dl>
    <p className="mt-4 text-xs text-ink-muted">{wallet.nextExpiry?`Next expiration: ${when(wallet.nextExpiry)} IST · `:""}As of {when(wallet.asOf)} IST</p>
   </Card>
   <Card title="Adjust BMA credits">
    {saveError&&!proposal&&<Alert type="error">{saveError}</Alert>}
    {!canAdd&&<Alert type="info">{!wallet.grantPolicyReady?"Configure the promotional expiry policy before adding credits.":"The advertiser must complete onboarding and receive approval before you can add BMA."}</Alert>}
    <form className="space-y-4" onSubmit={e=>{
     e.preventDefault();if(invalid||saving||finding||pending.current)return;
     setSaveError("");setProposal({id:wallet.account.id,delta:direction==="add"?amount:-amount,reason:reason.trim(),key:newIdempotencyKey()});
    }}>
     <div className="grid gap-4 sm:grid-cols-2">
      <label className={label}>Action
       <select aria-label="BMA adjustment action" value={direction} className={line} onChange={e=>setDirection(e.target.value==="add"?"add":"deduct")} disabled={!!proposal}>
        <option value="add" disabled={!canAdd}>Add credits</option>
        <option value="deduct" disabled={!canDeduct}>Deduct credits</option>
       </select>
      </label>
      <label className={label}>BMA amount
       <input value={quantity} type="number" min={1} max={limit} step={1} inputMode="numeric" required className={line}
        placeholder="500" onChange={e=>setQuantity(e.target.value)} disabled={!!proposal}/>
      </label>
     </div>
     <label className={label}>Audit reason
      <input value={reason} onChange={e=>setReason(e.target.value)} minLength={12} maxLength={240} required
       placeholder="Explain why this balance needs adjusting" className={line} disabled={!!proposal}/>
     </label>
     <p className="text-xs text-ink-muted">Maximum {units(limit)} BMA per {direction==="add"?"grant":"deduction"}.</p>
     <p className="text-xs text-ink-muted">{direction==="deduct"?"Deductions use credits that expire soonest first and never create a negative balance.":"Grants use the configured promotional expiry policy and do not change referral rewards."}</p>
     <Button type="submit" disabled={invalid||finding||saving||!!proposal}>Review adjustment</Button>
    </form>
   </Card>
  </div>}
  {wallet&&<Card title="Adjustment history" tools={<StatusBadge tone="neutral">Audit trail</StatusBadge>}>
   {wallet.adjustments.length===0?<p className="bma-admin-empty text-sm text-ink-muted">No admin adjustments have been recorded for this account.</p>:
    <Table caption="Promotional BMA adjustments" rows={wallet.adjustments} rowKey={r=>r.id} cols={[
     {key:"date",header:"Date (IST)",cell:r=>when(r.createdAt)},
     {key:"change",header:"BMA change",numeric:true,cell:r=><StatusBadge tone={r.delta>0?"success":"warning"}>{r.delta>0?"+":"−"}{units(Math.abs(r.delta))}</StatusBadge>},
     {key:"reason",header:"Reason",cell:r=><span className="block max-w-xs break-words">{r.reason}</span>},
     {key:"expiry",header:"Expiry (IST)",cell:r=>r.delta<0?"Not applicable":r.expiresAt?when(r.expiresAt):"No expiry"},
     {key:"operator",header:"Admin user ID",cell:r=><span className="whitespace-nowrap font-mono text-xs">{r.adminUserId}</span>},
    ]}/>}
   {wallet.olderAdjustments&&<p className="mt-3 text-xs text-ink-muted">Showing the 50 latest adjustments. Older entries are retained in the audit trail.</p>}
  </Card>}
  <Confirm open={!!proposal} onOpenChange={open=>{if(!open&&!saving&&!pending.current)setProposal(null);}}
   title={proposal&&proposal.delta<0?"Confirm BMA deduction":"Confirm BMA grant"}
   description={proposal?`${proposal.delta>0?"Add":"Deduct"} ${units(Math.abs(proposal.delta))} BMA ${proposal.delta>0?"to":"from"} ${wallet?.account.displayName??"this advertiser"}?`:undefined}
   confirmLabel={saveError?"Retry same adjustment":"Confirm adjustment"} destructive={!!proposal&&proposal.delta<0}
   busy={saving} onConfirm={()=>void submit()}>
   <p className="mb-3 break-words text-sm text-ink-muted">Reason: {proposal?.reason}. This change is permanently recorded in the audit trail.</p>
   {saveError&&<Alert type="error">{saveError}</Alert>}
  </Confirm>
 </div>;
}
