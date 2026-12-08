"use client";

import * as React from "react";
import Link from "next/link";
import Image from "next/image";
import {DriverOnboardingPreview} from "./onboarding-preview";
import {useBmaWallet} from "@/features/advertiser-live/bma-wallet";
import {IndiaRegionOptions} from "@/features/advertiser-live/region-options";
import { Check, Lock } from "lucide-react";
import { ApiError, api, newIdempotencyKey } from "@/services/api-client";
import { useApiPortal } from "@/features/live/api-portal";
import { Alert, Button, Field, Input, SkeletonList, buttonVariants } from "@/components/ui";
import { cn } from "@/lib/utils";
import {
  Block,
  DriverStatus,
  errorMessage,
  experienceNames,
  shortDate,
  useDriverResource,
  vehicleNames,
  type Application,
  type Vehicle,
} from "./common";

const stepTitles = [
  "Your city and experience",
  "Your vehicle",
  "Screen placement",
  "Partner agreement",
  "Final check and submit",
];

// Screen placements a driver can choose for each vehicle type (stored as the step 3 choice).
const screenOptions: Record<Vehicle["type"], string[]> = {
  bike: ["Bike bag screen", "Bike basket screen"],
  auto: ["Auto interior screen"],
  car: ["Car interior screen"],
};

function Choice({
  name,
  value,
  checked,
  onChange,
  label,
  hint,
}: {
  name: string;
  value: string;
  checked: boolean;
  onChange: () => void;
  label: string;
  hint?: React.ReactNode;
}) {
  return (
    <label
      className={cn(
        "flex min-h-12 cursor-pointer items-center gap-3 rounded-lg border px-4 py-3 has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-signal",
        checked ? "border-signal bg-signal-soft" : "border-line hover:bg-paper",
      )}
    >
      <input
        type="radio"
        name={name}
        value={value}
        checked={checked}
        onChange={onChange}
        className="size-5 shrink-0 accent-signal"
      />
      <span className="min-w-0 flex-1">
        <span className="block text-base font-medium text-ink">{label}</span>
        {hint ? <span className="block text-sm text-ink-muted">{hint}</span> : null}
      </span>
    </label>
  );
}

/**
 * Driver application on the live API. Agreement and submission are gated by
 * the current published policy and the driver’s recorded acceptance.
 */
export function DriverOnboarding() {
  const { session } = useApiPortal();
  const wallet=useBmaWallet();
  const needsAccountPlace=!(wallet?.hasCurrentId||/-(?:DRI|DVP|DRIVER)-[0-9]{6}$/.test(session.bmaAccountCode??""));
  const apps = useDriverResource<Application[]>("/drivers/applications");
  const vehicles = useDriverResource<Vehicle[]>("/drivers/me/vehicles");
  const [saved, setSaved] = React.useState<Application | null>(null);
  const [editing, setEditing] = React.useState<number | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState("");
  const [notice, setNotice] = React.useState("");

  const fromServer = apps.data?.[0] ?? null;
  const app =
    saved && fromServer && saved.id === fromServer.id && saved.version >= fromServer.version
      ? saved
      : saved && !fromServer
        ? saved
        : fromServer;

  const agreement=useDriverResource<{
    publication:{templateVersion:string;templateSha256:string;privacyVersion:string;agreementText:string;privacyText:string;internalTest?:boolean}|null;
    accepted:boolean;
  }>(app?.state==="draft"&&app.completedStep>=3?"/drivers/applications/"+app.id+"/agreement":null,"one");
  const publication=agreement.data?.publication;
  const consentKey=publication&&app?[app.id,publication.templateVersion,publication.templateSha256,publication.privacyVersion].join("|"):"";
  const [agreeVersion,setAgreeVersion]=React.useState(""),[privacyVersion,setPrivacyVersion]=React.useState("");
  const [confirmedReadiness,setConfirmedReadiness]=React.useState(false);
  const submitKey=React.useRef<{id:string;key:string}|null>(null);

  // Step form state, seeded from the application.
  const launchCities=useDriverResource<Array<{id:string;name:string;slug:string}>>("/drivers/onboarding-cities","one");
  const [citySelection,setCitySelection]=React.useState<{applicationId:string;city:string}|null>(null);
  const [accountState,setAccountState]=React.useState(""),[accountCity,setAccountCity]=React.useState("");
  const displayedCity=(citySelection&&citySelection.applicationId===app?.id?citySelection.city:app?.city)||launchCities.data?.[0]?.name||"";
  const cityKey=displayedCity.trim().normalize("NFKC").toLowerCase();
  const selectedCity=launchCities.data?.find(option=>option.name.normalize("NFKC").toLowerCase()===cityKey||option.slug===cityKey);
  const [experience, setExperience] = React.useState<Application["experience"]>(null);
  const [vehicleId, setVehicleId] = React.useState("");
  const [screenChoice, setScreenChoice] = React.useState("");
  const [touched, setTouched] = React.useState(false);
  const seededFor = React.useRef("");
  React.useEffect(() => {
    if (!app || seededFor.current === app.id + ":" + app.version) return;
    seededFor.current = app.id + ":" + app.version;
    const frame = window.requestAnimationFrame(() => {
      setExperience(app.experience);
      setVehicleId(app.vehicleId ?? "");
      setScreenChoice(app.screenChoice ?? "");
    });
    return () => window.cancelAnimationFrame(frame);
  }, [app]);

  async function start() {
    setBusy(true);
    setError("");
    try {
      const created = await api<Application>("/drivers/applications", {
        method: "POST",
        csrfToken: session.csrfToken,
        idempotencyKey: newIdempotencyKey(),
        body: {},
      });
      setSaved(created);
      apps.reload();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  async function saveStep(step: 1 | 2 | 3) {
    if (!app) return;
    setTouched(true);
    const usable = (vehicles.data ?? []).filter((v) => v.verification !== "rejected");
    const vehicle = usable.find((v) => v.id === vehicleId);
    let body: Record<string, unknown>;
    if (step === 1) {
      if (!selectedCity) {setError("Choose a launch city that is accepting applications.");return;}
      if (!experience) return;
      const needsPlace=needsAccountPlace;
      if(needsPlace&&(!accountState||!accountCity.trim())){setError("Select your home state or union territory and enter your city.");return;}
      body = { step: 1, expectedVersion: app.version, city:selectedCity.name, experience,
        ...(needsPlace?{accountPlace:{state:accountState,city:accountCity.trim()}}:{}) };
    } else if (step === 2) {
      if (!vehicle) return;
      body = {
        step: 2,
        expectedVersion: app.version,
        vehicleId: vehicle.id,
        vehicleCategory: vehicle.type,
      };
    } else {
      if (!app.vehicleCategory || !screenOptions[app.vehicleCategory]?.includes(screenChoice)) { setError("Select a supported placement concept for your vehicle."); return; }
      body = { step: 3, expectedVersion: app.version, screenChoice };
    }
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const updated = await api<Application>("/drivers/applications/" + app.id, {
        method: "PATCH",
        csrfToken: session.csrfToken,
        body,
      });
      setSaved(updated);
      if(step===1){setCitySelection(null);window.dispatchEvent(new Event("bma:wallet-updated"));}
      setEditing(null);
      setTouched(false);
      setNotice(stepTitles[step - 1] + " saved.");
    } catch (e) {
      if (e instanceof ApiError && e.code === "VERSION_CONFLICT") {
        setError(
          "Your application changed somewhere else. We've reloaded it; check it and save again.",
        );
        setSaved(null);
        apps.reload();
      } else setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  async function acceptAgreement(){
    if(!app||!publication||!consentKey||agreeVersion!==consentKey||privacyVersion!==consentKey||busy)return;
    setBusy(true);setError("");setNotice("");
    try{
      if(app.completedStep<4||app.agreementTemplateVersion!==publication.templateVersion){
        const updated=await api<Application>("/drivers/applications/"+app.id,{method:"PATCH",csrfToken:session.csrfToken,
          body:{step:4,expectedVersion:app.version,agreementTemplateVersion:publication.templateVersion}});
        setSaved(updated);
      }
      await api("/drivers/applications/"+app.id+"/accept-agreement",{method:"POST",csrfToken:session.csrfToken,
        body:{templateVersion:publication.templateVersion,templateSha256:publication.templateSha256,
          privacyVersion:publication.privacyVersion,acceptAgreement:true,privacyConsent:true}});
      setNotice(publication.internalTest?"Test terms confirmed. Review your details before sending the test.":"Agreement accepted. Review your application before submitting.");
      setEditing(null);agreement.reload();
    }catch(e){
      setError(errorMessage(e));apps.reload();agreement.reload();
    }finally{setBusy(false);}
  }

  async function submitApplication(){
    if(!app||!agreement.data?.accepted||!confirmedReadiness||busy)return;
    setBusy(true);setError("");setNotice("");
    try{
      if(app.completedStep<5||!app.confirmedReadiness){
        const updated=await api<Application>("/drivers/applications/"+app.id,{method:"PATCH",csrfToken:session.csrfToken,
          body:{step:5,expectedVersion:app.version,confirmedReadiness:true}});
        setSaved(updated);
      }
      if(submitKey.current?.id!==app.id)submitKey.current={id:app.id,key:newIdempotencyKey()};
      const submitted=await api<Application>("/drivers/applications/"+app.id+"/submit",{
        method:"POST",csrfToken:session.csrfToken,idempotencyKey:submitKey.current.key,body:{}});
      setSaved(submitted);setEditing(null);apps.reload();
    }catch(e){
      setError(errorMessage(e));apps.reload();agreement.reload();
    }finally{setBusy(false);}
  }

  if (apps.loading || vehicles.loading)
    return <SkeletonList rows={4} label="Loading your application" />;
  if (apps.error) return <Alert tone="danger">{apps.error}</Alert>;

  if (!app) {
    return (
      <div className="bma-driver-onboarding max-w-4xl space-y-4">
        <Block title="Apply to become a driver partner">
          <p className="text-base text-ink-muted">
            The application has five short steps: your city and experience, your vehicle, where the
            screen goes, the partner agreement and a final check. Your progress is saved after each
            step, so you can stop and come back.
          </p>
          {error ? (
            <Alert tone="danger" className="mt-4">
              {error}
            </Alert>
          ) : null}
          <Button
            size="lg"
            className="mt-5 w-full sm:w-auto"
            loading={busy}
            onClick={() => void start()}
          >
            Start my application
          </Button>
          {session.driverOnboardingRequired!==true&&<div className="mt-3"><DriverOnboardingPreview progressKey={session.userId} city="Not set" vehicle="Not set" placement="Not set"/></div>}
        </Block>
      </div>
    );
  }

  if (app.state !== "draft") {
    return (
      <div className="bma-driver-onboarding max-w-4xl space-y-4">
        <Block title="Your application" action={<DriverStatus value={app.state} />}>
          <p className="text-base text-ink">
            {app.state === "approved"
              ? "Your application is approved. BlinkMyAd will contact you to arrange the screen installation."
              : app.state === "rejected"
                ? "Your application wasn't approved. Contact support if you'd like to know more."
                : app.state === "changes_requested"
                  ? "BlinkMyAd asked for changes. Open verification to see your document status, or contact support."
                  : "Your application has been sent. Open verification to submit the requested documents and check your review status."}
          </p>
          <p className="mt-2 text-sm text-ink-muted">Submitted {shortDate(app.submittedAt)}</p>
          {notice&&<p role="status" className="mt-2 text-sm">{notice}</p>}
          {app.state==="changes_requested"&&<Button className="mt-4 mr-2" loading={busy} onClick={()=>void (async()=>{
           setBusy(true);
           try{
            await api("/drivers/applications/"+app.id+"/reopen",{method:"POST",csrfToken:session.csrfToken,body:{}});
            apps.reload();
           }catch(error){setNotice(errorMessage(error));}
           finally{setBusy(false);}
          })()}>Edit and resubmit</Button>}
          <Link
            href="/driver/verification"
            className={cn(buttonVariants({ variant: "outline" }), "mt-4")}
          >
            Open documents and verification
          </Link>
        </Block>
      </div>
    );
  }

  if(app.internalTestSubmittedAt&&publication?.internalTest){
    return <div className="bma-driver-onboarding max-w-4xl space-y-4">
      <Block title="Test onboarding submitted">
        <Alert tone="success">Your private test submission was saved.</Alert>
        <p className="mt-2 text-sm text-ink-muted">This was not sent for real Admin approval and did not activate a screen, campaign or payouts.</p>
        <DriverOnboardingPreview progressKey={session.userId} city={app.city??"Not set"} vehicle={app.vehicleCategory??"Not set"} placement={app.screenChoice??"Not set"}/>
        <Link href="/driver" className={cn(buttonVariants({variant:"outline"}),"mt-4")}>Back to Driver Portal</Link>
      </Block>
    </div>;
  }

  const current = app.completedStep>=3&&!agreement.data?.accepted?4:Math.min(app.completedStep + 1, 5);
  const active = editing ?? current;
  const usableVehicles = (vehicles.data ?? []).filter((v) => v.verification !== "rejected");
  const chosenVehicle = usableVehicles.find((v) => v.id === (vehicleId || app.vehicleId));
  const vehicleType = chosenVehicle?.type ?? app.vehicleCategory ?? null;

  function summary(step: number) {
    if (step === 1)
      return `${app!.city ?? "—"}, ${app!.experience ? experienceNames[app!.experience].toLowerCase() : "—"}`;
    if (step === 2) {
      const v = (vehicles.data ?? []).find((x) => x.id === app!.vehicleId);
      return v ? `${vehicleNames[v.type]}, ${v.model} (${v.year})` : (app!.vehicleCategory ?? "—");
    }
    if (step === 3) return app!.screenChoice ?? "—";
    return "";
  }

  return (
    <div className="bma-driver-onboarding max-w-4xl space-y-4">
      {notice ? <Alert tone="success">{notice}</Alert> : null}
      {error ? <Alert tone="danger">{error}</Alert> : null}
      <div className="bma-driver-onboard-intro"><div><small>DRIVING PARTNER · APPLICATION</small><h2>Build your partner profile</h2><p>{publication?.internalTest?"Private test: steps can be saved, but this application won’t enter the real review queue.":"Complete each step to prepare for review. Saved steps are retained."}</p></div><strong>{app.completedStep} / 5 steps</strong><progress max={5} value={app.completedStep} aria-label="Application progress"/></div>
      <ol className="space-y-3" aria-label="Application steps">
        {stepTitles.map((title, i) => {
          const step = i + 1;
          const done = step <= app.completedStep&&(step!==4||Boolean(agreement.data?.accepted));
          const locked = step===4?app.completedStep<3||!publication:step===5&&!agreement.data?.accepted;
          const isActive = step === active && !locked;
          return (
            <li
              key={title}
              aria-current={isActive ? "step" : undefined}
              className={cn(
                "rounded-lg border bg-surface p-4 sm:p-5",
                isActive ? "border-signal" : "border-line",
              )}
            >
              <div className="flex items-start gap-3">
                <span
                  aria-hidden
                  className={cn(
                    "grid size-8 shrink-0 place-items-center rounded-full border-2 text-sm font-semibold",
                    done && "border-signal bg-signal text-white",
                    isActive && !done && "border-signal text-signal",
                    !done && !isActive && "border-line text-ink-muted",
                  )}
                >
                  {done ? (
                    <Check className="size-4" />
                  ) : locked ? (
                    <Lock className="size-4" />
                  ) : (
                    step
                  )}
                </span>
                <div className="min-w-0 flex-1">
                  <h2 className="font-heading text-base font-semibold text-ink">
                    <span className="sr-only">Step {step}: </span>
                    {title}
                    <span className="sr-only">
                      {done ? " (done)" : locked ? " (not available yet)" : ""}
                    </span>
                  </h2>
                  {done && !isActive && step <= 3 ? (
                    <div className="mt-1 flex flex-wrap items-center gap-x-3 text-sm text-ink-muted">
                      <span>{summary(step)}</span>
                      <Button variant="link" className="min-h-11" onClick={() => setEditing(step)}>
                        Change<span className="sr-only"> {title.toLowerCase()}</span>
                      </Button>
                    </div>
                  ) : null}
                  {locked ? (
                    <p className="mt-1 text-sm text-ink-muted">
                      {step === 4
                        ? app.completedStep<3?"Finish your screen placement to continue.":
                          agreement.loading?"Checking the current agreement…":
                          agreement.error?"The agreement couldn’t be loaded.":"BlinkMyAd hasn’t published the partner agreement and privacy notice yet."
                        : "Accept the partner agreement first. Then you can review and submit."}
                    </p>
                  ) : null}
                </div>
              </div>

              {isActive && step === 1 ? (
                <div className="mt-4 space-y-5">
                  <Field
                    label="Launch city"
                    htmlFor="onboard-city"
                    error={touched&&!selectedCity?"Choose a city accepting applications.":undefined}
                    required
                  >
                    <select id="onboard-city" className="w-full min-w-0 rounded-lg border border-line bg-surface p-3 text-ink"
                      value={selectedCity?.name??displayedCity} onChange={e=>setCitySelection({applicationId:app.id,city:e.target.value})}
                      disabled={busy||launchCities.loading||!launchCities.data?.length}
                      aria-describedby="onboard-city-hint" required>
                      <option value="" disabled>Choose a launch city</option>
                      {!selectedCity&&displayedCity&&<option value={displayedCity} disabled>{displayedCity} (not accepting applications)</option>}
                      {launchCities.data?.map(option=><option key={option.id} value={option.name}>{option.name}</option>)}
                    </select>
                  </Field>
                  <p id="onboard-city-hint" className="text-sm text-ink-muted">{launchCities.loading?"Checking available launch cities…":
                    launchCities.error?"Launch cities could not be loaded.":launchCities.data?.length?
                      "Choose the city where you’ll drive. Your home city is recorded separately.":"No city is accepting driver applications yet."}</p>
                  {launchCities.error&&<Button type="button" variant="outline" onClick={launchCities.reload}>Retry launch cities</Button>}
                  {needsAccountPlace&&<div className="grid gap-3 sm:grid-cols-2">
                    <label className="grid gap-1 text-sm font-semibold">Home state or union territory
                     <select value={accountState} onChange={e=>setAccountState(e.target.value)} className="min-w-0 rounded-lg border border-line bg-surface p-2" required><IndiaRegionOptions/></select>
                    </label>
                    <label className="grid gap-1 text-sm font-semibold">Home city<Input value={accountCity} onChange={e=>setAccountCity(e.target.value)} maxLength={40} required /></label>
                    <p className="text-xs text-ink-muted sm:col-span-2">These appear on your shareable account ID. They do not change your pilot application city.</p>
                  </div>}
                  <fieldset>
                    <legend className="text-sm font-semibold text-ink">
                      How long have you driven for work?
                    </legend>
                    <div className="mt-2 grid gap-2">
                      {(Object.keys(experienceNames) as (keyof typeof experienceNames)[]).map(
                        (k) => (
                          <Choice
                            key={k}
                            name="experience"
                            value={k}
                            checked={experience === k}
                            onChange={() => setExperience(k)}
                            label={experienceNames[k]}
                          />
                        ),
                      )}
                    </div>
                    {touched && !experience ? (
                      <p className="mt-1.5 text-sm font-medium text-danger-fg">
                        Choose one option.
                      </p>
                    ) : null}
                  </fieldset>
                  <Button
                    size="lg"
                    className="w-full sm:w-auto"
                    loading={busy}
                    onClick={() => void saveStep(1)}
                  >
                    Save and continue
                  </Button>
                </div>
              ) : null}

              {isActive && step === 2 ? (
                <div className="mt-4 space-y-4">
                  {usableVehicles.length === 0 ? (
                    <Alert tone="info" title="Add your vehicle first">
                      Add the vehicle you&apos;ll carry the screen on, then come back to this step.
                      <div className="mt-3">
                        <Link href="/driver/vehicle" className={buttonVariants()}>
                          Add my vehicle
                        </Link>
                      </div>
                    </Alert>
                  ) : (
                    <>
                      <fieldset>
                        <legend className="text-sm font-semibold text-ink">
                          Which vehicle will carry the screen?
                        </legend>
                        <div className="mt-2 grid gap-2">
                          {usableVehicles.map((v) => (
                            <Choice
                              key={v.id}
                              name="vehicle"
                              value={v.id}
                              checked={vehicleId === v.id}
                              onChange={() => setVehicleId(v.id)}
                              label={`${vehicleNames[v.type]}, ${v.model}`}
                              hint={`${v.year}`}
                            />
                          ))}
                        </div>
                        {touched && !usableVehicles.some((v) => v.id === vehicleId) ? (
                          <p className="mt-1.5 text-sm font-medium text-danger-fg">
                            Choose a vehicle.
                          </p>
                        ) : null}
                      </fieldset>
                      <Button
                        size="lg"
                        className="w-full sm:w-auto"
                        loading={busy}
                        onClick={() => void saveStep(2)}
                      >
                        Save and continue
                      </Button>
                    </>
                  )}
                </div>
              ) : null}

              {step===4&&app.completedStep>=3&&agreement.data?.publication===null&&
                <DriverOnboardingPreview progressKey={session.userId} city={app.city??"Not set"} vehicle={summary(2)} placement={summary(3)}/>}
              {step===4&&agreement.error&&<Button type="button" variant="outline" className="mt-3" onClick={agreement.reload}>Retry agreement</Button>}
              {isActive&&step===4&&publication&&<div className="mt-4 space-y-4">
                <details className="rounded-lg border border-line p-4" open>
                  <summary className="cursor-pointer font-semibold">{publication.internalTest?"Read the internal test terms":"Read the driver partner agreement"} ({publication.templateVersion})</summary>
                  <p className="mt-3 whitespace-pre-wrap break-words text-sm text-ink-muted">{publication.agreementText}</p>
                </details>
                <details className="rounded-lg border border-line p-4">
                  <summary className="cursor-pointer font-semibold">{publication.internalTest?"Read the private test notice":"Read the driver privacy notice"} ({publication.privacyVersion})</summary>
                  <p className="mt-3 whitespace-pre-wrap break-words text-sm text-ink-muted">{publication.privacyText}</p>
                </details>
                <label className="flex items-start gap-2 text-sm"><input type="checkbox" disabled={busy} checked={agreeVersion===consentKey}
                  onChange={e=>setAgreeVersion(e.target.checked?consentKey:"")}/> {publication.internalTest?"I understand this is only an onboarding test.":"I have read and accept the driver partner agreement."}</label>
                <label className="flex items-start gap-2 text-sm"><input type="checkbox" disabled={busy} checked={privacyVersion===consentKey}
                  onChange={e=>setPrivacyVersion(e.target.checked?consentKey:"")}/> {publication.internalTest?"I have read the private test notice.":"I have read the driver privacy notice and consent to the processing described."}</label>
                <Button type="button" loading={busy} disabled={!consentKey||agreeVersion!==consentKey||privacyVersion!==consentKey}
                  onClick={()=>void acceptAgreement()}>{publication.internalTest?"Confirm test terms and continue":"Accept and continue"}</Button>
              </div>}
              {isActive&&step===5&&agreement.data?.accepted&&<div className="mt-4 space-y-4">
                <dl className="grid gap-3 rounded-lg border border-line p-4 text-sm sm:grid-cols-2">
                  <div><dt className="font-semibold">Launch city</dt><dd>{app.city}</dd></div>
                  <div><dt className="font-semibold">Vehicle</dt><dd>{summary(2)}</dd></div>
                  <div><dt className="font-semibold">Screen placement</dt><dd>{summary(3)}</dd></div>
                  <div><dt className="font-semibold">Agreement</dt><dd>{app.agreementTemplateVersion} accepted</dd></div>
                </dl>
                <p className="text-sm text-ink-muted">{publication?.internalTest?"Submitting saves this private test. It does not send the application to Admin for real approval.":"Submitting sends your application for review. It does not approve the account or activate a screen."}</p>
                <label className="flex items-start gap-2 text-sm"><input type="checkbox" disabled={busy} checked={confirmedReadiness}
                  onChange={e=>setConfirmedReadiness(e.target.checked)}/> I confirm these details are correct and I’m ready to submit.</label>
                <Button type="button" loading={busy} disabled={!confirmedReadiness}
                  onClick={()=>void submitApplication()}>{publication?.internalTest?"Submit test application":"Submit for review"}</Button>
              </div>}
              {isActive && step === 3 ? (
                <div className="mt-4 space-y-4">
                  {!vehicleType ? (
                    <Alert tone="info">Choose your vehicle in step 2 first.</Alert>
                  ) : (
                    <>
                      <fieldset>
                        <legend className="text-sm font-semibold text-ink">
                          Which placement concept are you interested in?
                        </legend>
                        <div className="mt-2 grid gap-2">
                          {screenOptions[vehicleType].map((option) => (
                            <Choice
                              key={option}
                              name="screen"
                              value={option}
                              checked={screenChoice === option}
                              onChange={() => setScreenChoice(option)}
                              label={option}
                              hint={<Image src={"/images/blinkmyad/ad-formats/"+(option==="Bike bag screen"?"bike-bag-portrait":option==="Bike basket screen"?"basket":option==="Auto interior screen"?"auto-interior":"car-interior")+".webp"} width={768} height={256} alt="Placement concept" className="mt-3 w-full max-w-sm rounded-lg object-contain"/>}
                            />
                          ))}
                        </div>
                        <p className="mt-2 text-xs text-ink-muted">Placement interest only. Hardware and campaign availability require separate approval.</p>
                        {touched && !screenChoice ? (
                          <p className="mt-1.5 text-sm font-medium text-danger-fg">
                            Choose a placement.
                          </p>
                        ) : null}
                      </fieldset>
                      <p className="text-sm text-ink-muted">
                        The exact screen is confirmed when BlinkMyAd arranges installation.
                      </p>
                      <Button
                        size="lg"
                        className="w-full sm:w-auto"
                        loading={busy}
                        onClick={() => void saveStep(3)}
                      >
                        Save and continue
                      </Button>
                    </>
                  )}
                </div>
              ) : null}
            </li>
          );
        })}
      </ol>
      {editing ? (
        <Button variant="ghost" onClick={() => setEditing(null)}>
          Cancel changes
        </Button>
      ) : null}
      <p className="text-sm text-ink-muted">
        Started {shortDate(app.createdAt)}. Your progress is saved after each step.
      </p>
    </div>
  );
}
