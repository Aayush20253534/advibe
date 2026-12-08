import { ScreenAppInstall } from "@/features/driver-live/screen-app-install";
import { BrandLogo } from "@/components/brand/brand-logo";
import "@/features/driver-live/phone-player.css";

export default function ScreenPortalLayout({ children }: { children: React.ReactNode }) {
  return <div className="bma-screen-shell">
    <header className="bma-screen-top">
      <div><BrandLogo href="" width={136} priority inverse /><span>Screen Portal</span></div>
    </header>
    <ScreenAppInstall />
    {children}
  </div>;
}
