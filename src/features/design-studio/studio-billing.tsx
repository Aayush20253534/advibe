"use client";

import Link from "next/link";
import Image from "next/image";
import { ArrowUpRight, MapPin, Package, ShieldCheck } from "lucide-react";
import "./studio-commercial.css";
import { useCollection, CollectionNotice, money, formatDate, Panel } from "@/features/advertiser-live/common";
import type { QuoteRequest } from "./quote-planner";

const productArt: Record<string, string> = { cups:"cups",water:"water",napkins:"napkins",sugar:"sugar",shirts:"shirts",cartons:"cartons" };
const statusText = { REQUESTED: "Awaiting review", REVIEWED: "Reviewed · not payable", DECLINED: "Declined" } as const;

export function StudioBilling({ businessId }: { businessId: string }) {
  const list = useCollection<QuoteRequest>("/businesses/" + encodeURIComponent(businessId) + "/studio/quote-requests");
  return (
    <section id="studio-billing" className="bma-studio-billing scroll-mt-24">
      <Panel title="Design Studio requests"
        description="Your latest 25 merchandise requests, separate from screen campaigns. No payment is due on estimates."
        action={<Link href="/advertiser/design-studio" className="bma-studio-open">Open Design Studio <ArrowUpRight size={15} aria-hidden="true"/></Link>}>
        <CollectionNotice busy={list.busy} error={list.error} length={list.rows.length} empty="No Studio requests have been saved for this business." />
        {list.error && <button type="button" className="text-sm font-semibold text-signal underline" onClick={list.refresh}>Retry Studio requests</button>}
        <div className="bma-studio-bill-grid">
          {list.rows.map(row => {
            const product = row.estimate.productId;
            const art = product && Object.hasOwn(productArt, product) ? productArt[product] : undefined;
            return (
            <article className="bma-studio-bill-card" key={row.id}>
              <header className="bma-studio-product">
                <div className="bma-studio-product-art">
                  {art ? <Image src={`/images/blinkmyad/workspace/${art}.webp`} alt="" width={72} height={72}/> : <Package size={24} aria-hidden="true"/>}
                </div>
                <div><span className="bma-studio-kicker">MERCHANDISE</span><h3>{row.estimate.label}</h3>
                {row.designName && <p>Design: {row.designName}</p>}</div>
              </header>
              <span className="bma-studio-status" data-status={row.status}>{statusText[row.status]}</span>
              <div className="bma-studio-estimate">
                <span>{row.estimate.placeholderPricing ? "Sample subtotal" : "Estimated subtotal"} · not payable</span>
                <strong>{money(row.estimate.subtotalPaise)}</strong>
              </div>
              <dl>
                <div><dt>Total quantity</dt><dd>{row.estimate.quantity.toLocaleString("en-IN")}</dd></div>
                <div><dt>Estimate per unit</dt><dd>{money(row.estimate.unitPaise)}</dd></div>
                <div><dt>Saved</dt><dd>{formatDate(row.createdAt)}</dd></div>
                {row.estimate.distribution && <div><dt>Requested city</dt><dd>{row.estimate.distribution.city}</dd></div>}
              </dl>
              {row.estimate.distribution && <div className="bma-studio-areas">
                <p><MapPin size={15} aria-hidden="true"/> Requested distribution: {row.estimate.distribution.areas.join(", ")}</p>
              </div>}
              <p className="bma-studio-pay-note"><ShieldCheck size={14} aria-hidden="true"/> No payment due. Tax and distribution are not confirmed.</p>
            </article>
          );})}
        </div>
      </Panel>
    </section>
  );
}
