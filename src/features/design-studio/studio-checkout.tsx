"use client";

import * as React from "react";
import Link from "next/link";
import { ArrowUpRight, CreditCard, PackageCheck, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui";
import { CollectionNotice, formatDate, message, money, Notice, Panel, useCollection } from "@/features/advertiser-live/common";
import { api, newIdempotencyKey } from "@/services/api-client";
import type { QuoteRequest } from "./quote-planner";

export type StudioFinalQuote = {expired?:boolean;
  totalPaise: string;
  terms: string;
  expiresAt: string;
  payment: { id: string; createdAt: string; tokens: string } | null;
};

type Preview = StudioFinalQuote & { tokens: string | null; balanceTokens: string | null };
const whole = (value: string) => BigInt(value).toLocaleString("en-IN");

function QuoteCard({ row, root, csrfToken }: { row: QuoteRequest; root: string; csrfToken: string }) {
  const [receipt, setReceipt] = React.useState<StudioFinalQuote | null>(null);
  const [preview, setPreview] = React.useState<Preview | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState("");
  const selection = React.useRef<{ snapshot: string; key: string } | null>(null);
  const inFlight = React.useRef(false);
  const quote = receipt ?? row.finalQuote;
  const payment = preview?.payment ?? quote?.payment;
  const expired = !payment && quote?.expired === true;
  const endpoint = root + "/" + encodeURIComponent(row.id) + "/checkout";

  async function run(operation: "review" | "confirm") {
    if (inFlight.current || !quote || expired || payment) return;
    inFlight.current = true; setBusy(true); setError("");
    try {
      if (operation === "review") {
        const current = await api<Preview>(endpoint);
        setPreview(current);
      } else {
        const tokens = preview?.tokens, balance = preview?.balanceTokens;
        if (!tokens || !balance || !preview || BigInt(balance) < BigInt(tokens)) return;
        const body = { expectedTotalPaise: preview.totalPaise, expectedTokens: tokens };
        const snapshot = JSON.stringify(body);
        if (selection.current?.snapshot !== snapshot) selection.current = { snapshot, key: newIdempotencyKey() };
        const paid = await api<StudioFinalQuote>(endpoint, { method: "POST", csrfToken, body, idempotencyKey: selection.current.key });
        setReceipt(paid);
        setPreview(null);
        window.dispatchEvent(new Event("bma:wallet-updated"));
      }
    } catch (e) {
      setError(message(e));
    } finally {
      inFlight.current = false; setBusy(false);
    }
  }

  const available = preview?.tokens != null && preview.balanceTokens != null && BigInt(preview.balanceTokens) >= BigInt(preview.tokens);
  const badge = payment ? "Paid with operating tokens" : expired ? "Quote expired" : quote ? "Final quote ready" :
    row.status === "REQUESTED" ? "Awaiting review" : row.status === "DECLINED" ? "Declined" : "Reviewed · no final quote";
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
        <strong>Payment recorded.</strong> {whole(payment.tokens)} operating tokens used on {formatDate(payment.createdAt)}.
        <p className="mt-1 break-all text-xs">Receipt: {payment.id}</p>
      </div> : expired ? <Notice kind="warning">This quote expired. <Link href="#studio-estimate" className="font-semibold underline">Create a new request above</Link> for the same product, quantity and areas.</Notice> : <>
        <p className="text-xs text-ink-muted">Valid until {formatDate(quote.expiresAt)}. BMA campaign credits can’t be used here.</p>
        {preview?.tokens != null && preview.balanceTokens != null && <div className="rounded-xl border border-line p-3 text-sm text-ink">
          <p><strong>{whole(preview.tokens)} operating tokens</strong> due · {whole(preview.balanceTokens)} available</p>
          {!available && <p className="mt-1 text-ink-muted">Ask an administrator to add operating tokens to this business wallet.</p>}
        </div>}
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="outline" loading={busy && !preview} onClick={() => void run("review")} disabled={busy}>
            <CreditCard size={16} aria-hidden="true"/>{preview ? "Refresh payment details" : "Review payment"}
          </Button>
          {preview && available && <Button size="sm" loading={busy} onClick={() => void run("confirm")}>Confirm token payment</Button>}
        </div>
      </>}
    </> : <p className="text-sm text-ink-muted">Estimate: <strong>{money(row.estimate.subtotalPaise)}</strong>. No payment is due on estimates.</p>}
    {error && <Notice kind="error">{error}</Notice>}
  </article>;
}

export function StudioCheckout({ businessId, csrfToken }: { businessId: string; csrfToken: string }) {
  const root = "/businesses/" + encodeURIComponent(businessId) + "/studio/quote-requests";
  const history = useCollection<QuoteRequest>(root);
  return <section id="studio-orders" className="scroll-mt-28">
    <Panel title="Merchandise requests & checkout"
      description="Review final quotes and pay with admin-issued operating tokens. Payment does not schedule production or distribution."
      action={<div className="flex flex-wrap items-center gap-3"><Button size="sm" variant="outline" onClick={history.refresh}>Refresh requests</Button>
        <Link href="/advertiser/billing#studio-billing" className="inline-flex items-center gap-1 text-sm font-bold text-signal"><ArrowUpRight size={14} aria-hidden="true"/> Billing history</Link></div>}>
      <CollectionNotice busy={history.busy} error={history.error} length={history.rows.length} empty="No requests yet. Save a merchandise estimate above to request a quote."/>
      <div className="grid gap-3 lg:grid-cols-2">
        {history.rows.map(row => <QuoteCard key={row.id} row={row} root={root} csrfToken={csrfToken}/>)}
      </div>
      <p className="flex items-center gap-2 text-xs text-ink-muted"><ShieldCheck size={15} className="shrink-0" aria-hidden="true"/> Illustrative catalogue prices are never charged.</p>
    </Panel>
  </section>;
}
