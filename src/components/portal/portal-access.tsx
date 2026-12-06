import * as React from "react";
import Link from "next/link";
import { Lock } from "lucide-react";
import { BrandLogo } from "@/components/brand/brand-logo";
import { Alert, buttonVariants, Button, Skeleton } from "@/components/ui";

/** Geometry-only placeholders: no private navigation or account data before auth. */
export function PortalLoading({ message = "Loading your workspace" }: {message?:string} = {}) {
 return <main className="min-h-dvh bg-paper">
  <div role="status" aria-live="polite" className="sr-only">{message}</div>
  <div aria-hidden="true" data-portal-skeleton className="grid min-h-dvh lg:grid-cols-[15rem_minmax(0,1fr)]">
   <div className="hidden space-y-4 bg-night p-6 lg:block"><Skeleton className="mb-12 h-8 w-32 bg-white/15"/>{Array.from({length:8},(_,n)=><Skeleton key={n} className="h-9 bg-white/10"/>)}</div>
   <div className="min-w-0">
    <div className="flex h-16 items-center justify-between gap-4 bg-night px-4 sm:px-7"><Skeleton className="h-8 w-full max-w-80 bg-white/10"/><Skeleton className="size-8 shrink-0 rounded-full bg-white/10"/></div>
    <div className="mx-auto max-w-[96rem] space-y-5 p-4 sm:p-7">
     <div className="space-y-3 rounded-xl border border-line bg-surface p-5"><Skeleton className="h-3 w-28"/><Skeleton className="h-8 w-full max-w-64"/><Skeleton className="h-3 w-full max-w-md"/></div>
     <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">{Array.from({length:4},(_,n)=><div key={n} className="space-y-3 rounded-xl border border-line bg-surface p-4"><Skeleton className="h-3 w-3/4"/><Skeleton className="h-7 w-14"/></div>)}</div>
     <div className="space-y-3 rounded-xl border border-line bg-surface p-5"><Skeleton className="mb-5 h-5 w-32"/>{[1,2,3].map(n=><Skeleton key={n} className="h-11"/>)}</div>
    </div>
   </div>
  </div>
 </main>;
}

/**
 * Shown when there is no valid session for this portal (signed out, expired
 * or the wrong role). Only presentation: the portal decides when to show it
 * and supplies the sign-in link and optional retry action.
 */
export function PortalAccessRequired({
  title,
  message,
  signInHref,
  signInLabel,
  onRetry,
  retryLabel,
}: {
  title: string;
  message: string;
  signInHref: string;
  signInLabel: string;
  onRetry?: () => void;
  retryLabel?: string;
}) {
  return (
    <main className="grid min-h-dvh place-items-center bg-paper px-4 py-10">
      <div className="w-full max-w-md overflow-hidden rounded-lg border border-line bg-surface">
        <div className="bg-night px-6 py-4">
          <BrandLogo href="/" width={132} />
        </div>
        <div className="space-y-5 p-6">
          <div className="flex items-start gap-3">
            <span className="grid size-10 shrink-0 place-items-center rounded-full bg-warning-bg text-warning-fg">
              <Lock className="size-5" aria-hidden />
            </span>
            <h1 className="pt-1.5 font-heading text-xl font-semibold text-ink">{title}</h1>
          </div>
          <Alert tone="danger">{message}</Alert>
          <div className="flex flex-col gap-2 sm:flex-row">
            <Link href={signInHref} className={buttonVariants({ variant: "primary" })}>
              {signInLabel}
            </Link>
            {onRetry && retryLabel ? (
              <Button variant="outline" onClick={onRetry}>
                {retryLabel}
              </Button>
            ) : null}
          </div>
        </div>
      </div>
    </main>
  );
}
