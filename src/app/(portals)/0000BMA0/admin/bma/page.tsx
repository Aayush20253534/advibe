import type { Metadata } from "next";
import { BmaCredits } from "@/features/admin-live/bma-credits";

export const metadata: Metadata = { title: "BMA Credits", robots: { index: false, follow: false } };

export default function Page() {
  return <BmaCredits />;
}
