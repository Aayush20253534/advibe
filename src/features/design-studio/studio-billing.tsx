"use client";

import Link from "next/link";
import { useCollection, CollectionNotice, money, formatDate, Panel } from "@/features/advertiser-live/common";
import type { QuoteRequest } from "./quote-planner";

const statusText = { REQUESTED: "Awaiting review", REVIEWED: "Reviewed · not payable", DECLINED: "Declined" } as const;

export function StudioBilling({ businessId }: { businessId: string }) {
  const list = useCollection<QuoteRequest>("/businesses/" + encodeURIComponent(businessId) + "/studio/quote-requests");
  return (
    <section id="studio-billing" className="scroll-mt-24">
      <Panel title="Design Studio requests"
        description="Your latest 25 merchandise requests, separate from screen campaigns. No payment is due on estimates."
        action={<Link href="/advertiser/design-studio" className="text-sm font-semibold text-signal underline">Open Design Studio</Link>}>
        <CollectionNotice busy={list.busy} error={list.error} length={list.rows.length} empty="No Studio requests have been saved for this business." />
        {list.error && <button type="button" className="text-sm font-semibold text-signal underline" onClick={list.refresh}>Retry Studio requests</button>}
        <div className="bma-quote-grid">
          {list.rows.map(row => (
            <article className="bma-quote-card" key={row.id}>
              <div className="bma-quote-header"><span>MERCHANDISE</span><span>{statusText[row.status]}</span></div>
              <h3>{row.estimate.label}</h3>
              {row.designName && <p>Design: {row.designName}</p>}
              <div className="bma-quote-amount">
                <span>{row.estimate.placeholderPricing ? "Sample subtotal" : "Estimated subtotal"} · not payable</span>
                <strong>{money(row.estimate.subtotalPaise)}</strong>
              </div>
              <dl>
                <div><dt>Total quantity</dt><dd>{row.estimate.quantity.toLocaleString("en-IN")}</dd></div>
                <div><dt>Estimate per unit</dt><dd>{money(row.estimate.unitPaise)}</dd></div>
                <div><dt>Saved</dt><dd>{formatDate(row.createdAt)}</dd></div>
                {row.estimate.distribution && <div><dt>Requested city</dt><dd>{row.estimate.distribution.city}</dd></div>}
              </dl>
              {row.estimate.distribution && <p>Requested distribution: {row.estimate.distribution.areas.join(", ")}</p>}
              <p>Tax, distribution and final price are not confirmed. Studio checkout is not enabled.</p>
            </article>
          ))}
        </div>
      </Panel>
    </section>
  );
}
