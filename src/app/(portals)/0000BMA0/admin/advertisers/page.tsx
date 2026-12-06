import type { Metadata } from "next";
import { AdvertiserKycReview } from "@/features/admin-live/advertiser-kyc";
import { AdvertiserProfileAdmin } from "@/features/admin-live/advertiser-profile";
import { Users } from "@/features/admin-live/operations";

export const metadata: Metadata = { title: "Advertisers", robots: { index: false, follow: false } };

export default function Page() {
  return <div className="space-y-6"><AdvertiserProfileAdmin /><Users onlyRole="ADVERTISER" /><div id="advertiser-kyc-review" className="scroll-mt-24"><AdvertiserKycReview/></div></div>;
}
