import type { Metadata } from "next";
import { PhonePlayer } from "@/features/driver-live/phone-player";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Screen Portal",
  description: "Private BlinkMyAd playback for paired screens.",
  robots: { index: false, follow: false, nocache: true },
  manifest: "/phone-player.webmanifest",
};

export default function Page() {
  return <PhonePlayer />;
}
