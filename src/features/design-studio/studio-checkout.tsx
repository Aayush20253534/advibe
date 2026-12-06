"use client";

import * as React from "react";
import Link from "next/link";
import { ArrowUpRight, Coins, PackageCheck, ShieldCheck } from "lucide-react";
import { Button, Dialog } from "@/components/ui";
import { CollectionNotice, formatDate, message, money, Notice, Panel, Pagination, useCollection } from "@/features/advertiser-live/common";
import { api, ApiError, newIdempotencyKey } from "@/services/api-client";
import type { QuoteRequest } from "./quote-planner";

type TokenReceipt = { id: string; createdAt: string; tokens: string };
type BmaReceipt = { id: string; createdAt: string; credits: string };
export type StudioFinalQuote = {
  expired?: boolean;
  totalPaise: string;
  terms: string;
  expiresAt: string;
  artworkHandoffConfirmed?: boolean;
  payment: TokenReceipt | null;
  bmaPayment?: BmaReceipt | null;
};
type Preview = StudioFinalQuote & { bmaCredits: string | null; balanceBmaCredits: string | null };
type CheckoutBody = {expectedTotalPaise:string;expectedBmaCredits:string};
type Intent = { body:CheckoutBody; key:string };
export const wholeStudioUnits = (value:string) => /^\d+$/.test(value)?BigInt(value).toLocaleString("en-IN"):"—";
export function studioReceipt(quote:StudioFinalQuote|null|undefined) {
  if(quote?.bmaPayment)return {unit:"BMA credits" as const,amount:quote.bmaPayment.credits,method:"Paid with BMA",...quote.bmaPayment};
  if(quote?.payment)return {unit:"Operating tokens" as const,amount:quote.payment.tokens,method:"Paid with operating tokens",...quote.payment};
  return null;
}
const validAmount = (value:string|null|undefined):value is string => typeof value==="string"&&/^\d{1,18}$/.test(value);
const quoteExpired = (quote:StudioFinalQuote|null|undefined) => quote?.expired===true||!!(quote?.expiresAt&&Date.parse(quote.expiresAt)<=Date.now());

function QuoteCard({ row, root, csrfToken }: { row: QuoteRequest; root: string; csrfToken: string }) {
  const [resolved, setResolved] = React.useState<StudioFinalQuote | null>(null);
  const [preview, setPreview] = React.useState<Preview | null>(null);
  const [intent, setIntent] = React.useState<Intent | null>(null);
  const [busy, setBusy] = React.useState<"review"|"confirm"|null>(null);
  const [uncertain, setUncertain] = React.useState(false);
  const [error, setError] = React.useState("");
  const inFlight = React.useRef(false);
  const quote = resolved ?? preview ?? row.finalQuote;
  const payment = studioReceipt(quote);
  const expired = !payment && quoteExpired(quote);
  const eligible = !!quote && !payment && !expired && quote.artworkHandoffConfirmed===true && row.status==="REVIEWED";
  const endpoint = root + "/" + encodeURIComponent(row.id) + "/bma-checkout";
  const due=preview?.bmaCredits;
  const balance=preview?.balanceBmaCredits;
  const available=eligible&&validAmount(due)&&validAmount(balance)&&BigInt(due)>BigInt(0)&&BigInt(balance)>=BigInt(due);

  function closeIntent() {
    if (inFlight.current||uncertain) return;
    setIntent(null);setError("");
  }
  async function review() {
    if (inFlight.current || intent || !eligible) return;
    inFlight.current=true;setBusy("review");setError("");setPreview(null);
    try {
      const current=await api<Preview>(endpoint);
      if(studioReceipt(current)){setResolved(current);return;}
      setPreview(current);
    } catch(error){setError(message(error));}
    finally{inFlight.current=false;setBusy(null);}
  }
  function prepare() {
    if(inFlight.current||intent||!preview||!available||!validAmount(due)||!validAmount(preview.totalPaise))return;
    setError("");setUncertain(false);
    setIntent({body:{expectedTotalPaise:preview.totalPaise,expectedBmaCredits:due},key:newIdempotencyKey()});
  }
  async function confirm() {
    // Retry an ambiguous response with the original key and amounts, even if the window elapsed.
    if(inFlight.current||!intent)return;
    inFlight.current=true;setBusy("confirm");setError("");
    try {
      const paid=await api<StudioFinalQuote>(endpoint,{method:"POST",csrfToken,body:intent.body,idempotencyKey:intent.key});
      if(!paid.bmaPayment||paid.totalPaise!==intent.body.expectedTotalPaise||paid.bmaPayment.credits!==intent.body.expectedBmaCredits)
        throw Error("The BMA receipt has not been confirmed.");
      setResolved(paid);setPreview(null);setIntent(null);setUncertain(false);
      window.dispatchEvent(new Event("bma:wallet-updated"));
    } catch(error) {
      const outcomeUnknown=!(error instanceof ApiError)||error.status>=500||error.status===408;
      setUncertain(outcomeUnknown);
      if(outcomeUnknown){
        setError(message(error)+" The result is unconfirmed. Retry the same payment to avoid a second charge.");
      }else{
        setIntent(null);setPreview(null);
        setError(message(error)+" Review current payment details before trying again.");
      }
    } finally{inFlight.current=false;setBusy(null);}
  }

  const badge = payment?.method ?? (expired ? "Quote expired" : quote ? eligible ? "Final quote ready" : "Artwork confirmation required" :
    row.status === "REQUESTED" ? "Awaiting review" : row.status === "DECLINED" ? "Declined" : "Reviewed · no final quote");
  return <article className="grid min-w-0 content-start gap-3 rounded-2xl border border-line bg-white p-4">
    <header className="flex min-w-0 flex-wrap items-start gap-3">
      <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-signal-soft text-signal"><PackageCheck size={19} aria-hidden="true"/></span>
      <div className="min-w-0 flex-1">
        <h3 className="break-words font-heading font-bold text-ink">{row.estimate.label}</h3>
        <p className="break-words text-sm text-ink-muted">{row.estimate.quantity.toLocaleString("en-IN")} units{row.designName ? " · " + row.designName : ""}</p>
      </div>
    </header>
    <span className={`w-fit rounded-full px-2.5 py-1 text-xs font-bold ${payment ? "bg-emerald-50 text-emerald-800" : "bg-signal-soft text-ink"}`}>{badge}</span>
    {row.estimate.distribution && <p className="break-words text-sm text-ink-muted">Requested areas: {row.estimate.distribution.areas.join(", ")}</p>}
    {quote ? <>
      <div className="rounded-xl border border-line bg-signal-soft/50 p-3">
        <p className="text-xs font-semibold text-ink-muted">Final total · tax and distribution included</p>
        <p className="break-words text-2xl font-bold text-ink">{money(quote.totalPaise)}</p>
        <p className="mt-2 whitespace-pre-wrap break-words text-sm text-ink-muted">{quote.terms}</p>
      </div>
      {payment ? <div role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-900">
        <strong>Payment recorded.</strong> {wholeStudioUnits(payment.amount)} {payment.unit==="BMA credits"?"BMA credits":"operating tokens"} used on {formatDate(payment.createdAt)}.
        <p className="mt-1 break-all text-xs">Receipt: {payment.id}</p>
      </div> : expired ? <Notice kind="warning">This quote expired. <Link href="#studio-estimate" className="font-semibold underline">Create a new request</Link> for the same product, quantity and areas.</Notice>
        : !eligible ? <Notice kind="warning">Checkout is unavailable until the Studio team confirms your print-ready artwork. Your local preview does not send artwork. If a quote was already issued without this confirmation, request a replacement after arranging artwork handoff.</Notice> : <>
        <p className="text-xs text-ink-muted">Valid until {formatDate(quote.expiresAt)}. This checkout uses available BMA credits, not rupee funds or operating tokens.</p>
        {validAmount(due) && validAmount(balance) && <div className="rounded-xl border border-line p-3 text-sm text-ink">
          <p><strong>{wholeStudioUnits(due)} BMA credits</strong> due · {wholeStudioUnits(balance)} BMA available</p>
          {!available && <p className="mt-1 text-ink-muted">Your available BMA credits do not cover this quote. No balance has been charged.</p>}
        </div>}
        <div className="flex flex-wrap gap-2">
          <Button type="button" size="sm" variant="outline" loading={busy==="review"} onClick={() => void review()} disabled={busy!==null||!!intent}>
            <Coins size={16} aria-hidden="true"/>{preview ? "Refresh BMA details" : "Review BMA checkout"}
          </Button>
          {preview && available && <Button type="button" size="sm" disabled={busy!==null||!!intent} onClick={prepare}>Review and confirm</Button>}
        </div>
      </>}
    </> : <p className="text-sm text-ink-muted">Estimate: <strong>{money(row.estimate.subtotalPaise)}</strong>. No payment is due on estimates.</p>}
    {error && !intent && <Notice kind="error">{error}</Notice>}
    <Dialog open={intent!==null} onOpenChange={open=>{if(!open)closeIntent();}}
      title="Confirm Studio BMA payment"
      description={intent?`Use ${wholeStudioUnits(intent.body.expectedBmaCredits)} BMA credits for this approved quote. This does not schedule production or distribution.`:undefined}
      footer={<>
        <Button type="button" variant="ghost" disabled={busy!==null||uncertain} onClick={closeIntent}>Cancel</Button>
        <Button type="button" loading={busy==="confirm"} onClick={()=>void confirm()}>{uncertain?"Retry same payment":"Confirm BMA payment"}</Button>
      </>}>
      {intent&&<p className="text-sm text-ink-muted">Final quote total: <strong>{money(intent.body.expectedTotalPaise)}</strong>. Your available rupee funds are not used.</p>}
      {error&&<div className="mt-3"><Notice kind="error">{error}</Notice></div>}
    </Dialog>
  </article>;
}

export function StudioCheckout({ businessId, csrfToken }: { businessId: string; csrfToken: string }) {
  const root = "/businesses/" + encodeURIComponent(businessId) + "/studio/quote-requests";
  const history = useCollection<QuoteRequest>(root);
  return <section id="studio-orders" className="scroll-mt-28">
    <Panel title="Merchandise requests & checkout"
      description="Review approved final quotes and pay with available BMA credits after artwork handoff is confirmed. Payment does not schedule production or distribution."
      action={<div className="flex flex-wrap items-center gap-3"><Button type="button" size="sm" variant="outline" onClick={history.refresh}>Refresh requests</Button>
        <Link href="/advertiser/billing#studio-billing" className="inline-flex items-center gap-1 text-sm font-bold text-signal"><ArrowUpRight size={14} aria-hidden="true"/> Billing history</Link></div>}>
      <CollectionNotice busy={history.busy} error={history.error} length={history.rows.length} empty="No requests yet. Save a merchandise estimate above to request a quote."/>
      <div className="grid gap-3 lg:grid-cols-2">
        {history.rows.map(row => <QuoteCard key={row.id} row={row} root={root} csrfToken={csrfToken}/>)}
      </div>
      <Pagination busy={history.busy} next={history.next} hasPrevious={history.hasPrevious} more={history.more} first={history.first}/>
      <p className="flex items-center gap-2 text-xs text-ink-muted"><ShieldCheck size={15} className="shrink-0" aria-hidden="true"/> Illustrative catalogue prices are never charged.</p>
    </Panel>
  </section>;
}
