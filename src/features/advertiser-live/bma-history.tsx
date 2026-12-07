"use client";

import {ArrowDownLeft,ArrowUpRight,Clock3,Coins,CornerDownLeft} from "lucide-react";
import {CollectionNotice,Panel,Pagination,formatDate,secondary,useCollection} from "./common";

type Entry={id:string;occurredAt:string;kind:string;amount:string;expiresAt:string|null};
const labels:Record<string,string>={
 signup:"Sign-up reward",referral_sent:"Referral reward earned",referral_used:"Referral reward received",
 admin_grant:"BMA added by admin",admin_deduction:"BMA deducted by admin",campaign_booking:"Campaign booking",
 campaign_reversal:"Campaign booking reversed",slot_hold:"Campaign credits held",slot_released:"Campaign hold released",
 slot_payment:"Campaign paid with BMA",slot_refund:"Campaign payment refunded",slot_expired:"Campaign hold expired",studio_payment:"Design Studio payment",
 phone_pilot_hold:"Phone pilot credits held",phone_pilot_payment:"Phone pilot playback payment",
 phone_pilot_released:"Phone pilot hold released",phone_pilot_expired:"Phone pilot hold expired",
};

export function BmaTransactionHistory(){
 const entries=useCollection<Entry>("/me/bma-transactions?limit=25");
 return <Panel title="BMA transactions" description="Activity for your signed-in account across all businesses. BMA is separate from rupee payments." action={<button type="button" className={secondary} disabled={entries.busy} onClick={entries.refresh}>Refresh BMA history</button>}>
  <CollectionNotice busy={entries.busy} error={entries.error} length={entries.rows.length} empty="No BMA transactions for this account yet."/>
  {entries.rows.length>0&&<ul className="divide-y divide-line" aria-label="BMA activity">
   {entries.rows.map(entry=>{
    const amount=BigInt(entry.amount);
    const negative=amount<BigInt(0);
    const hold=entry.kind==="slot_hold"||entry.kind==="phone_pilot_hold";
    const release=["slot_released","slot_expired","phone_pilot_released","phone_pilot_expired"].includes(entry.kind);
    const Icon=hold?Clock3:release?CornerDownLeft:negative?ArrowUpRight:ArrowDownLeft;
    const tone=hold||release?"bg-slate-100 text-ink-muted":negative?"bg-amber-50 text-amber-900":"bg-emerald-50 text-emerald-800";
    return <li key={entry.id} className="grid grid-cols-[auto_1fr] items-center gap-x-3 gap-y-1 py-3 text-sm sm:grid-cols-[auto_1fr_auto]">
     <span className={"grid size-9 place-items-center rounded-xl "+tone}><Icon aria-hidden="true" size={17}/></span>
     <div className="min-w-0">
      <p className="font-semibold text-ink">{labels[entry.kind]??"Wallet activity"}</p>
      <p className="text-xs text-ink-muted"><time dateTime={entry.occurredAt}>{formatDate(entry.occurredAt)}</time>{entry.expiresAt?" · Ends "+formatDate(entry.expiresAt):""}</p>
     </div>
     <span className="col-start-2 flex items-center gap-1 font-semibold tabular-nums text-ink sm:col-start-3"><Coins size={14} aria-hidden="true"/>{hold||release?"":negative?"−":"+"}{(negative?-amount:amount).toLocaleString("en-IN")} BMA{hold?" held":release?" hold":""}</span>
    </li>;
   })}
  </ul>}
  <Pagination hasPrevious={entries.hasPrevious} busy={entries.busy} next={entries.next} more={entries.more} first={entries.first}/>
 </Panel>;
}
