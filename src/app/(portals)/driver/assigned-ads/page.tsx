import type { Metadata } from "next";
import { DriverOperations } from "@/features/driver-live/operations";

export const metadata: Metadata = { title: "Assigned ads", robots: { index: false, follow: false } };

export default function Page() {
  return <DriverOperations view="assignments" />;
}
