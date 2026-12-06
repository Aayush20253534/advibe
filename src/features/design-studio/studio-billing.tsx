"use client";

import Link from "next/link";
import Image from "next/image";
import { ArrowUpRight, MapPin, Package, ShieldCheck } from "lucide-react";
import "./studio-commercial.css";
import { useCollection, CollectionNotice, money, formatDate, Panel, Pagination } from "@/features/advertiser-live/common";
import type { QuoteRequest } from "./quote-planner";
import {studioReceipt,wholeStudioUnits} from "./studio-checkout";

const productArt: Record<string, string> = { cups:"cups",water:"water",napkins:"napkins",sugar:"sugar",shirts:"shirts",cartons:"cartons" };
const statusText = { REQUESTED: "Awaiting review", REVIEWED: "Reviewed · not payable", DECLINED: "Declined" } as const;

export function StudioBilling({ businessId }: { businessId: string }) {
  const path = "/businesses/" + encodeURIComponent(businessId) + "/studio/quote-requests";
  return <section id="studio-billing" className="bma-studio-billing scroll-mt-24 space-y-5">
    <StudioBillingHistory path={path} paid/>
    <StudioBillingHistory path={path}/>
  </section>;
}

function StudioBillingHistory({path,paid=false}:{path:string;paid?:boolean}){
  const list = useCollection<QuoteRequest>(path+"?view="+(paid?"paid":"open"));
  const rows = list.rows.filter(row => Boolean(studioReceipt(row.finalQuote)) === paid);
  return (
      <Panel title={paid?"Design Studio payment history":"Design Studio requests"}
        description={paid?"Confirmed Studio payments using BMA credits and any earlier operating-token receipts.":"Estimates and unpaid final quotes. Review or pay a final quote inside Design Studio."}
        action={<Link href="/advertiser/design-studio#studio-orders" className="bma-studio-open">Open Design Studio <ArrowUpRight size={15} aria-hidden="true"/></Link>}>
        <CollectionNotice busy={list.busy} error={list.error} length={rows.length} empty={paid?"No Studio payments have been recorded for this business.":"No unpaid Studio requests for this business."} />
        {list.error && <button type="button" className="text-sm font-semibold text-signal underline" onClick={list.refresh}>Retry Studio requests</button>}
        <div className="bma-studio-bill-grid">
          {rows.map(row => {
            const product = row.estimate.productId;
            const art = product && Object.hasOwn(productArt, product) ? productArt[product] : undefined;
            const finalQuote = row.finalQuote;
            const receipt = studioReceipt(finalQuote);
            const expired = finalQuote?.expired === true && !receipt;
            return (
            <article className="bma-studio-bill-card" key={row.id}>
              <header className="bma-studio-product">
                <div className="bma-studio-product-art">
                  {art ? <Image src={`/images/blinkmyad/workspace/${art}.webp`} alt="" width={72} height={72}/> : <Package size={24} aria-hidden="true"/>}
                </div>
                <div><span className="bma-studio-kicker">MERCHANDISE</span><h3>{row.estimate.label}</h3>
                {row.designName && <p>Design: {row.designName}</p>}</div>
              </header>
              <span className="bma-studio-status" data-status={receipt ? "PAID" : row.status}>{receipt ? receipt.method : expired ? "Final quote expired" : finalQuote ? finalQuote.artworkHandoffConfirmed===true ? "Final quote ready" : "Artwork confirmation required" : statusText[row.status]}</span>
              <div className="bma-studio-estimate">
                <span>{finalQuote ? "Final total · tax and distribution included" : (row.estimate.placeholderPricing ? "Sample subtotal" : "Estimated subtotal") + " · not payable"}</span>
                <strong>{money(finalQuote?.totalPaise ?? row.estimate.subtotalPaise)}</strong>
              </div>
              <dl>
                <div><dt>Total quantity</dt><dd>{row.estimate.quantity.toLocaleString("en-IN")}</dd></div>
                <div><dt>Estimate per unit</dt><dd>{money(row.estimate.unitPaise)}</dd></div>
                <div><dt>Saved</dt><dd>{formatDate(row.createdAt)}</dd></div>
                {receipt && <>
                  <div><dt>Paid</dt><dd>{formatDate(receipt.createdAt)}</dd></div>
                  <div><dt>{receipt.unit}</dt><dd>{wholeStudioUnits(receipt.amount)}</dd></div>
                  <div><dt>Receipt</dt><dd>{receipt.id}</dd></div>
                </>}
                {row.estimate.distribution && <div><dt>Requested city</dt><dd>{row.estimate.distribution.city}</dd></div>}
              </dl>
              {row.estimate.distribution && <div className="bma-studio-areas">
                <p><MapPin size={15} aria-hidden="true"/> Requested distribution: {row.estimate.distribution.areas.join(", ")}</p>
              </div>}
              <p className="bma-studio-pay-note"><ShieldCheck size={14} aria-hidden="true"/> {receipt ? "Payment recorded. Fulfillment is handled separately." : finalQuote ? finalQuote.artworkHandoffConfirmed===true ? "Open Design Studio for quote details and BMA checkout." : "Checkout requires confirmed print-ready artwork." : "No payment due. Tax and distribution are not confirmed."}</p>
            </article>
          );})}
        </div>
        <Pagination busy={list.busy} next={list.next} hasPrevious={list.hasPrevious} more={list.more} first={list.first}/>
      </Panel>
  );
}
