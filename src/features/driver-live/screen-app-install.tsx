"use client";

import { useEffect, useRef, useState } from "react";
import { buttonVariants } from "@/components/ui/button";

type InstallPrompt = Event & {
  prompt(): Promise<unknown>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
};

export function ScreenAppInstall() {
  const deferred = useRef<InstallPrompt | null>(null);
  const [installed, setInstalled] = useState(false);
  const [busy, setBusy] = useState(false);
  const [help, setHelp] = useState(false);

  useEffect(() => {
    const display = window.matchMedia("(display-mode: standalone)");
    const sync = () => setInstalled(display.matches || (navigator as Navigator & { standalone?: boolean }).standalone === true);
    const offer = (event: Event) => {
      event.preventDefault();
      deferred.current = event as InstallPrompt;
    };
    const complete = () => {
      deferred.current = null;
      setInstalled(true);
      setHelp(false);
    };
    sync();
    display.addEventListener("change", sync);
    window.addEventListener("beforeinstallprompt", offer);
    window.addEventListener("appinstalled", complete);
    return () => {
      display.removeEventListener("change", sync);
      window.removeEventListener("beforeinstallprompt", offer);
      window.removeEventListener("appinstalled", complete);
    };
  }, []);

  async function install() {
    const offer = deferred.current;
    if (!offer) {
      setHelp(true);
      return;
    }
    deferred.current = null;
    setBusy(true);
    setHelp(false);
    try {
      await offer.prompt();
      if ((await offer.userChoice).outcome === "dismissed") setHelp(true);
    } catch {
      setHelp(true);
    } finally {
      setBusy(false);
    }
  }

  if (installed) return null;

  return <section id="install-screen-app" aria-label="Install Screen App" className="mx-auto flex max-w-[1028px] flex-wrap items-center gap-3 px-4 pt-3">
    <button type="button" className={buttonVariants({ variant: "outline" })} disabled={busy} onClick={() => void install()}>
      Install Screen App
    </button>
    {help && <p role="status" className="text-sm text-ink-muted">On Android, open this page in Chrome. Tap ⋮, then Install app or Add to Home screen. You can also keep using the Screen Portal in Chrome.</p>}
  </section>;
}
