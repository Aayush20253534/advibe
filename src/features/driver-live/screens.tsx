"use client";
import {BmaAccountDetails} from "@/features/advertiser-live/bma-wallet";

import * as React from "react";
import Image from "next/image";
import Link from "next/link";
import { ArrowUpRight, BadgeCheck, Check, Clock3, MapPin, ShieldCheck } from "lucide-react";
import { api, newIdempotencyKey } from "@/services/api-client";
import { useApiPortal } from "@/features/live/api-portal";
import {
  Alert,
  Button,
  EmptyState,
  Field,
  Input,
  Metric,
  Select,
  SkeletonList,
  Textarea,
  buttonVariants,
} from "@/components/ui";
import { cn } from "@/lib/utils";
import {
  Block,
  DriverStatus,
  errorMessage,
  rupees,
  shortDate,
  useDriverResource,
  DriverPager,
  vehicleNames,
  type Application,
  type DriverProfile,
  type Earnings,
  type Maintenance,
  type Notification,
  type Settlement,
  type Ticket,
  type Vehicle,
} from "./common";

/* ------------------------------------------------------------------ */
/* Today                                                               */
/* ------------------------------------------------------------------ */

const journey = ["Apply", "Verification", "Screen installed", "Ad assignments"] as const;

function journeyStage(app: Application | null): { index: number; note: string } {
  if (!app) return { index: 0, note: "Start your application to become a driver partner." };
  if (app.state === "draft")
    return { index: 0, note: `Application in progress: ${app.completedStep} of 5 steps done.` };
  if (app.state === "submitted" || app.state === "under_review")
    return { index: 1, note: "Your application is with BlinkMyAd for review." };
  if (app.state === "changes_requested")
    return { index: 1, note: "BlinkMyAd asked for changes to your application." };
  if (app.state === "rejected") return { index: 1, note: "Your application wasn't approved." };
  return {
    index: 2,
    note: "Approved. BlinkMyAd will contact you to arrange the screen installation.",
  };
}

/** The driver's status line: the route-line motif from the homepage. */
function JourneyLine({ index }: { index: number }) {
  return (
    <ol className="grid grid-cols-4" aria-label="Your progress">
      {journey.map((label, i) => {
        const done = i < index;
        const current = i === index;
        return (
          <li key={label} className="relative" aria-current={current ? "step" : undefined}>
            {i < journey.length - 1 ? (
              <span
                aria-hidden
                className={cn(
                  "absolute top-[11px] right-0 left-6 h-0.5",
                  done ? "bg-signal" : "bg-line",
                )}
              />
            ) : null}
            <span
              aria-hidden
              className={cn(
                "relative grid size-6 place-items-center rounded-full border-2",
                done && "border-signal bg-signal text-white",
                current && "border-signal bg-surface",
                !done && !current && "border-line bg-surface",
              )}
            >
              {done ? (
                <Check className="size-3.5" />
              ) : current ? (
                <span className="size-2 rounded-full bg-signal" />
              ) : null}
            </span>
            <span
              className={cn(
                "mt-2 block pr-1 text-sm",
                current ? "font-semibold text-ink" : "text-ink-muted",
              )}
            >
              {label}
              {done ? (
                <span className="sr-only"> (done)</span>
              ) : current ? (
                <span className="sr-only"> (current)</span>
              ) : null}
            </span>
          </li>
        );
      })}
    </ol>
  );
}

export function DriverToday() {
  const me = useDriverResource<DriverProfile>("/drivers/me", "one");
  const apps = useDriverResource<Application[]>("/drivers/applications");
  const earnings = useDriverResource<Earnings>("/drivers/me/earnings", "one");
  const ops=useDriverResource<{asOf:string;assignments:Array<{state:string;startsAt:string;endsAt:string}>;
    phoneAssignments?:Array<{status:"in_progress"|"played"|"unconfirmed"}>}>("/drivers/me/operations","one");
  const todayPlayback=earnings.data?.playback?.days.find(day=>day.day===earnings.data?.playback?.today);
  const livePhoneAds=ops.data?.phoneAssignments?.filter(item=>item.status==="in_progress").length??0;
  const checkedAt=Date.parse(ops.data?.asOf??"");
  const activeWindows=ops.data?.assignments?.filter(item=>item.state==="active"&&Date.parse(item.startsAt)<=checkedAt&&Date.parse(item.endsAt)>checkedAt).length??0;

  if (me.loading || apps.loading) return <SkeletonList rows={4} label="Loading your day" />;
  const app = apps.data?.[0] ?? null;
  const stage = journeyStage(app);
  const nextAction =
    !app || app.state === "draft"
      ? {
          href: "/driver/onboarding",
          label: app ? "Continue my application" : "Start my application",
        }
      : { href: "/driver/verification", label: "See verification details" };
  return (
    <div className="bma-driver-dashboard space-y-5">
      <section className="bma-driver-dashboard-hero" aria-label="Driver partner overview">
        <div className="bma-driver-dashboard-art" aria-hidden="true">
          <Image src="/images/hero/driver-screen-portrait-bike.webp" alt="" fill priority unoptimized
           sizes="(max-width:700px) 100vw, 60vw" />
        </div>
        <div className="bma-driver-dashboard-copy">
          <p className="bma-driver-eyebrow"><span aria-hidden="true" /> DRIVER PARTNER WORKSPACE</p>
          <h2>Drive your routes.<br /><span>Stay on track.</span></h2>
          <p>Manage your application, verification and vehicle details. See confirmed assignments and recorded earnings as they become available.</p>
          <div className="bma-driver-dashboard-actions">
            <Link href={nextAction.href} className="bma-driver-dashboard-primary">{nextAction.label} <ArrowUpRight aria-hidden="true" /></Link>
            <Link href="/driver/vehicle" className="bma-driver-dashboard-secondary">My vehicles</Link>
          </div>
          <div className="bma-driver-dashboard-proof">
            <span><MapPin aria-hidden="true" /> city pilot</span>
            <span><BadgeCheck aria-hidden="true" /> Verified partners</span>
            <span><ShieldCheck aria-hidden="true" /> Reviewed assignments</span>
          </div>
        </div>
      </section>
      {me.error || apps.error ? <Alert tone="danger">{me.error || apps.error}</Alert> : null}
      <p className="bma-driver-greeting text-lg text-ink">
        Hello{me.data?.displayName ? `, ${me.data.displayName}` : ""}.
      </p>
      <Block title="Your status">
        <JourneyLine index={stage.index} />
        <p className="mt-4 text-base text-ink">{stage.note}</p>
        <Link
          href={nextAction.href}
          className={cn(buttonVariants({ size: "lg" }), "mt-4 w-full sm:w-auto")}
        >
          {nextAction.label}
        </Link>
      </Block>
      <Block title="Today's assignments" action={<Link href="/driver/assigned-ads" className={buttonVariants({variant:"outline"})}>View assigned ads</Link>}>
        <p className="flex items-start gap-2 text-base text-ink-muted">
          <Clock3 className="mt-1 size-4 shrink-0" aria-hidden />
          {ops.error?"Couldn’t load assignments.":ops.loading?"Checking assigned ads…":
           livePhoneAds+activeWindows>0?String(livePhoneAds+activeWindows)+" active now.":"No active assignment right now."}
        </p>
      </Block>
      <Block
        title="Earnings"
        action={
          <Link href="/driver/earnings" className={buttonVariants({ variant: "outline" })}>
            See earnings
          </Link>
        }
      >
        {earnings.error ? (
          <Alert tone="danger">{earnings.error}</Alert>
        ) : (
          <div className="grid grid-cols-2 gap-3">
            <Metric
              label="Today's playback earnings"
              value={todayPlayback ? rupees(todayPlayback.amountPaise) : "—"}
            />
            <Metric
              label="Available for payout"
              value={earnings.data ? rupees(earnings.data.availablePaise) : "…"}
            />
          </div>
        )}
      </Block>
      <Block title="Screen Portal">
        <p className="mb-3 text-sm text-ink-muted">Open the phone player on the paired display. On Android, you can install it from Chrome and keep it open during playback.</p>
        <div className="flex flex-wrap gap-2">
          <Link href="/screen#install-screen-app" className={buttonVariants({variant:"outline"})}>Install Screen App</Link>
          <Link href="/screen" className={buttonVariants({variant:"outline"})}>Open Screen Portal <ArrowUpRight aria-hidden="true" className="size-4"/></Link>
        </div>
      </Block>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Verification                                                        */
/* ------------------------------------------------------------------ */

type Document = { id: string; kind: string; status: string; uploadedAt: string | null };
const documentNames: Record<string, string> = {
  licence: "Driving licence",
  registration: "Vehicle registration (RC)",
  insurance: "Vehicle insurance",
  pan: "PAN card",
  other: "Other document",
};

function CheckRow({
  done,
  title,
  children,
}: {
  done: boolean | null;
  title: string;
  children: React.ReactNode;
}) {
  return (
    <li className="flex gap-3 py-3">
      <span
        aria-hidden
        className={cn(
          "mt-0.5 grid size-6 shrink-0 place-items-center rounded-full border-2",
          done ? "border-success-fg bg-success-fg text-white" : "border-line",
        )}
      >
        {done ? <Check className="size-3.5" /> : null}
      </span>
      <div className="min-w-0 flex-1">
        <p className="font-medium text-ink">
          {title}
          <span className="sr-only">{done ? " (done)" : " (not done)"}</span>
        </p>
        <div className="mt-0.5 text-sm text-ink-muted">{children}</div>
      </div>
    </li>
  );
}

const requiredDriverDocs=["licence","registration","insurance","pan"] as const;
type DriverDocKind=typeof requiredDriverDocs[number];
type UploadIntent={assetId:string;uploadUrl:string;uploadMethod?:"PUT"|"POST";requiredHeaders:Record<string,string>};
function DriverPrivateUploads({app,docs,onUploaded}:{app:Application;docs:Document[];onUploaded:()=>void}){
 const {session}=useApiPortal();
 const [busy,setBusy]=React.useState<DriverDocKind|null>(null);
 const [feedback,setFeedback]=React.useState<{error:boolean;text:string}|null>(null);
 async function upload(kind:DriverDocKind,file:File){
  if(busy)return;
  setFeedback(null);
  if(!["application/pdf","image/jpeg","image/png"].includes(file.type)||file.size<1||file.size>10*1024*1024){
   setFeedback({error:true,text:"Choose a PDF, JPEG or PNG up to 10 MB."});return;
  }
  setBusy(kind);
  try{
   const intent=await api<UploadIntent>("/drivers/documents/upload-intents",{
    method:"POST",csrfToken:session.csrfToken,idempotencyKey:newIdempotencyKey(),
    body:{applicationId:app.id,kind,contentType:file.type,sizeBytes:file.size},
   });
   const target=new URL(intent.uploadUrl);
   if(target.protocol!=="https:"||target.username||target.password||intent.uploadMethod==="POST")throw Error("Private storage is not ready.");
   const uploaded=await fetch(target,{method:"PUT",body:file,headers:intent.requiredHeaders,credentials:"omit",redirect:"error",
    referrerPolicy:"no-referrer",signal:AbortSignal.timeout(60_000)});
   if(!uploaded.ok)throw Error("The file could not be uploaded. Try again.");
   await api("/drivers/documents/"+encodeURIComponent(intent.assetId)+"/complete",{method:"POST",csrfToken:session.csrfToken,body:{}});
   setFeedback({error:false,text:"Document received. It will be scanned and reviewed before approval."});onUploaded();
  }catch(error){setFeedback({error:true,text:errorMessage(error)});}
  finally{setBusy(null);}
 }
 const canUpload=app.state==="submitted"||app.state==="changes_requested";
 return <Block title="Private document upload">
  <p className="text-sm text-ink-muted">Upload only the requested documents. Your driving licence is the identity proof for this flow. Don’t upload Aadhaar or bank details here.</p>
  {feedback&&<p role={feedback.error?"alert":"status"} className="mt-3 text-sm">{feedback.text}</p>}
  <ul className="mt-3 divide-y divide-line">{requiredDriverDocs.map(kind=>{
   const records=docs.filter(d=>d.kind===kind);
   const current=records.find(d=>d.status==="verified")??records.find(d=>d.status!=="pending_upload");
   const awaiting=current?.status==="uploaded"||current?.status==="scan_clean";
   const available=canUpload&&current?.status!=="verified"&&!awaiting;
   return <li key={kind} className="flex flex-wrap items-center justify-between gap-2 py-3">
    <div className="font-semibold">{documentNames[kind]} {current&&<DriverStatus value={current.status}/>}</div>
    {available&&<label className="cursor-pointer rounded-md border border-line px-3 py-2 text-sm font-semibold focus-within:outline-2 focus-within:outline-signal">
     {busy===kind?"Uploading…":current?"Replace document":"Upload"}
     <input className="sr-only" type="file" aria-label={"Upload "+documentNames[kind]} accept="application/pdf,image/jpeg,image/png" disabled={busy!==null}
      onChange={event=>{const file=event.currentTarget.files?.[0];event.currentTarget.value="";if(file)void upload(kind,file);}}/>
    </label>}
   </li>;
  })}</ul>
  {!canUpload&&app.state!=="approved"&&<p className="text-sm text-ink-muted">Submit your application before uploading documents.</p>}
 </Block>;
}
export function DriverVerification() {
  const {session}=useApiPortal();
  const required=session.driverOnboardingRequired===true;
  const bank=useDriverResource<Array<{status:string;verifiedAt:string|null}>>(required?"/drivers/me/beneficiaries":null);
  const apps = useDriverResource<Application[]>("/drivers/applications");
  const vehicles = useDriverResource<Vehicle[]>("/drivers/me/vehicles");
  const app = apps.data?.[0] ?? null;
  const docs = useDriverResource<Document[]>(
    app ? "/drivers/applications/" + app.id + "/documents" : null,
  );
  if (apps.loading || vehicles.loading)
    return <SkeletonList rows={4} label="Loading verification" />;
  const vehicle =
    (vehicles.data ?? []).find((v) => v.id === app?.vehicleId) ?? vehicles.data?.[0] ?? null;
  const submitted = !!app && app.state !== "draft";
  return (
    <div className="max-w-2xl space-y-4">
      {apps.error ? <Alert tone="danger">{apps.error}</Alert> : null}
      <Block
        title="Verification checklist"
        action={app ? <DriverStatus value={app.state} /> : undefined}
      >
        <ul className="divide-y divide-line">
          <CheckRow done={!!app && app.completedStep >= 3} title="Application details">
            {app ? `${app.completedStep} of 5 steps complete.` : "Not started."}{" "}
            <Link
              href="/driver/onboarding"
              className="font-semibold text-signal underline underline-offset-4"
            >
              {app ? "Open my application" : "Start my application"}
            </Link>
          </CheckRow>
          <CheckRow done={vehicle?.verification === "approved"} title="Vehicle checked">
            {vehicle ? (
              <span className="inline-flex flex-wrap items-center gap-2">
                {vehicleNames[vehicle.type]}, {vehicle.model}{" "}
                <DriverStatus value={vehicle.verification} />
              </span>
            ) : (
              "No vehicle added yet."
            )}
          </CheckRow>
          <CheckRow
            done={(required?requiredDriverDocs:["licence","registration","insurance"]).every(kind=>(docs.data??[]).some(d=>d.kind===kind&&d.status==="verified"))}
            title="Identity and vehicle documents"
          >
            {docs.data && docs.data.length ? (
              <ul className="mt-1 space-y-1">
                {docs.data.map((d) => (
                  <li key={d.id} className="flex flex-wrap items-center gap-2">
                    {documentNames[d.kind] ?? d.kind} <DriverStatus value={d.status} />
                  </li>
                ))}
              </ul>
            ) : (
              required?"No documents received yet. Use the private upload section after submitting your application."
                :"Private driver document uploads are not enabled yet."
            )}
          </CheckRow>
          <CheckRow done={submitted} title="Application submitted">
            {submitted
              ? `Submitted ${shortDate(app?.submittedAt)}.`
              : "Available once the partner agreement is published."}
          </CheckRow>
          <CheckRow done={app?.state === "approved"} title="Approved by BlinkMyAd">
            {app?.state === "approved"
              ? "You're approved."
              : "An BlinkMyAd admin reviews every application."}
          </CheckRow>
        </ul>
      </Block>
      {required&&app&&<DriverPrivateUploads key={app.id} app={app} docs={docs.data??[]} onUploaded={docs.reload}/>}
      {required&&<Block title="Bank verification for payouts">
       <p className="text-sm text-ink-muted">{bank.loading?"Checking bank verification…":bank.error?"Bank verification status is unavailable.":
        bank.data?.some(record=>record.status==="verified"&&record.verifiedAt)
         ?"A payout bank account has been verified by the payment provider."
         :"No verified bank account yet. Payouts stay unavailable until provider-based bank verification is ready."}</p>
       <p className="mt-2 text-sm text-ink-muted">Do not share bank numbers, OTPs or documents by chat or email.</p>
      </Block>}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Vehicle                                                             */
/* ------------------------------------------------------------------ */

export function DriverVehicles() {
  const { session } = useApiPortal();
  const list = useDriverResource<Vehicle[]>("/drivers/me/vehicles");
  const [type, setType] = React.useState<Vehicle["type"]>("auto");
  const [model, setModel] = React.useState("");
  const [year, setYear] = React.useState("");
  const [touched, setTouched] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState("");
  const [notice, setNotice] = React.useState("");
  const maxYear = new Date().getFullYear() + 1;
  const yearNumber = Number(year);
  const modelError = touched && !model.trim() ? "Enter the make and model." : undefined;
  const yearError =
    touched && !(Number.isInteger(yearNumber) && yearNumber >= 1990 && yearNumber <= maxYear)
      ? `Enter a year between 1990 and ${maxYear}.`
      : undefined;
  async function add(e: React.FormEvent) {
    e.preventDefault();
    setTouched(true);
    if (
      !model.trim() ||
      !(Number.isInteger(yearNumber) && yearNumber >= 1990 && yearNumber <= maxYear)
    )
      return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await api("/drivers/me/vehicles", {
        method: "POST",
        csrfToken: session.csrfToken,
        idempotencyKey: newIdempotencyKey(),
        body: { type, model: model.trim(), year: yearNumber },
      });
      setModel("");
      setYear("");
      setTouched(false);
      setNotice("Vehicle added. BlinkMyAd checks it as part of your application.");
      list.reload();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="max-w-2xl space-y-4">
      <Block title="Your vehicles">
        {list.loading ? <SkeletonList rows={2} label="Loading vehicles" /> : null}
        {list.error ? <Alert tone="danger">{list.error}</Alert> : null}
        {list.data && list.data.length === 0 ? (
          <p className="text-base text-ink-muted">
            No vehicles yet. Add the one you&apos;ll carry the screen on.
          </p>
        ) : null}
        <ul className="divide-y divide-line">
          {(list.data ?? []).map((v) => (
            <li key={v.id} className="flex flex-wrap items-center justify-between gap-2 py-3">
              <div>
                <p className="font-medium text-ink">
                  {vehicleNames[v.type]}, {v.model}
                </p>
                <p className="text-sm text-ink-muted tabular-nums">{v.year}</p>
              </div>
              <DriverStatus value={v.verification} />
            </li>
          ))}
        </ul>
        <DriverPager state={list}/>
      </Block>
      <Block title="Add a vehicle">
        <form onSubmit={(e) => void add(e)} noValidate className="space-y-5">
          <fieldset>
            <legend className="text-sm font-semibold text-ink">Vehicle type</legend>
            <div className="mt-2 grid grid-cols-3 gap-2">
              {(Object.keys(vehicleNames) as Vehicle["type"][]).map((t) => (
                <label
                  key={t}
                  className={cn(
                    "flex min-h-12 cursor-pointer items-center justify-center gap-2 rounded-lg border px-2 text-sm font-medium has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-signal",
                    type === t ? "border-signal bg-signal-soft text-ink" : "border-line text-ink",
                  )}
                >
                  <input
                    type="radio"
                    name="vehicle-type"
                    className="sr-only"
                    checked={type === t}
                    onChange={() => setType(t)}
                  />
                  {vehicleNames[t]}
                </label>
              ))}
            </div>
          </fieldset>
          <Field
            label="Make and model"
            htmlFor="vehicle-model"
            description="For example: Bajaj RE, Honda Activa, Maruti Dzire."
            error={modelError}
            required
          >
            <Input maxLength={100} value={model} onChange={(e) => setModel(e.target.value)} />
          </Field>
          <Field label="Year" htmlFor="vehicle-year" error={yearError} required>
            <Input
              inputMode="numeric"
              maxLength={4}
              value={year}
              onChange={(e) => setYear(e.target.value.replace(/\D/g, ""))}
            />
          </Field>
          <p className="text-sm text-ink-muted">
            Don&apos;t enter your number plate here. BlinkMyAd checks registration details separately.
          </p>
          {error ? <Alert tone="danger">{error}</Alert> : null}
          {notice ? <Alert tone="success">{notice}</Alert> : null}
          <Button type="submit" size="lg" className="w-full sm:w-auto" loading={busy}>
            Add vehicle
          </Button>
        </form>
      </Block>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Earnings and payouts (read-only)                                    */
/* ------------------------------------------------------------------ */

function airtimeLabel(ms:number){
  const seconds=Math.floor(ms/1000),hours=Math.floor(seconds/3600),minutes=Math.floor(seconds/60)%60;
  return [hours?hours+"h":null,minutes?minutes+"m":null,seconds%60+"s"].filter(Boolean).join(" ");
}

export function DriverEarnings() {
  const e = useDriverResource<Earnings>("/drivers/me/earnings", "one");
  if (e.loading) return <SkeletonList rows={3} label="Loading earnings" />;
  if (e.error) return <Alert tone="danger">{e.error}</Alert>;
  // Tolerate a partial response rather than crashing the page.
  const d = {
    ...{ earnedPaise: 0, paidPaise: 0, reservedPaise: 0, availablePaise: 0, entries: [] },
    ...(e.data ?? {}),
  } as Earnings;
  const entries = Array.isArray(d.entries) ? d.entries : [];
  const playback=d.playback;
  const today=playback?.days.find(day=>day.day===playback.today);
  const history=playback?.days.filter(day=>day.airtimeMs>0)??[];
  return (
    <div className="max-w-4xl space-y-4">
      <Block title="Playback earnings" action={<Button type="button" variant="outline" onClick={e.reload}>Refresh earnings</Button>}>
        {playback&&today?<>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <Metric label="Today’s playback earnings" value={rupees(today.amountPaise)} />
            <Metric label="Confirmed airtime today" value={airtimeLabel(today.airtimeMs)} />
            <Metric label="Last 30 days" value={rupees(playback.thirtyDayPaise)} />
          </div>
          <p className="my-3 text-sm text-ink-muted">{rupees(playback.fullDayPaise)} per screen for {playback.fullDayAirtimeMs/3_600_000} hours of confirmed ad playback per day. Shorter playback earns proportionally. Days follow IST. This is separate from approved payouts.</p>
          {history.length>0?<ul className="divide-y divide-line" aria-label="Daily playback earnings">
            {history.map(day=><li key={day.day} className="grid grid-cols-[1fr_auto] items-center gap-x-3 gap-y-1 py-3 sm:grid-cols-[1fr_1fr_auto]">
              <span className="font-semibold">{shortDate(day.day)}</span>
              <span className="order-last col-span-2 text-sm text-ink-muted sm:order-none sm:col-span-1">{airtimeLabel(day.airtimeMs)} · {day.screens} {day.screens===1?"screen":"screens"}</span>
              <strong className="tabular-nums">{rupees(day.amountPaise)}</strong>
            </li>)}
          </ul>:<p className="text-sm text-ink-muted">No confirmed ad playback in the last 30 days.</p>}
        </>:<p className="text-sm text-ink-muted">Playback earnings are unavailable right now. Try refreshing.</p>}
      </Block>
      <h2 className="text-lg font-semibold">Payout balance</h2>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Metric label="Available" value={rupees(d.availablePaise)} />
        <Metric label="Approved earnings" value={rupees(d.earnedPaise)} />
        <Metric label="Paid out" value={rupees(d.paidPaise)} />
        <Metric label="In a payout" value={rupees(d.reservedPaise)} />
      </div>
      <p className="text-sm text-ink-muted">
        Amounts are what BlinkMyAd has recorded for you. Available is total earned, minus paid out,
        minus amounts already in a payout.
      </p>
      <Block title="Earning entries">
        {entries.length === 0 ? (
          <p className="text-base text-ink-muted">
            No approved entries yet. Playback earnings appear above when delivery is confirmed.
          </p>
        ) : (
          <ul className="divide-y divide-line">
            {entries.map((x) => (
              <li key={x.id} className="flex items-center justify-between gap-3 py-3">
                <span className="text-ink-muted">{shortDate(x.createdAt)}</span>
                <span className="font-medium text-ink tabular-nums">{rupees(x.amountPaise)}</span>
              </li>
            ))}
          </ul>
        )}
      </Block>
    </div>
  );
}

export function DriverPayouts() {
  const s = useDriverResource<Settlement[]>("/drivers/me/settlements");
  if (s.loading) return <SkeletonList rows={3} label="Loading payouts" />;
  return (
    <div className="max-w-3xl space-y-4">
      {s.error ? <Alert tone="danger">{s.error}</Alert> : null}
      <Alert tone="info">
        This is a read-only settlement history. Ready and in-progress entries are not transfers.
        Only entries marked Paid are recorded as paid; this screen does not initiate a bank payout.
      </Alert>
      <Block title="Payout history">
        {s.data && s.data.length === 0 ? (
          <p className="text-base text-ink-muted">No payouts yet.</p>
        ) : (
          <ul className="divide-y divide-line">
            {(s.data ?? []).map((x) => (
              <li key={x.id} className="flex flex-wrap items-center justify-between gap-2 py-3">
                <div>
                  <p className="font-medium text-ink tabular-nums">{rupees(x.grossPaise)}</p>
                  <p className="text-sm text-ink-muted">
                    {shortDate(x.periodStart)} to {shortDate(x.periodEnd)}
                    {x.paidAt ? `, paid ${shortDate(x.paidAt)}` : ""}
                  </p>
                </div>
                <DriverStatus value={x.status} />
              </li>
            ))}
          </ul>
        )}
        <DriverPager state={s}/>
      </Block>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Maintenance, notifications, support                                 */
/* ------------------------------------------------------------------ */

export function DriverMaintenance() {
  const m = useDriverResource<Maintenance[]>("/maintenance");
  return (
    <div className="max-w-2xl space-y-4">
      <Block
        title="Screen problems"
        action={
          <Link href="/driver/support" className={buttonVariants({ variant: "outline" })}>
            Report a problem
          </Link>
        }
      >
        {m.loading ? <SkeletonList rows={2} label="Loading cases" /> : null}
        {m.error ? <Alert tone="danger">{m.error}</Alert> : null}
        {m.data && m.data.length === 0 ? (
          <p className="text-base text-ink-muted">
            No open cases. If your screen isn&apos;t working, report it from Support with the
            category &ldquo;Screen problem&rdquo;.
          </p>
        ) : null}
        <ul className="divide-y divide-line">
          {(m.data ?? []).map((x) => (
            <li key={x.id} className="py-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="font-medium text-ink">Opened {shortDate(x.openedAt)}</p>
                <DriverStatus value={x.state} />
              </div>
              {x.resolutionNote ? (
                <p className="mt-1 text-sm text-ink-muted">{x.resolutionNote}</p>
              ) : null}
            </li>
          ))}
        </ul>
        <DriverPager state={m}/>
      </Block>
    </div>
  );
}

export function DriverNotifications() {
  const { session } = useApiPortal();
  const n = useDriverResource<Notification[]>("/notifications");
  const [busy, setBusy] = React.useState("");
  const [error, setError] = React.useState("");
  async function markRead(id: string) {
    setBusy(id);
    setError("");
    try {
      await api("/notifications/" + id + "/read", {
        method: "POST",
        csrfToken: session.csrfToken,
        body: {},
      });
      n.reload();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy("");
    }
  }
  return (
    <div className="max-w-2xl space-y-4">
      {error ? <Alert tone="danger">{error}</Alert> : null}
      {n.loading ? <SkeletonList rows={3} label="Loading notifications" /> : null}
      {n.error ? <Alert tone="danger">{n.error}</Alert> : null}
      {n.data && n.data.length === 0 ? (
        <EmptyState
          title="No notifications"
          description="Updates about your application, screen and support tickets appear here."
        />
      ) : null}
      <ul className="space-y-3">
        {(n.data ?? []).map((x) => (
          <li
            key={x.id}
            className={cn(
              "rounded-lg border bg-surface p-4",
              x.readAt ? "border-line" : "border-signal",
            )}
          >
            <p className="font-semibold text-ink">
              {!x.readAt ? <span className="sr-only">Unread: </span> : null}
              {x.title}
            </p>
            <p className="mt-1 text-base text-ink-muted">{x.body}</p>
            <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
              <span className="text-sm text-ink-subtle">{shortDate(x.createdAt)}</span>
              {x.readAt ? (
                <span className="text-sm text-ink-muted">Read</span>
              ) : (
                <Button
                  variant="outline"
                  disabled={busy === x.id}
                  onClick={() => void markRead(x.id)}
                >
                  Mark as read
                </Button>
              )}
            </div>
          </li>
        ))}
      </ul>
      <DriverPager state={n}/>
    </div>
  );
}

export function DriverSupport() {
  const { session } = useApiPortal();
  const tickets = useDriverResource<Ticket[]>("/support/tickets");
  const [category, setCategory] = React.useState("GENERAL");
  const [screenId, setScreenId] = React.useState("");
  const [subject, setSubject] = React.useState("");
  const [description, setDescription] = React.useState("");
  const [touched, setTouched] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState("");
  const [notice, setNotice] = React.useState("");
  const [replyTo, setReplyTo] = React.useState<string | null>(null);
  const [reply, setReply] = React.useState("");
  const subjectError =
    touched && subject.trim().length < 5 ? "Write at least 5 characters." : undefined;
  const descriptionError =
    touched && description.trim().length < 12
      ? "Describe the problem in at least 12 characters."
      : undefined;
  const screenError =
    touched && category === "DEVICE" && !/^[0-9a-f-]{36}$/i.test(screenId)
      ? "Enter the screen ID shown on the label of your screen."
      : undefined;
  async function create(e: React.FormEvent) {
    e.preventDefault();
    setTouched(true);
    if (subject.trim().length < 5 || description.trim().length < 12) return;
    if (category === "DEVICE" && !/^[0-9a-f-]{36}$/i.test(screenId)) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await api("/support/tickets", {
        method: "POST",
        csrfToken: session.csrfToken,
        idempotencyKey: newIdempotencyKey(),
        body: { category, subject, description, ...(category === "DEVICE" ? { screenId } : {}) },
      });
      setSubject("");
      setDescription("");
      setScreenId("");
      setTouched(false);
      setNotice("Sent to support. You'll see replies in your notifications.");
      tickets.reload();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }
  async function respond(id: string) {
    if (!reply.trim()) return;
    setBusy(true);
    setError("");
    try {
      await api("/support/tickets/" + id + "/messages", {
        method: "POST",
        csrfToken: session.csrfToken,
        idempotencyKey: newIdempotencyKey(),
        body: { body: reply, visibility: "PUBLIC" },
      });
      setReply("");
      setReplyTo(null);
      setNotice("Reply sent.");
      tickets.reload();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="max-w-2xl space-y-4">
      <Block title="Contact support">
        <form onSubmit={(e) => void create(e)} noValidate className="space-y-5">
          <Field label="What is it about?" htmlFor="support-category">
            <Select value={category} onChange={(e) => setCategory(e.target.value)}>
              <option value="GENERAL">General question</option>
              <option value="DEVICE">Screen problem</option>
            </Select>
          </Field>
          {category === "DEVICE" ? (
            <Field
              label="Screen ID"
              htmlFor="support-screen"
              description="Printed on the label of your screen."
              error={screenError}
              required
            >
              <Input value={screenId} onChange={(e) => setScreenId(e.target.value.trim())} />
            </Field>
          ) : null}
          <Field label="Subject" htmlFor="support-subject" error={subjectError} required>
            <Input maxLength={160} value={subject} onChange={(e) => setSubject(e.target.value)} />
          </Field>
          <Field
            label="What happened?"
            htmlFor="support-description"
            error={descriptionError}
            required
          >
            <Textarea
              rows={4}
              maxLength={2000}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
          </Field>
          {error ? <Alert tone="danger">{error}</Alert> : null}
          {notice ? <Alert tone="success">{notice}</Alert> : null}
          <Button type="submit" size="lg" className="w-full sm:w-auto" loading={busy && !replyTo}>
            Send to support
          </Button>
        </form>
      </Block>
      <Block title="Your tickets">
        {tickets.loading ? <SkeletonList rows={2} label="Loading tickets" /> : null}
        {tickets.error ? <Alert tone="danger">{tickets.error}</Alert> : null}
        {tickets.data && tickets.data.length === 0 ? (
          <p className="text-base text-ink-muted">No tickets yet.</p>
        ) : null}
        <ul className="divide-y divide-line">
          {(tickets.data ?? []).map((t) => (
            <li key={t.id} className="py-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="font-medium text-ink">{t.subject}</p>
                <DriverStatus value={t.status} />
              </div>
              <p className="mt-1 text-sm text-ink-muted">{t.description}</p>
              {replyTo === t.id ? (
                <div className="mt-3 space-y-3">
                  <Field label="Your reply" htmlFor={"reply-" + t.id}>
                    <Textarea
                      rows={3}
                      maxLength={2000}
                      value={reply}
                      onChange={(e) => setReply(e.target.value)}
                    />
                  </Field>
                  <div className="flex flex-wrap gap-2">
                    <Button
                      loading={busy}
                      disabled={!reply.trim()}
                      onClick={() => void respond(t.id)}
                    >
                      Send reply
                    </Button>
                    <Button variant="ghost" onClick={() => setReplyTo(null)}>
                      Cancel
                    </Button>
                  </div>
                </div>
              ) : (
                <Button
                  variant="outline"
                  className="mt-2"
                  onClick={() => {
                    setReplyTo(t.id);
                    setReply("");
                  }}
                >
                  Reply<span className="sr-only"> to {t.subject}</span>
                </Button>
              )}
            </li>
          ))}
        </ul>
        <DriverPager state={tickets}/>
      </Block>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Profile                                                             */
/* ------------------------------------------------------------------ */

export function DriverProfileScreen() {
  const {session}=useApiPortal();
  const me = useDriverResource<DriverProfile>("/drivers/me", "one");
  if (me.loading) return <SkeletonList rows={3} label="Loading profile" />;
  if (me.error) return <Alert tone="danger">{me.error}</Alert>;
  const p = me.data!;
  return (
    <div className="max-w-2xl space-y-4">
      <Block title="Your details">
        <dl className="divide-y divide-line">
          {[
            ["Name", p.displayName],
            ["Email", p.email],
            ["City", p.city ?? "Not set"],
            ["Account", <DriverStatus key="s" value={p.status} />],
          ].map(([k, v]) => (
            <div key={String(k)} className="grid gap-1 py-3 sm:grid-cols-[8rem_1fr]">
              <dt className="text-ink-muted">{k}</dt>
              <dd className="break-words text-ink">{v}</dd>
            </div>
          ))}
        </dl>
      </Block>
      <BmaAccountDetails csrfToken={session.csrfToken} driver/>
      <p className="text-sm text-ink-muted">
        To change your name or email, contact support. Your vehicles and documents are under{" "}
        <Link
          href="/driver/vehicle"
          className="font-semibold text-signal underline underline-offset-4"
        >
          Vehicle and screen
        </Link>{" "}
        and{" "}
        <Link
          href="/driver/verification"
          className="font-semibold text-signal underline underline-offset-4"
        >
          Verification status
        </Link>
        .
      </p>
    </div>
  );
}
