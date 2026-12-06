import type { Metadata } from "next";
import { DriverOperations } from "@/features/driver-live/operations";

export const metadata: Metadata = { title: "Trips", robots: { index: false, follow: false } };

export default function Page() {
  return <DriverOperations view="trips" allowGpsStart={process.env.ADVIBE_DRIVER_GPS_CONTROLS==="true"} />;
}
