import type { Metadata } from "next";
import { AdvertiserKycReview } from "@/features/admin-live/advertiser-kyc";
import { Users } from "@/features/admin-live/operations";

export const metadata: Metadata = { title: "Advertisers", robots: { index: false, follow: false } };

export default function Page() {
  return <div className="space-y-6"><Users onlyRole="ADVERTISER" /><AdvertiserKycReview/></div>;
}
