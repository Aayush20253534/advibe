import type { Metadata } from "next";
import { PhonePlayer } from "@/features/driver-live/phone-player";

export const metadata: Metadata = {
  title: "Phone screen player",
  robots: { index: false, follow: false },
  manifest: "/phone-player.webmanifest",
};

export default function Page() {
  return <PhonePlayer />;
}
