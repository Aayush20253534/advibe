import type { Prisma } from "@prisma/client";

const refundKinds = ["REJECTED", "CANCELLED"];
type Decision = { kind: string; createdAt: Date };
type Evidence = { paymentCapturedAt: Date | null; expiresAt: Date; decisions: Decision[] };

/** Ledger and availability derive from immutable checkout plus review records. */
export function campaignBmaCommitted(now: Date): Prisma.CampaignBmaHoldWhereInput {
 return {
  decisions: { none: { kind: { in: refundKinds } } },
  OR: [
   { expiresAt: { gt: now } },
   { paymentCapturedAt: { not: null }, decisions: { some: { kind: "APPROVED" } } },
  ],
 };
}

export function campaignSlotPayment(evidence: Evidence, now: Date) {
 const capture = evidence.paymentCapturedAt;
 if (!capture) return {kind:"hold" as const, status:null, paidAt:null, refundedAt:null};
 const rejection = evidence.decisions.find(d=>refundKinds.includes(d.kind));
 const approved = evidence.decisions.some(d=>d.kind==="APPROVED");
 const refund = rejection?.createdAt ?? (!approved && +evidence.expiresAt <= +now ? evidence.expiresAt : null);
 return {kind:"payment" as const, status:refund?"REFUNDED" as const:"PAID" as const,
  paidAt:capture.toISOString(),refundedAt:refund?.toISOString()??null};
}
