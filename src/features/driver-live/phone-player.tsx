"use client";

import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { ArrowLeft, LocateFixed, LockKeyhole, Maximize, MonitorPlay, Radio, ShieldCheck, Square, Wifi } from "lucide-react";
import { Alert, SkeletonList, StatusBadge } from "@/components/ui";
import { ApiError, api, liveSession, type LiveSession } from "@/services/api-client";
import { useSessionExpiry } from "@/services/use-session-expiry";
import { useDriverResource } from "./common";
import "./phone-player.css";

type DeviceState = {
  enabled: boolean;
  mode: "sandbox" | "live";
  device: { id: string; name: string; paired: boolean; status: string } | null;
};
type LocationState = "inside" | "outside" | "unavailable";
type Lease = { id: string; orderId: string | null; url: string; expiresAt: string; durationMs: number };
type CheckIn = { location: LocationState; lease: Lease | null };
type PlayerRun = { token: string; controller: AbortController; next?: number };

const PLAYER = "/phone-pilot/player";
const POLL_MS = 3_500;
const MAX_LEASE_MS = 45_000;
const labels: Record<LocationState, string> = {
  inside: "Inside test area", outside: "Outside test area", unavailable: "Location not verified",
};
const actions = "rounded-xl px-4 py-2.5 text-sm font-semibold min-h-11 disabled:opacity-55";
const primary = actions + " bg-signal text-white hover:bg-blue-700";
const secondary = actions + " border border-line text-ink hover:bg-panel";

function getFix(): Promise<GeolocationPosition> {
  return new Promise((resolve, reject) => navigator.geolocation.getCurrentPosition(resolve, reject, {
    enableHighAccuracy: true,
    maximumAge: 0,
    timeout: 6500,
  }));
}
function locationError(error: unknown) {
  if (typeof error === "object" && error && "code" in error && error.code === 1)
    return "Location was not allowed. In Android site settings, allow precise location while using the player.";
  return "Couldn’t get a fresh location. Try near a window and check that Android Location is on.";
}
function confirmedLease(value: Lease | null, now: number, activeLease: Lease | null): Lease | null {
  if (!value || typeof value.id !== "string" || !value.id || !Number.isFinite(value.durationMs) || value.durationMs <= 0) return null;
  const expiry = Date.parse(value.expiresAt);
  if (!Number.isFinite(expiry) || expiry <= now || expiry - now > MAX_LEASE_MS || (!activeLease && expiry - now < value.durationMs)) return null;
  if (value.url === "/phone-pilot-test.mp4") return value;
  try {
    const url = new URL(value.url);
    if (url.protocol !== "https:" || url.username || url.password) return null;
    return value;
  } catch { return null; }
}

function PlayerDocumentLink({ href, className, children }: { href: string; className: string; children: React.ReactNode }) {
  // Permissions-Policy is set by the new full document, not an RSC client-side transition.
  return <a href={href} className={className}>{children}</a>;
}

function accessStatus(device: NonNullable<DeviceState["device"]>) {
  if (!device.paired) return { label: "Not paired", tone: "neutral" as const };
  if (device.status === "inside") return { label: "Online · Inside area", tone: "success" as const };
  if (device.status === "outside") return { label: "Online · Outside area", tone: "warning" as const };
  if (device.status === "unavailable") return { label: "Online · Location unavailable", tone: "warning" as const };
  return { label: "Paired · Offline", tone: "neutral" as const };
}

export function PhonePlayerEntry() {
  const settings = useDriverResource<DeviceState>(PLAYER, "one");
  if (!settings.data?.enabled) return null;
  const device = settings.data.device;
  const status = device && accessStatus(device);
  return <aside className="bma-phone-entry flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-line p-4" aria-label="Linked Screen Portal">
    <div>
      <h3 className="font-semibold text-ink">Screen Portal</h3>
      <p className="mt-1 text-sm text-ink-muted">{device?.name ?? "No test screen linked to this driver."}</p>
      {status && <div className="mt-2"><StatusBadge tone={status.tone}>{status.label}</StatusBadge></div>}
    </div>
    <div className="flex flex-wrap items-center gap-2">
      <button type="button" className={secondary} onClick={settings.reload}>Refresh status</button>
      <PlayerDocumentLink className={primary + " inline-flex items-center gap-2"} href="/screen"><MonitorPlay size={17} aria-hidden="true"/>Open Screen Portal</PlayerDocumentLink>
    </div>
  </aside>;
}

export function PhonePlayer() {
  const [session, setSession] = useState<LiveSession | null>(null);
  const [loading, setLoading] = useState(true);
  const [wrongRole, setWrongRole] = useState(false);
  const expire = useCallback(() => { setSession(null); setLoading(false); }, []);
  useSessionExpiry(session, expire);
  useEffect(() => {
    let pending: AbortController | undefined;
    function refresh() {
      pending?.abort();
      const request = new AbortController();
      pending = request;
      void liveSession(request.signal).then(next => {
        if (request.signal.aborted) return;
        setWrongRole(next.role !== "driver");
        setSession(next.role === "driver" ? next : null);
      }).catch(() => {
        if (request.signal.aborted) return;
        setWrongRole(false);
        setSession(null);
      }).finally(() => { if (!request.signal.aborted) setLoading(false); });
    }
    function visible() { if (document.visibilityState === "visible") refresh(); }
    refresh();
    document.addEventListener("visibilitychange", visible);
    return () => { pending?.abort(); document.removeEventListener("visibilitychange", visible); };
  }, []);
  if (loading) return <main className="bma-screen-main"><SkeletonList rows={3} label="Checking Screen Portal access"/></main>;
  if (!session) return <main className="bma-screen-main">
    <section className="bma-screen-auth">
      <LockKeyhole size={24} aria-hidden="true"/>
      <h1>Screen Portal sign-in</h1>
      <p>{wrongRole ? "This portal requires the linked driver account." : "Sign in with your driver account before pairing the playback phone."}</p>
      <PlayerDocumentLink href="/login?role=driver&next=%2Fscreen" className={primary + " inline-flex justify-center items-center"}>Sign in as driver</PlayerDocumentLink>
    </section>
  </main>;
  return <main className="bma-screen-main">
    <PlayerWorkspace key={session.userId + ":" + session.csrfToken} csrfToken={session.csrfToken} expire={expire} />
  </main>;
}

function useScreenStatus(expire: () => void) {
  const [data, setData] = useState<DeviceState | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [version, setVersion] = useState(0);
  useEffect(() => {
    const request = new AbortController();
    void api<DeviceState>(PLAYER, {signal:request.signal}).then(value => {
      if (request.signal.aborted) return;
      setData(value); setError(false);
    }).catch(reason => {
      if (request.signal.aborted) return;
      if (reason instanceof ApiError && reason.status === 401) { expire(); return; }
      setData(null);
      setError(!(reason instanceof ApiError && [403,404].includes(reason.status)));
    }).finally(() => { if (!request.signal.aborted) setLoading(false); });
    return () => request.abort();
  }, [expire,version]);
  return {data,loading,error,reload:()=>setVersion(old=>old+1)};
}

function PlayerWorkspace({ csrfToken, expire }: { csrfToken: string; expire: () => void }) {
  const settings = useScreenStatus(expire);
  const [code, setCode] = useState("");
  const [pairing, setPairing] = useState(false);
  const [token, setToken] = useState("");
  const [active, setActive] = useState(false);
  const [location, setLocation] = useState<LocationState>("unavailable");
  const [lease, setLease] = useState<Lease | null>(null);
  const [notice, setNotice] = useState("");
  const [problem, setProblem] = useState("");
  const [playing, setPlaying] = useState(false);
  const [plays, setPlays] = useState(0);
  const pairReq = useRef<AbortController | null>(null);
  const stopReq = useRef<Promise<unknown> | null>(null);
  const playerRun = useRef<PlayerRun | null>(null);
  const media = useRef<HTMLVideoElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const current = useRef<Lease | null>(null);
  const expiryTimer = useRef<number | undefined>(undefined);
  const receipt = useRef<string | null>(null);
  const spentLeases = useRef(new Set<string>());

  const blank = useCallback(() => {
    if (expiryTimer.current !== undefined) window.clearTimeout(expiryTimer.current);
    expiryTimer.current = undefined;
    current.current = null;
    const video = media.current;
    if (video) {
      video.pause();
      video.removeAttribute("src");
      video.load();
    }
  }, []);

  const closeRun = useCallback(() => {
    const run = playerRun.current;
    playerRun.current = null;
    if (run) {
      run.controller.abort();
      window.clearTimeout(run.next);
    }
    blank();
    if (run && !stopReq.current) {
      // This is best effort. Prohibiting playback locally never waits for Wi-Fi.
      const req = api(PLAYER + "/stop", { method: "POST", csrfToken, body: { token: run.token } }).catch(() => {});
      stopReq.current = req;
      void req.finally(() => { if (stopReq.current === req) stopReq.current = null; });
    }
  }, [blank, csrfToken]);

  const stop = useCallback((message: string, isProblem = false) => {
    closeRun();
    setLease(null);
    setPlaying(false);
    setActive(false);
    setLocation("unavailable");
    if (isProblem) { setProblem(message); setNotice(""); }
    else { setNotice(message); setProblem(""); }
  }, [closeRun]);

  useEffect(() => {
    function hidden() {
      if (document.visibilityState !== "visible" && playerRun.current)
        stop("Session stopped because the player is no longer visible.");
    }
    function offline() {
      if (playerRun.current) stop("Wi-Fi connection lost. Reconnect, then start a new session.", true);
    }
    function leave() { closeRun(); }
    function restore(event: PageTransitionEvent) {
      if (event.persisted) stop("Session stopped. Start again to continue.");
    }
    document.addEventListener("visibilitychange", hidden);
    window.addEventListener("offline", offline);
    window.addEventListener("pagehide", leave);
    window.addEventListener("pageshow", restore);
    return () => {
      document.removeEventListener("visibilitychange", hidden);
      window.removeEventListener("offline", offline);
      window.removeEventListener("pagehide", leave);
      window.removeEventListener("pageshow", restore);
      pairReq.current?.abort();
      closeRun();
    };
  }, [closeRun, stop]);

  async function pair(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (pairReq.current || !/^[A-F0-9]{12}$/.test(code.trim().toUpperCase()) || !settings.data?.enabled) return;
    const controller = new AbortController();
    pairReq.current = controller;
    setCode("");
    setPairing(true);
    setNotice("");
    setProblem("");
    try {
      const pair = await api<{ token: string; deviceId: string }>(PLAYER + "/pair", {
        method: "POST", csrfToken, signal: controller.signal, body: { code: code.trim().toUpperCase() },
      });
      if (controller.signal.aborted) return;
      if (typeof pair.token !== "string" || pair.token.length < 32 || !pair.deviceId) throw new Error();
      // Keep this credential in memory. Reload or sign-out requires a fresh Admin code.
      setToken(pair.token);
      spentLeases.current.clear();
      settings.reload();
      setNotice("Paired to this tab. Start a test session when you’re ready.");
    } catch {
      if (!controller.signal.aborted) setProblem("Couldn’t pair this phone. Ask an admin for a new pairing code and try again.");
    } finally {
      if (pairReq.current === controller) pairReq.current = null;
      if (!controller.signal.aborted) setPairing(false);
    }
  }

  function start() {
    if (playerRun.current || !token || !settings.data?.enabled) return;
    if (!navigator.geolocation || !window.isSecureContext) {
      setProblem("Precise location requires an HTTPS page. Open the private player in Chrome on Android.");
      return;
    }
    if (!navigator.onLine || document.visibilityState !== "visible") {
      setProblem("Connect to Wi-Fi and keep the player on screen before starting.");
      return;
    }
    const run: PlayerRun = { token, controller: new AbortController() };
    playerRun.current = run;
    setActive(true);
    setPlays(0);
    setProblem("");
    setNotice("Getting a fresh location for the test area…");
    const valid = () => playerRun.current === run && !run.controller.signal.aborted && document.visibilityState === "visible";
    async function poll() {
      if (!valid()) return;
      try {
        let fix: GeolocationPosition;
        try { fix = await getFix(); }
        catch (e) { if (valid()) stop(locationError(e), true); return; }
        if (!valid()) return;
        const { latitude, longitude, accuracy } = fix.coords;
        const result = await api<CheckIn>(PLAYER + "/check-in", {
          method: "POST", csrfToken,
          signal: AbortSignal.any([run.controller.signal, AbortSignal.timeout(10_000)]),
          body: { token: run.token, position: { latitude, longitude, accuracy, observedAt: new Date(fix.timestamp).toISOString() } },
        });
        if (!valid()) return;
        const reported = result.location === "inside" || result.location === "outside" ? result.location : "unavailable";
        setLocation(reported);
        const existing = current.current;
        const next = reported === "inside" ? confirmedLease(result.lease, Date.now(), existing?.id === result.lease?.id ? existing : null) : null;
        if (!next || spentLeases.current.has(next.id)) {
          blank();
          setLease(null);
          setPlaying(false);
        } else if (existing?.id !== next.id) {
          blank();
          current.current = next;
          setLease(next);
          setPlaying(false);
          expiryTimer.current = window.setTimeout(() => {
            if (current.current?.id !== next.id) return;
            stop("Playback authorisation expired. Start a new session to reconnect.");
          }, Date.parse(next.expiresAt) - Date.now());
        }
        if (!receipt.current) setNotice(reported === "inside"
          ? "Online. Waiting for an approved clip."
          : reported === "outside" ? "Outside the test area. Playback is blocked." : "Location could not be verified. Playback is blocked.");
        run.next = window.setTimeout(() => { void poll(); }, POLL_MS);
      } catch {
        if (valid()) stop("Couldn’t confirm the connection. The player has stopped. Try starting again.", true);
      }
    }
    // If a previous best-effort stop is still in-flight, finish it before opening a new session.
    void Promise.resolve(stopReq.current).then(poll);
  }

  async function completed() {
    const run = playerRun.current;
    const watched = current.current;
    const video = media.current;
    if (!run || !watched || !video?.ended || receipt.current || spentLeases.current.has(watched.id) ||
      document.visibilityState !== "visible" || Date.parse(watched.expiresAt) <= Date.now()) return;
    receipt.current = watched.id;
    spentLeases.current.add(watched.id);
    blank();
    setLease(null);
    setPlaying(false);
    setNotice("Confirming the completed clip…");
    try {
      await api(PLAYER + "/complete", {
        method: "POST", csrfToken, signal: run.controller.signal, body: { token: run.token, leaseId: watched.id },
      });
      if (playerRun.current === run) {
        setPlays(count => count + 1);
        setNotice("Playback completion recorded.");
      }
    } catch {
      if (playerRun.current === run) stop("Completion couldn’t be confirmed. Check the order in Admin before trying again.", true);
    } finally {
      if (receipt.current === watched.id) receipt.current = null;
    }
  }

  if (settings.loading && !token) return <SkeletonList rows={3} label="Checking phone player access"/>;
  if (!settings.data?.enabled && !token)
    return <div className="max-w-2xl space-y-4">
      <PlayerDocumentLink className="inline-flex items-center gap-2 text-sm font-semibold text-signal" href="/driver/delivery"><ArrowLeft size={16} aria-hidden="true"/>Back to Driver Portal</PlayerDocumentLink>
      <Alert tone={settings.error ? "danger" : "info"}>
        <p>{settings.error ? "The phone player couldn’t check access." : "This driver account doesn’t have access to a phone screen pilot."}</p>
        {!!settings.error && <button className="mt-2 underline" type="button" onClick={settings.reload}>Try again</button>}
      </Alert>
    </div>;
  return <section className="bma-phone-player" aria-label="Phone screen player">
    <div className="bma-phone-heading">
      <PlayerDocumentLink className="inline-flex items-center gap-2 text-sm font-semibold text-signal" href="/driver/delivery"><ArrowLeft size={16} aria-hidden="true"/>Back to Driver Portal</PlayerDocumentLink>
      <div className="bma-phone-title"><div className="bma-phone-icon"><MonitorPlay size={25} aria-hidden="true"/></div>
        <div><p className="bma-phone-eyebrow">PRIVATE PRAYAGRAJ PILOT</p><h1>Playback console</h1></div>
      </div>
      <p className="text-sm text-ink-muted">Play approved content on this phone while the player is open and connected to Wi-Fi.</p>
    </div>
    <div className="bma-phone-stage" ref={stage} aria-label="Playback screen">
      {lease
        ? <video key={lease.id} ref={media} src={lease.url} autoPlay muted playsInline preload="auto"
            disablePictureInPicture disableRemotePlayback controlsList="nodownload noremoteplayback" aria-label="Approved clip"
            onPlaying={() => setPlaying(true)}
            onEnded={() => void completed()}
            onError={() => { if (current.current?.id === lease.id) stop("This clip couldn’t play. The player stopped without confirming a play.", true); }}/>
        : <div className="bma-phone-standby"><MonitorPlay size={36} strokeWidth={1.3} aria-hidden="true"/>
            <strong>{active ? "Waiting for content" : "Player paused"}</strong>
            <span>Only authorised clips appear here.</span></div>}
    </div>
    <div className="bma-phone-console">
      <p className="text-xs font-semibold text-ink-muted">{settings.data?.mode === "live" ? "Private BMA pilot" : "Sandbox · no live credits"}</p>
      <div className="bma-phone-indicators">
        <span><Radio size={17} aria-hidden="true"/><b>Session</b><StatusBadge tone={active ? "success" : "neutral"}>{playing ? "Playing" : active ? "Session started" : "Stopped"}</StatusBadge></span>
        <span><LocateFixed size={17} aria-hidden="true"/><b>Location</b><StatusBadge tone={location === "inside" ? "success" : location === "outside" ? "warning" : "neutral"}>{labels[location]}</StatusBadge></span>
        <span><ShieldCheck size={17} aria-hidden="true"/><b>Device</b><StatusBadge tone={token ? "success" : "neutral"}>{token ? settings.data?.device?.name ?? "Paired to this tab" : "Not paired in this tab"}</StatusBadge></span>
      </div>
      {problem && <Alert tone="danger">{problem}</Alert>}
      {plays > 0 && <p className="text-sm font-semibold text-ink">{plays} completed {plays === 1 ? "play" : "plays"} recorded in this session</p>}
      {notice && <p role="status" className="text-sm text-ink-muted">{notice}</p>}
      {!token
        ? <form onSubmit={e => void pair(e)} className="bma-phone-form">
            <label htmlFor="bma-phone-pair">Pairing code
              <input id="bma-phone-pair" type="text" required maxLength={12} pattern="[A-Fa-f0-9]{12}" autoComplete="off" autoCapitalize="characters"
                spellCheck={false} value={code} placeholder="Enter the 12-character code" disabled={pairing}
                onChange={e => setCode(e.target.value)}/>
            </label>
            <button type="submit" className={primary} disabled={pairing || !code.trim()}>{pairing ? "Pairing…" : "Pair phone"}</button>
          </form>
        : <div className="bma-phone-buttons">
            {!active
              ? <button type="button" className={primary + " inline-flex items-center gap-2"} onClick={start}><Wifi size={16} aria-hidden="true"/>Start test session</button>
              : <><button type="button" className={secondary + " inline-flex items-center gap-2"} onClick={() => stop("Test session stopped.")}><Square size={15} aria-hidden="true"/>Stop playback</button>
                <button type="button" className={secondary + " inline-flex items-center gap-2"} onClick={() => {
                  const request = stage.current?.requestFullscreen;
                  if (request && stage.current) void request.call(stage.current).catch(() => setNotice("Full screen isn’t available in this browser."));
                  else setNotice("Full screen isn’t available in this browser.");
                }}><Maximize size={15} aria-hidden="true"/>Full screen</button></>}
          </div>}
      <p className="bma-phone-privacy"><ShieldCheck size={16} aria-hidden="true"/>Location is checked only during a visible test session. Locking the phone, closing the player, or losing authorised playback stops the ad. Never operate this player while driving.</p>
    </div>
  </section>;
}
