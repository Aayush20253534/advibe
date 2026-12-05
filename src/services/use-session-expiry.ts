"use client";

import { useEffect } from "react";
import type { LiveSession } from "./api-client";

/** Hide private UI at the server-issued expiry even if a tab stays open and idle. */
export function useSessionExpiry(session: LiveSession | null, expire: () => void) {
  const expiresAt = session?.expiresAt;
  useEffect(() => {
    if (!expiresAt) return;
    // Browser timers use signed 32-bit delays. Recheck long sessions against
    // the original server deadline instead of overflowing or extending it.
    const deadline = Date.parse(expiresAt);
    let timer: number;
    function schedule() {
      const remaining = deadline - Date.now();
      if (!Number.isFinite(remaining) || remaining <= 0) {
        expire();
        return;
      }
      timer = window.setTimeout(schedule, Math.min(remaining, 2_147_483_647));
    }
    schedule();
    return () => window.clearTimeout(timer);
  }, [expiresAt, expire]);
}
