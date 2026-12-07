import { Suspense } from "react";
import type { Metadata } from "next";
import { AdvertiserPhonePilot } from "@/features/advertiser-live/phone-pilot";
import { ReferenceCampaignBuilder } from "@/features/advertiser-live/reference-builder";
import { BusinessScoped } from "@/features/advertiser-live/portal";

export const metadata: Metadata = { title: "Create campaign", robots: { index: false, follow: false } };

export default function Page() {
  return (
    <BusinessScoped>
      <div id="phone-pilot" className="scroll-mt-24 [&:has(>section)]:mb-5"><AdvertiserPhonePilot view="checkout" /></div>
      <Suspense fallback={<p role="status">Loading Create Campaign…</p>}><ReferenceCampaignBuilder /></Suspense>
    </BusinessScoped>
  );
}
