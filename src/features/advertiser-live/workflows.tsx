"use client";

import * as React from "react";
import { BuilderUpload, assetInProcessing, type UploadAsset } from "./builder-upload";
import Link from "next/link";
import Image from "next/image";
import { useRouter } from "next/navigation";
import { ArrowUpRight, BadgeCheck, Check, CircleAlert, ImageUp, MapPin } from "lucide-react";
import { api, newIdempotencyKey } from "@/services/api-client";
import { CampaignReport } from "./campaign-report";
import { SlotHoldCheckout } from "./slot-hold-checkout";
import { CampaignCheckout } from "./campaign-checkout";
import {
  Alert,
  Button,
  EmptyState,
  Field,
  Input,
  Metric,
  SkeletonList,
  Tabs,
  buttonVariants,
} from "@/components/ui";
import { cn } from "@/lib/utils";
import {
  useAuth,
  useCollection,
  Panel,
  Notice,
  CollectionNotice,
  Pagination,
  StatusTag,
  message,
  formatDate,
  type Campaign,
  type Creative,
} from "./common";

const dayNames = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const placementNames: Record<string, string> = {
  bike_rear: "Bike-mounted screen",
  auto_rear: "Archived placement",
  auto_side: "Archived placement",
  car_rear: "Archived placement",
  car_interior: "Car interior screen",
  helmet: "Archived placement",
};
/** Readable placement name; tolerates a missing value instead of crashing the page. */
const placementLabel = (p: string | null | undefined) =>
  p ? (placementNames[p] ?? p.replaceAll("_", " ")) : "Placement not set";

/* ------------------------------------------------------------------ */
/* Dashboard                                                           */
/* ------------------------------------------------------------------ */

export function Dashboard() {
  const { business, businesses } = useAuth();
  const c = useCollection<Campaign>(
    business ? "/campaigns?limit=100&businessId=" + business.id : null,
  );
  const creatives = useCollection<Creative>(
    business ? "/creatives?limit=100&businessId=" + business.id : null,
  );
  const status = (v: string) => c.rows.filter((x) => x.status === v).length;
  const approvedCreatives = creatives.rows.filter((x) => x.approval === "approved").length;
  const loading = c.busy || creatives.busy;

  let next: { title: string; text: string; href: string; label: string } | null = null;
  if (!business)
    next = {
      title: "Add your business",
      text: "Campaigns and creatives belong to a business. Add yours to get started.",
      href: "/advertiser/settings",
      label: "Add a business",
    };
  else if (!loading && creatives.rows.length === 0)
    next = {
      title: "Upload your first creative",
      text: "Every campaign needs an image or video. An admin checks it against the screen specifications.",
      href: "/advertiser/creatives",
      label: "Upload a creative",
    };
  else if (!loading && c.rows.length === 0)
    next = {
      title: "Create your first campaign draft",
      text: "Choose a creative, dates and hours. Drafts are free and nothing is booked until it is approved.",
      href: "/advertiser/create-campaign",
      label: "Create a campaign draft",
    };

  return (
    <div className="space-y-6">
      <section className="bma-adv-dashboard-hero" aria-label="Campaign workspace overview">
        <div className="bma-adv-dashboard-art" aria-hidden="true">
          <Image src="/images/blinkmyad/fleet.webp" alt="" fill priority sizes="(max-width: 640px) 100vw, 55vw" />
        </div>
        <div className="bma-adv-dashboard-copy">
          <p className="bma-adv-eyebrow"><span aria-hidden="true" /> BLINKMYAD / ADVERTISER WORKSPACE</p>
          <h2>Make your next<br /><span>move visible.</span></h2>
          <p>Plan local vehicle-screen campaigns, prepare your creatives and follow every approval in one place.</p>
          <div className="bma-adv-dashboard-actions">
            <Link href="/advertiser/create-campaign" className="bma-adv-hero-primary">Start a campaign <ArrowUpRight aria-hidden="true" /></Link>
            <Link href="/advertiser/ad-formats" className="bma-adv-hero-secondary">Explore ad formats</Link>
          </div>
          <div className="bma-adv-dashboard-trust">
            <span><MapPin aria-hidden="true" /> city pilot</span>
            <span><BadgeCheck aria-hidden="true" /> Human-reviewed campaigns</span>
          </div>
        </div>
      </section>
      {next ? (
        <section className="flex flex-col gap-4 rounded-lg border border-signal bg-signal-soft p-5 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="font-heading text-lg font-semibold text-ink">{next.title}</h2>
            <p className="mt-1 text-base text-ink-muted">{next.text}</p>
          </div>
          <Link href={next.href} className={cn(buttonVariants(), "shrink-0")}>
            {next.label}
          </Link>
        </section>
      ) : null}

      <section aria-labelledby="dash-counts">
        <h2 id="dash-counts" className="sr-only">
          Your records
        </h2>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <Metric label="Campaigns" value={loading ? "…" : c.rows.length} />
          <Metric label="In review" value={loading ? "…" : status("submitted")} />
          <Metric label="Approved" value={loading ? "…" : status("approved")} />
          <Metric
            label="Approved creatives"
            value={loading ? "…" : `${approvedCreatives} of ${creatives.rows.length}`}
          />
        </div>
        <p className="mt-2 text-sm text-ink-muted">
          Counts of your records in {business?.displayName ?? "this account"}
          {businesses.length > 1 ? ` (one of ${businesses.length} businesses)` : ""}. They are not
          impressions, reach or earnings. Only the first 100 campaigns are counted.
        </p>
      </section>

      <Panel
        title="Recent campaigns"
        action={
          <Link
            className={buttonVariants({ variant: "outline", size: "sm" })}
            href="/advertiser/campaigns"
          >
            See all campaigns
          </Link>
        }
      >
        <CollectionNotice
          busy={c.busy}
          error={c.error || creatives.error}
          length={c.rows.length}
          empty="No campaigns yet."
        />
        {c.rows.length ? <CampaignTable rows={c.rows.slice(0, 6)} /> : null}
      </Panel>
    </div>
  );
}

function CampaignTable({ rows }: { rows: Campaign[] }) {
  return (
    <div role="region" aria-label="Campaigns" tabIndex={0} className="overflow-x-auto">
      <table className="w-full text-left text-sm">
        <thead className="border-b border-line text-ink-muted">
          <tr>
            <th scope="col" className="py-2 pr-4 font-semibold">
              Campaign
            </th>
            <th scope="col" className="py-2 pr-4 font-semibold">
              Dates
            </th>
            <th scope="col" className="py-2 pr-4 font-semibold">
              Status
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((item) => (
            <tr key={item.id} className="border-b border-line last:border-0">
              <td className="py-3 pr-4">
                <Link
                  href={"/advertiser/campaigns/" + item.id}
                  className="font-semibold text-ink underline-offset-4 hover:text-signal hover:underline focus-visible:outline-2 focus-visible:outline-signal"
                >
                  {item.title}
                </Link>
              </td>
              <td className="py-3 pr-4 whitespace-nowrap text-ink-muted tabular-nums">
                {formatDate(item.startDate)} to {formatDate(item.endDate)}
              </td>
              <td className="py-3 pr-4">
                <StatusTag value={item.status} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Campaign list                                                       */
/* ------------------------------------------------------------------ */

const statusFilters = [
  { value: "", label: "All" },
  { value: "draft", label: "Drafts" },
  { value: "submitted", label: "In review" },
  { value: "changes_requested", label: "Changes requested" },
  { value: "approved", label: "Approved" },
  { value: "rejected", label: "Rejected" },
  { value: "cancelled", label: "Cancelled" },
];

export function CampaignIndex() {
  const { business } = useAuth();
  const [filter, setFilter] = React.useState("");
  const path = business
    ? "/campaigns?limit=30&businessId=" + business.id + (filter ? "&status=" + filter : "")
    : null;
  const list = useCollection<Campaign>(path);
  return (
    <Panel
      title="Campaigns"
      action={
        <Link className={buttonVariants()} href="/advertiser/create-campaign">
          Create a campaign draft
        </Link>
      }
    >
      <Tabs
        label="Filter campaigns by status"
        tabs={statusFilters}
        value={filter}
        onValueChange={setFilter}
      />
      <CollectionNotice
        busy={list.busy}
        error={list.error}
        length={list.rows.length}
        empty={
          filter
            ? "No campaigns with this status."
            : "No campaigns yet. Create a draft to get started."
        }
      />
      {list.rows.length ? <CampaignTable rows={list.rows} /> : null}
      <Pagination hasPrevious={list.hasPrevious} busy={list.busy} next={list.next} more={list.more} first={list.first} />
    </Panel>
  );
}

/* ------------------------------------------------------------------ */
/* Stepped campaign flow (create and edit share it)                    */
/* ------------------------------------------------------------------ */

type Draft = {
  title: string;
  creativeId: string;
  startDate: string;
  endDate: string;
  weekdays: number[];
  fromTime: string;
  toTime: string;
};

const validDates = (start: string, end: string) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(start) || !/^\d{4}-\d{2}-\d{2}$/.test(end) || start > end)
    return false;
  const d = (Date.parse(end + "T00:00:00Z") - Date.parse(start + "T00:00:00Z")) / 86400000;
  return Number.isFinite(d) && d >= 0 && d < 60;
};
const dayCount = (start: string, end: string) =>
  Math.round((Date.parse(end + "T00:00:00Z") - Date.parse(start + "T00:00:00Z")) / 86400000) + 1;

function detailsErrors(d: Draft, creativeOptional = false) {
  const e: Partial<Record<"title" | "creativeId", string>> = {};
  if (!d.title.trim()) e.title = "Enter a campaign name.";
  if (!d.creativeId && !creativeOptional) e.creativeId = "Choose the creative this campaign will show.";
  return e;
}
function scheduleErrors(d: Draft) {
  const e: Partial<Record<"startDate" | "endDate" | "weekdays" | "time", string>> = {};
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d.startDate))
    e.startDate = "Choose the first day of the campaign.";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d.endDate)) e.endDate = "Choose the last day of the campaign.";
  else if (d.startDate && d.endDate < d.startDate)
    e.endDate = "The last day must be on or after the first day.";
  else if (d.startDate && !validDates(d.startDate, d.endDate))
    e.endDate = "A campaign can run for up to 60 days. Choose an earlier last day.";
  if (!d.weekdays.length) e.weekdays = "Choose at least one day of the week.";
  if (!d.fromTime || !d.toTime || d.toTime <= d.fromTime)
    e.time = "The daily end time must be later than the start time.";
  return e;
}

const steps = [
  { id: "details", label: "Name and creative" },
  { id: "schedule", label: "Schedule" },
  { id: "review", label: "Review" },
] as const;
type StepId = (typeof steps)[number]["id"];

/** Step progress rail: the route-line motif. Completed steps can be revisited. */
function StepRail({
  current,
  reachable,
  onSelect,
}: {
  current: number;
  reachable: number;
  onSelect: (i: number) => void;
}) {
  return (
    <nav aria-label="Campaign steps">
      <ol className="flex">
        {steps.map((step, i) => {
          const done = i < current;
          const active = i === current;
          const canGo = i <= reachable && !active;
          return (
            <li key={step.id} className="relative flex-1">
              {i < steps.length - 1 ? (
                <span
                  aria-hidden
                  className={cn(
                    "absolute top-[15px] right-0 left-8 h-0.5",
                    i < current ? "bg-signal" : "bg-line",
                  )}
                />
              ) : null}
              <button
                type="button"
                disabled={!canGo}
                onClick={() => onSelect(i)}
                aria-current={active ? "step" : undefined}
                className="relative flex min-h-11 flex-col items-start gap-1.5 rounded-md pr-2 text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-signal disabled:cursor-default"
              >
                <span
                  className={cn(
                    "grid size-8 place-items-center rounded-full border-2 text-sm font-semibold tabular-nums",
                    active && "border-signal bg-signal text-white",
                    done && "border-signal bg-surface text-signal",
                    !active && !done && "border-line bg-surface text-ink-muted",
                  )}
                >
                  {done ? <Check className="size-4" aria-hidden /> : i + 1}
                </span>
                <span
                  className={cn("text-sm", active ? "font-semibold text-ink" : "text-ink-muted")}
                >
                  <span className="sr-only">Step {i + 1}: </span>
                  {step.label}
                  {done ? <span className="sr-only"> (complete)</span> : null}
                </span>
              </button>
            </li>
          );
        })}
      </ol>
    </nav>
  );
}

function WeekdayPicker({
  selected,
  onChange,
  error,
}: {
  selected: number[];
  onChange: (n: number[]) => void;
  error?: string;
}) {
  return (
    <fieldset aria-describedby={error ? "weekdays-error" : undefined}>
      <legend className="text-sm font-semibold text-ink">Days of the week</legend>
      <div className="mt-2 flex flex-wrap gap-2">
        {dayNames.map((day, index) => {
          const on = selected.includes(index);
          return (
            <label
              key={day}
              className={cn(
                "flex min-h-11 cursor-pointer items-center gap-2 rounded-lg border px-3 text-sm has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-signal",
                on ? "border-signal bg-signal-soft text-ink" : "border-line-strong text-ink",
              )}
            >
              <input
                type="checkbox"
                checked={on}
                className="size-4 accent-signal"
                onChange={(e) =>
                  onChange(
                    e.target.checked
                      ? [...selected, index].sort()
                      : selected.filter((x) => x !== index),
                  )
                }
              />
              <span aria-hidden>{day.slice(0, 3)}</span>
              <span className="sr-only">{day}</span>
            </label>
          );
        })}
      </div>
      {error ? (
        <p
          id="weekdays-error"
          className="mt-1.5 flex items-start gap-1.5 text-sm font-medium text-danger-fg"
        >
          <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
          {error}
        </p>
      ) : null}
    </fieldset>
  );
}

function CreativePicker({
  creatives,
  value,
  onChange,
  error,
}: {
  creatives: Creative[];
  value: string;
  onChange: (id: string) => void;
  error?: string;
}) {
  return (
    <fieldset aria-describedby={error ? "creative-error" : undefined}>
      <legend className="text-sm font-semibold text-ink">Creative</legend>
      <p className="mt-1 text-sm text-ink-muted">
        You can save a draft with any creative, but you can only submit it once its creative is
        approved.
      </p>
      <div className="mt-3 grid gap-2 sm:grid-cols-2">
        {creatives.map((c) => (
          <label
            key={c.id}
            className={cn(
              "flex min-h-16 cursor-pointer items-start gap-3 rounded-lg border p-3 has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-signal",
              value === c.id ? "border-signal bg-signal-soft" : "border-line hover:bg-paper",
            )}
          >
            <input
              type="radio"
              name="creative"
              value={c.id}
              checked={value === c.id}
              onChange={() => onChange(c.id)}
              className="mt-1 size-4 accent-signal"
            />
            <span className="min-w-0 flex-1">
              <span className="block font-semibold text-ink">{c.title}</span>
              <span className="block text-sm text-ink-muted">{placementLabel(c.placement)}</span>
            </span>
            <StatusTag value={c.approval} />
          </label>
        ))}
      </div>
      {error ? (
        <p
          id="creative-error"
          className="mt-1.5 flex items-start gap-1.5 text-sm font-medium text-danger-fg"
        >
          <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
          {error}
        </p>
      ) : null}
    </fieldset>
  );
}

function CampaignFlow({
  draft,
  setDraft,
  creatives,
  creativesBusy,
  creativesError,
  initialStep = "details",
  fixedWindow = false,
  creativeOptional = false,
  reviewActions,
  reviewNote,
}: {
  draft: Draft;
  setDraft: React.Dispatch<React.SetStateAction<Draft>>;
  creatives: Creative[];
  creativesBusy: boolean;
  creativesError: string;
  initialStep?: StepId;
  fixedWindow?: boolean;
  creativeOptional?: boolean;
  reviewActions: React.ReactNode;
  reviewNote?: React.ReactNode;
}) {
  const startIndex = steps.findIndex((s) => s.id === initialStep);
  const [step, setStep] = React.useState(startIndex);
  const [reachable, setReachable] = React.useState(startIndex);
  const [attempted, setAttempted] = React.useState<Record<string, boolean>>({});
  const headingRef = React.useRef<HTMLHeadingElement>(null);
  const firstRender = React.useRef(true);
  React.useEffect(() => {
    if (firstRender.current) {
      firstRender.current = false;
      return;
    }
    headingRef.current?.focus();
  }, [step]);

  const set = <K extends keyof Draft>(key: K, value: Draft[K]) =>
    setDraft((d) => ({ ...d, [key]: value }));
  const dErr = attempted.details ? detailsErrors(draft, creativeOptional) : {};
  const sErr = attempted.schedule ? scheduleErrors(draft) : {};
  const chosen = creatives.find((c) => c.id === draft.creativeId);

  function go(to: number) {
    setStep(to);
    setReachable((r) => Math.max(r, to));
  }
  function next() {
    const id = steps[step]!.id;
    const errors =
      id === "details" ? detailsErrors(draft, creativeOptional) : id === "schedule" ? scheduleErrors(draft) : {};
    setAttempted((a) => ({ ...a, [id]: true }));
    if (Object.keys(errors).length) return;
    go(step + 1);
  }

  return (
    <div className="space-y-6">
      <StepRail current={step} reachable={reachable} onSelect={go} />
      <section
        aria-labelledby="flow-step"
        className="rounded-lg border border-line bg-surface p-5 sm:p-6"
      >
        <h2
          ref={headingRef}
          id="flow-step"
          tabIndex={-1}
          className="font-heading text-xl font-semibold text-ink focus:outline-none"
        >
          {steps[step]!.label}
        </h2>

        {steps[step]!.id === "details" ? (
          <div className="mt-5 grid max-w-3xl gap-6">
            <Field
              label="Campaign name"
              htmlFor="campaign-title"
              description="Only you and BlinkMyAd admins see this name."
              error={dErr.title}
              required
            >
              <Input
                maxLength={180}
                value={draft.title}
                onChange={(e) => set("title", e.target.value)}
              />
            </Field>
            {creativesError ? <Notice kind="error">{creativesError}</Notice> : null}
            {creativesBusy ? (
              <SkeletonList rows={2} label="Loading your creatives" />
            ) : creatives.length === 0 ? (
              <EmptyState
                headingLevel={3}
                title={creativeOptional?"No creatives yet":"Upload a creative first"}
                description={creativeOptional?"This can stay a draft. Upload a creative in the library when you’re ready to submit.":"A campaign needs an image or video to show. Upload one in the creative library, then come back."}
                action={
                  <Link href="/advertiser/creatives" className={buttonVariants()}>
                    Go to the creative library
                  </Link>
                }
              />
            ) : (
              <CreativePicker
                creatives={creatives}
                value={draft.creativeId}
                onChange={(id) => set("creativeId", id)}
                error={dErr.creativeId}
              />
            )}
          </div>
        ) : null}

        {steps[step]!.id === "schedule" ? (
          <div className="mt-5 grid max-w-3xl gap-6">
            <div className="grid gap-5 sm:grid-cols-2">
              <Field label="First day" htmlFor="campaign-start" error={sErr.startDate} required>
                <Input
                  type="date"
                  value={draft.startDate}
                  onChange={(e) => set("startDate", e.target.value)}
                />
              </Field>
              <Field
                label="Last day"
                htmlFor="campaign-end"
                description="Up to 60 days after the first day."
                error={sErr.endDate}
                required
              >
                <Input
                  type="date"
                  value={draft.endDate}
                  onChange={(e) => set("endDate", e.target.value)}
                />
              </Field>
              {fixedWindow ? <p className="text-sm text-ink-muted">Fixed slot display hours: 09:00–21:00 IST.</p> : <>
              <Field label="Daily start time" htmlFor="campaign-from" required>
                <Input
                  type="time"
                  value={draft.fromTime}
                  onChange={(e) => set("fromTime", e.target.value)}
                />
              </Field>
              <Field label="Daily end time" htmlFor="campaign-to" error={sErr.time} required>
                <Input
                  type="time"
                  value={draft.toTime}
                  onChange={(e) => set("toTime", e.target.value)}
                />
              </Field>
              </>}
            </div>
            <WeekdayPicker
              selected={draft.weekdays}
              onChange={(w) => set("weekdays", w)}
              error={sErr.weekdays}
            />
          </div>
        ) : null}

        {steps[step]!.id === "review" ? (
          <div className="mt-5 max-w-3xl space-y-5">
            <dl className="divide-y divide-line border-y border-line text-base">
              {[
                ["Campaign name", draft.title.trim() || "—", 0],
                [
                  "Creative",
                  chosen ? (
                    <span className="inline-flex flex-wrap items-center gap-2">
                      {chosen.title} <StatusTag value={chosen.approval} />
                    </span>
                  ) : (
                    "—"
                  ),
                  0,
                ],
                [
                  "Dates",
                  validDates(draft.startDate, draft.endDate)
                    ? `${formatDate(draft.startDate)} to ${formatDate(draft.endDate)} (${dayCount(draft.startDate, draft.endDate)} days)`
                    : "—",
                  1,
                ],
                ["Daily hours", `${draft.fromTime} to ${draft.toTime}`, 1],
                [
                  "Days",
                  draft.weekdays.length === 7
                    ? "Every day"
                    : draft.weekdays.map((n) => dayNames[n]!.slice(0, 3)).join(", "),
                  1,
                ],
              ].map(([k, v, stepIndex]) => (
                <div
                  key={String(k)}
                  className="grid gap-1 py-3 sm:grid-cols-[10rem_1fr_auto] sm:items-center"
                >
                  <dt className="text-ink-muted">{k}</dt>
                  <dd className="text-ink">{v}</dd>
                  <dd>
                    <Button variant="link" onClick={() => go(Number(stepIndex))}>
                      Change<span className="sr-only"> {String(k).toLowerCase()}</span>
                    </Button>
                  </dd>
                </div>
              ))}
            </dl>
            {chosen && chosen.approval !== "approved" ? (
              <Alert tone="warning" title="This creative isn't approved yet">
                You can save the draft now. You can submit it for review once the creative is
                approved.
              </Alert>
            ) : null}
            {reviewNote}
          </div>
        ) : null}

        <div className="mt-8 flex flex-col-reverse gap-3 border-t border-line pt-5 sm:flex-row sm:items-center sm:justify-between">
          {step > 0 ? (
            <Button variant="outline" onClick={() => go(step - 1)}>
              Back to {steps[step - 1]!.label.toLowerCase()}
            </Button>
          ) : (
            <span />
          )}
          {steps[step]!.id === "review" ? (
            <div className="flex flex-col gap-3 sm:flex-row">{reviewActions}</div>
          ) : (
            <Button onClick={next} disabled={steps[step]!.id === "details" && !creativeOptional && !creatives.length}>
              Continue to {steps[step + 1]!.label.toLowerCase()}
            </Button>
          )}
        </div>
      </section>
    </div>
  );
}

export function CampaignEditor() {
  const router = useRouter(),
    { business, session } = useAuth();
  const creatives = useCollection<Creative>(
    business ? "/creatives?limit=100&businessId=" + business.id : null,
  );
  const [draft, setDraft] = React.useState<Draft>({
    title: "",
    creativeId: "",
    startDate: "",
    endDate: "",
    weekdays: [0, 1, 2, 3, 4, 5, 6],
    fromTime: "09:00",
    toTime: "21:00",
  });
  const [busy, setBusy] = React.useState(false),
    [error, setError] = React.useState("");

  async function submit() {
    if (!business || busy) return;
    const { title, creativeId, startDate: start, endDate: end, weekdays, fromTime, toTime } = draft;
    if (!validDates(start, end) || !weekdays.length || toTime <= fromTime) {
      setError("Choose a valid 1–60 day schedule and a valid time window.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const created = await api<Campaign>("/campaigns", {
        method: "POST",
        csrfToken: session.csrfToken,
        idempotencyKey: newIdempotencyKey(),
        body: {
          businessId: business.id,
          creativeId,
          title: title.trim(),
          startDate: start,
          endDate: end,
          weekdays,
          timeWindow: { start: fromTime, end: toTime },
        },
      });
      router.push("/advertiser/campaigns/" + created.id);
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(false);
    }
  }
  if (!business)
    return (
      <Notice kind="warning">
        Add a business in Profile and settings before creating campaigns.
      </Notice>
    );
  return (
    <CampaignFlow
      draft={draft}
      setDraft={setDraft}
      creatives={creatives.rows}
      creativesBusy={creatives.busy}
      creativesError={creatives.error}
      reviewNote={
        <>
          <p className="text-sm text-ink-muted">
            Saving creates a draft. Nothing is booked or charged, and you can come back to edit it
            from Campaigns. When it&apos;s ready, submit it for review from the draft.
          </p>
          {error ? <Notice kind="error">{error}</Notice> : null}
        </>
      }
      reviewActions={
        <Button onClick={() => void submit()} loading={busy}>
          Save campaign draft
        </Button>
      }
    />
  );
}

const toDraft = (c: Campaign): Draft => ({
  title: c.title,
  creativeId: c.creativeId ?? "",
  startDate: c.startDate,
  endDate: c.endDate,
  weekdays: c.weekdays,
  fromTime: c.timeWindow.start,
  toTime: c.timeWindow.end,
});

export function CampaignDetail({ id }: { id: string }) {
  const { session } = useAuth();
  const [row, setRow] = React.useState<Campaign | null>(null);
  const creatives = useCollection<Creative>(
    row ? "/creatives?limit=100&businessId=" + row.ownerBusinessId : null,
  );
  const [draft, setDraft] = React.useState<Draft>({
    title: "",
    creativeId: "",
    startDate: "",
    endDate: "",
    weekdays: [],
    fromTime: "",
    toTime: "",
  });
  const [loading, setLoading] = React.useState(true),
    [error, setError] = React.useState("");
  const [notice, setNotice] = React.useState(""),
    [busy, setBusy] = React.useState(false),
    [revision, setRevision] = React.useState(0);
  React.useEffect(() => {
    let live = true;
    void api<Campaign>("/campaigns/" + id)
      .then((c) => {
        if (live) {
          setRow(c);
          setDraft(toDraft(c));
        }
      })
      .catch((e) => {
        if (live) setError(message(e));
      })
      .finally(() => {
        if (live) setLoading(false);
      });
    return () => {
      live = false;
    };
  }, [id, revision]);
  const { title, creativeId, startDate, endDate, weekdays, fromTime, toTime } = draft;
  const dirty =
    !!row &&
    (title.trim() !== row.title ||
      creativeId !== (row.creativeId ?? "") ||
      startDate !== row.startDate ||
      endDate !== row.endDate ||
      fromTime !== row.timeWindow.start ||
      toTime !== row.timeWindow.end ||
      weekdays.join(",") !== row.weekdays.join(","));
  async function update() {
    if (!row || busy || !dirty) return;
    if (
      !title.trim() ||
      (!creativeId && row.status !== "draft") ||
      !weekdays.length ||
      !validDates(startDate, endDate) ||
      toTime <= fromTime
    ) {
      setError("Enter a valid title, creative and 1–60 day delivery schedule.");
      return;
    }
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await api("/campaigns/" + row.id, {
        method: "PATCH",
        csrfToken: session.csrfToken,
        body: {
          expectedRevision: row.revision,
          title: title.trim(),
          creativeId:creativeId||null,
          startDate,
          endDate,
          weekdays,
          timeWindow: { start: fromTime, end: toTime },
        },
      });
      setNotice("Draft saved.");
      setRevision((v) => v + 1);
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(false);
    }
  }
  async function submit() {
    if (!row || busy || dirty || !row.creativeId) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await api("/campaigns/" + row.id + "/submit", {
        method: "POST",
        body: {},
        csrfToken: session.csrfToken,
        idempotencyKey: newIdempotencyKey(),
      });
      setNotice(
        "Submitted for review. An BlinkMyAd admin will check it before anything is scheduled.",
      );
      setRevision((v) => v + 1);
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(false);
    }
  }
  if (loading) return <SkeletonList rows={4} label="Loading campaign" />;
  if (!row) return <Notice kind="error">{error || "This campaign couldn't be loaded."}</Notice>;
  const slotCheckout=Boolean(row.planning?.slotSelection);
  if(slotCheckout) return <SlotCampaignDetail key={row.id} row={row}
   onHoldChanged={()=>setRevision(v=>v+1)}/>;
  const editable = ["draft", "changes_requested"].includes(row.status);
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <StatusTag value={row.bmaReview?.stage==="processing"?"processing":row.bmaReview?.stage==="approved_waiting_for_screens"?"approved":row.bmaReview?.stage??row.status} />
          {row.bmaReview?.stage==="approved_waiting_for_screens"&&<span className="text-sm text-ink-muted">Waiting to run on screens</span>}
          <span className="text-sm text-ink-muted tabular-nums">Revision {row.revision}</span>
        </div>
        <Link
          className={buttonVariants({ variant: "outline", size: "sm" })}
          href="/advertiser/campaigns"
        >
          Back to campaigns
        </Link>
      </div>
      {row.reviewReason ? (
        <Alert tone="warning" title="Feedback from the reviewer">
          {row.reviewReason}
        </Alert>
      ) : null}
      {notice ? <Notice kind="success">{notice}</Notice> : null}
      {editable ? (
        <CampaignFlow
          draft={draft}
          setDraft={setDraft}
          creatives={creatives.rows}
          creativesBusy={creatives.busy}
          creativesError={creatives.error}
          initialStep="review"
          creativeOptional={row.status==="draft"}
          reviewNote={
            <>
              <p className="text-sm text-ink-muted">
                {dirty
                  ? "You have unsaved changes. Save them before submitting."
                  : "Submitting sends the campaign to a BlinkMyAd admin. You can't edit it while it is in review."}
              </p>
              {error ? <Notice kind="error">{error}</Notice> : null}
            </>
          }
          reviewActions={
            <>
              {dirty ? (
                <Button variant="outline" disabled={busy} onClick={() => void update()}>
                  Save draft changes
                </Button>
              ) : null}
<Button
                disabled={busy || dirty || !row.creativeId}
                loading={busy && !dirty}
                onClick={() => void submit()}
              >
                Submit for review
              </Button>
            </>
          }
        />
      ) : (
        <Panel title={row.title}>
          {error ? <Notice kind="error">{error}</Notice> : null}
          <dl className="divide-y divide-line border-y border-line">
            {[
              ["Dates", `${formatDate(row.startDate)} to ${formatDate(row.endDate)}`],
              ["Daily hours", `${row.timeWindow.start} to ${row.timeWindow.end}`],
              ["Days", row.weekdays.map((n) => dayNames[n]!.slice(0, 3)).join(", ")],
            ].map(([k, v]) => (
              <div key={k} className="grid gap-1 py-3 sm:grid-cols-[10rem_1fr]">
                <dt className="text-ink-muted">{k}</dt>
                <dd className="text-ink tabular-nums">{v}</dd>
              </div>
            ))}
          </dl>
        </Panel>
      )}
      {!row.creativeId?<Notice>Add and save an approved creative before checkout or review.</Notice>:<CampaignCheckout key={row.id+":"+row.revision+":"+row.status} campaign={row}/>}
      {row.status==="approved"&&<CampaignReport key={row.id} campaignId={row.id}/>}
    </div>
  );
}

function SlotCampaignDetail({row,onHoldChanged}:{row:Campaign;onHoldChanged:()=>void}){
 const isDraft=row.status==="draft"&&!row.bmaReview;
 const hasCreative=Boolean(row.creativeId||row.planning?.pendingMediaAssetId);
 const status=row.bmaReview?.stage==="processing"?"processing":row.bmaReview?.stage==="approved_waiting_for_screens"?"approved":row.bmaReview?.stage??row.status;
 const editHref="/advertiser/create-campaign?draft="+encodeURIComponent(row.id);
 const anchor=React.useRef<HTMLDivElement>(null);
 React.useEffect(()=>{
  if(window.location.hash==="#campaign-checkout")anchor.current?.scrollIntoView({block:"start"});
 },[]);
 return <div className="space-y-6">
  <div className="flex flex-wrap items-center justify-between gap-3">
   <div className="flex flex-wrap items-center gap-3"><StatusTag value={status}/><span className="text-sm text-ink-muted">Revision {row.revision}</span></div>
   <Link className={buttonVariants({variant:"outline",size:"sm"})} href="/advertiser/campaigns">Back to campaigns</Link>
  </div>
  <Panel title={row.title} description={isDraft?"Saved draft. No BMA is on hold and nothing has been sent for admin review.":
   status==="processing"?"The BMA hold is in place. The campaign is awaiting admin review.":status==="approved"?"The plan is approved. It isn’t running on screens yet.":undefined}
   action={isDraft?<div className="flex flex-wrap gap-2">
    <Link className={buttonVariants({variant:"outline",size:"sm"})} href={editHref}>Edit draft</Link>
    {hasCreative?<a className={buttonVariants({variant:"primary",size:"sm"})} href="#campaign-checkout">Continue to BMA checkout</a>:
     <Link className={buttonVariants({variant:"primary",size:"sm"})} href={editHref+"#campaign-creative"}>Add creative for checkout</Link>}
   </div>:undefined}>
   <dl className="grid gap-3 border-t border-line pt-4 text-sm sm:grid-cols-3">
    <div><dt className="text-ink-muted">Format</dt><dd className="font-semibold">Bike Bag · {row.planning?.slotDurationSeconds}s</dd></div>
    <div><dt className="text-ink-muted">Dates</dt><dd className="font-semibold">{formatDate(row.startDate)} to {formatDate(row.endDate)}</dd></div>
    <div><dt className="text-ink-muted">Creative</dt><dd className="font-semibold">{row.creativeId?"Attached":row.planning?.pendingMediaAssetId?"Private upload attached":"Not added"}</dd></div>
    {row.planning?.qrDestinationUrl&&<div className="min-w-0 sm:col-span-3"><dt className="text-ink-muted">QR destination</dt><dd className="break-all font-semibold">{row.planning.qrDestinationUrl}</dd></div>}
   </dl>
  </Panel>
  {isDraft&&!hasCreative?
   <Panel title="BMA checkout" description="Add a creative to this draft before you can place a BMA hold.">
    <Link className={buttonVariants({variant:"outline",size:"sm"})} href={editHref+"#campaign-creative"}>Choose or upload creative</Link>
   </Panel>:
   <div ref={anchor}><SlotHoldCheckout key={row.id+":"+row.revision} campaignId={row.id} onHoldPlaced={onHoldChanged} onHoldReleased={onHoldChanged}/></div>}
 </div>;
}

/* ------------------------------------------------------------------ */
/* Creative library                                                    */
/* ------------------------------------------------------------------ */

type UnsubmittedAsset=UploadAsset&{mimeType:string;uploadedAt:string|null};
const options = ["bike_rear","car_interior","auto_rear","auto_side","car_rear","helmet"] as const;

export function CreativeLibrary() {
  const {business}=useAuth();
  return <CreativeLibraryWorkspace key={business?.id??"none"}/>;
}
function CreativeLibraryWorkspace() {
  const { business, session } = useAuth();
  const [query,setQuery]=React.useState("");
  const [filter,setFilter]=React.useState("");
  const [formatFilter,setFormatFilter]=React.useState("");
  const [view,setView]=React.useState<"grid"|"list">("grid");
  const [search,setSearch]=React.useState("");
  React.useEffect(()=>{const timer=setTimeout(()=>setQuery(search.trim()),250);return()=>clearTimeout(timer);},[search]);
  const list = useCollection<Creative>(
    business ? "/creatives?limit=12&businessId=" + business.id+(query?"&q="+encodeURIComponent(query):"")+(filter?"&approval="+filter:"")+(formatFilter?"&placement="+formatFilter:"") : null,
  );
  const unsubmitted=useCollection<UnsubmittedAsset>(business?"/creatives/assets?businessId="+business.id:null);
  const [resume,setResume]=React.useState<UnsubmittedAsset|null>(null);
  const [uploadVersion,setUploadVersion]=React.useState(0);
  const [notice,setNotice]=React.useState("");
  const refreshUnsubmitted=React.useEffectEvent(unsubmitted.refresh);
  const pending=unsubmitted.rows.some(a=>assetInProcessing(a.state));
  React.useEffect(()=>{
    if(!pending||!business)return;
    // The shared uploader also has a manual status check.
    const timer=window.setTimeout(()=>{if(document.visibilityState==="visible")refreshUnsubmitted();},15000);
    return()=>window.clearTimeout(timer);
  },[pending,business,unsubmitted.rows]);
  function onCreated(){
    setNotice("Creative sent for review. Once approved, it can be reused in Create Campaign.");
    setSearch("");setQuery("");setFilter("");setFormatFilter("");list.first();list.refresh();
    unsubmitted.refresh();setResume(null);setUploadVersion(v=>v+1);
  }
  return (
    <div className="space-y-5 bma-phase08">
      <section className="bma-media-hero"><div><span>BLINKMYAD / CREATIVE WORKSPACE</span><h2>Your campaign creative, ready to reuse.</h2><p>Upload once, follow its review, and pick it again when creating a campaign.</p></div><Image src="/images/blinkmyad/ad-formats/bike-bag-portrait.webp" width={768} height={256} alt="Illustrative bike-mounted screen"/></section>
      <div id="add-creative">
        <Panel title="Add a Bike Bag creative" description="Preview it on your device, upload privately, and send it for review after processing.">
          {!business?<Notice kind="warning">Add a business in Profile and settings before uploading creatives.</Notice>:
            <BuilderUpload key={resume?.id??"new-"+uploadVersion} businessId={business.id} csrfToken={session.csrfToken} placement="bike_rear" existingAsset={resume??undefined} onCreated={onCreated} onUploaded={unsubmitted.refresh}/>}
          {resume&&<Button variant="outline" onClick={()=>setResume(null)}>Start a new upload</Button>}
          {notice&&<Notice kind="success">{notice}</Notice>}
        </Panel>
      </div>
      {business&&<Panel title="Unsubmitted files" description="Return to recent private uploads after a reload. Ready files still need to be sent for review." action={<Button variant="outline" size="sm" onClick={unsubmitted.refresh}>Refresh uploads</Button>}>
        <CollectionNotice busy={unsubmitted.busy} error={unsubmitted.error} length={unsubmitted.rows.length} empty="No unsubmitted uploads."/>
        {unsubmitted.rows.length>0&&<ul className="grid gap-2">{unsubmitted.rows.map(a=><li key={a.id} className="flex flex-wrap items-center gap-3 rounded-md border border-line px-3 py-2 text-sm">
          <span>{a.mimeType==="video/mp4"?"Video upload":"Image upload"}{a.uploadedAt?" · "+formatDate(a.uploadedAt):""}</span><StatusTag value={a.state}/>
          {a.state==="rejected"?<small>This file failed processing. Upload a new export.</small>:<Link href="#add-creative" className={buttonVariants({variant:"outline",size:"sm"})} onClick={()=>{setNotice("");setResume(a);}}>Open upload</Link>}
        </li>)}</ul>}
      </Panel>}
      <Panel
        title="Your creatives"
        action={
          <Button variant="outline" size="sm" onClick={list.refresh}>
            Refresh list
          </Button>
        }
      >
        <CollectionNotice
          busy={list.busy}
          error={list.error}
          length={list.rows.length}
          empty={query||filter||formatFilter?"No creatives match these filters.":"No creatives yet. Upload your first one above."}
        />
        <div className="bma-media-filters"><input aria-label="Search creatives" placeholder="Search creative names" maxLength={100} value={search} onChange={e=>setSearch(e.target.value)}/><select aria-label="Creative approval" value={filter} onChange={e=>setFilter(e.target.value)}><option value="">All review states</option><option value="approved">Approved</option><option value="pending">Pending</option><option value="under_review">In review</option><option value="rejected">Rejected</option></select><select aria-label="Creative placement" value={formatFilter} onChange={e=>setFormatFilter(e.target.value)}><option value="">All formats</option>{options.map(x=><option key={x} value={x}>{placementLabel(x)}</option>)}</select><div role="group" aria-label="Creative view" className="bma-media-view">{(["grid","list"] as const).map(v=><button key={v} type="button" aria-pressed={view===v} onClick={()=>setView(v)}>{v==="grid"?"Grid":"List"}</button>)}</div></div>
        {list.rows.length ? <div className={"bma-media-cards "+(view==="list"?"bma-media-list":"")}>{list.rows.map(c=>{
         const art=c.placement==="bike_rear"?"bike-bag-portrait":c.placement==="car_interior"?"car-interior":null;
         return <article key={c.id} className="bma-media-card"><div className="bma-media-art">{art?<Image src={"/images/blinkmyad/ad-formats/"+art+".webp"} alt="Placement illustration" width={768} height={256}/>:<ImageUp size={28}/>}<span>Format illustration</span></div><div className="bma-media-card-body"><div><h3>{c.title}</h3><StatusTag value={c.approval}/></div><p>{placementLabel(c.placement)} · {formatDate(c.createdAt)}</p>{c.media&&<p>{c.media.processedMimeType??"Media"}{c.media.width&&c.media.height?" · "+c.media.width+" × "+c.media.height:""}{c.media.durationMs?" · "+(c.media.durationMs/1000).toFixed(1)+"s":""}</p>}{c.reviewReason&&<p className="bma-media-feedback">Reviewer feedback: {c.reviewReason}</p>}{c.approval==="approved"&&c.placement==="bike_rear"&&c.media?.state==="ready"&&c.media.processedMimeType==="video/mp4"&&c.media.displayAspectVerified&&!!c.media.width&&!!c.media.height&&c.media.width*16===c.media.height*9?<Link className={buttonVariants({variant:"outline",size:"sm"})} href={"/advertiser/create-campaign?creative="+encodeURIComponent(c.id)+"#campaign-creative"}>Use in campaign <ArrowUpRight size={14} aria-hidden /></Link>:<p>{c.approval==="rejected"?"Upload a revised creative to send it for review.":c.placement!=="bike_rear"?"Saved for reference. This format is not available for new campaigns.":c.approval==="approved"?"Saved for reference. Upload a verified vertical 9:16 MP4 for a new Bike Bag campaign.":"Campaign submission requires creative approval."}</p>}</div></article>;
        })}</div>:null}
        <Pagination hasPrevious={list.hasPrevious} busy={list.busy} next={list.next} more={list.more} first={list.first}/>
      </Panel>
    </div>
  );
}
