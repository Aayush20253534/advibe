"use client";

import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { ArrowLeft, LocateFixed, LockKeyhole, Maximize, MonitorPlay, Radio, ShieldCheck, Square, Wifi } from "lucide-react";
import { Alert, SkeletonList, StatusBadge } from "@/components/ui";
import { ApiError, api, liveSession, type LiveSession } from "@/services/api-client";
import { useSessionExpiry } from "@/services/use-session-expiry";
import { useDriverResource } from "./common";
import { playScreenVideo } from "./phone-playback-audio";
import "./phone-player.css";

type DeviceState = {
  enabled: boolean;
  mode: "sandbox" | "live";
  liveCampaigns?: boolean;
  partialPlaybackAvailable?: boolean;
  warmHandoffAvailable?: boolean;
  lightweightCheckInAvailable?: boolean;
  playbackTrailAvailable?: boolean;
  device: { id: string; name: string; paired: boolean; status: string; playerLocked?: boolean } | null;
  pairedToken?: string;
};
type LocationState = "inside" | "outside" | "unavailable";
type Lease = { id: string; orderId: string | null; url: string; expiresAt: string; durationMs: number; rawVideo?: boolean; slotMs?: number; targetPlays?: number; confirmedPlays?: number; yieldAfterClip?: boolean; partialPlayMs?: number };
type WarmLease = Lease & { predecessorId: string; startsAt: string; startBy: string };
type CheckIn = { location: LocationState; lease: Lease | null; nextLease?: WarmLease; retained?: {id:string;yieldAfterClip:boolean}; playerLocked?: boolean; keepCurrent?: boolean; locationValidForMs?: number };
type PlayerRun = { token: string; controller: AbortController; next?: number; finishing?: boolean; lastVerifiedZone?: "inside"|"outside"; freshFix?: GeolocationPosition; locationTimer?: number; locationDeadline?: number; wakeLock?: WakeLockSentinel; repeat?: {id:string;ended:number;acknowledged:number;yieldAfterClip:boolean;queue:Promise<void>}; pollNow?: () => void; shareTrail?: boolean };

const PLAYER = "/phone-pilot/player";
const POLL_MS = 3_500;
const FRESH_FIX_MS = 8_000;
const MAX_LEASE_MS = 105_000;
const MAX_LOCATION_VALID_MS = 30_000;
const MAX_HANDOFF_FRAME_MS = 10_000;
const CAMPAIGN_RECEIPT_TIMEOUT_MS = 9_000;
const CAMPAIGN_RECEIPT_RECOVERY_MS = 18_000;
function canRetryCampaignReceipt(reason: unknown) {
  return !(reason instanceof ApiError) || reason.code === "CAMPAIGN_PLAYBACK_PENDING" || [408, 500, 502, 503, 504].includes(reason.status);
}
const labels: Record<LocationState, string> = {
  inside: "Inside test area", outside: "Outside test area", unavailable: "Location not verified",
};
const actions = "rounded-xl px-4 py-2.5 text-sm font-semibold min-h-11 disabled:opacity-55";
const primary = actions + " bg-signal text-white hover:bg-blue-700";
const secondary = actions + " border border-line text-ink hover:bg-panel";

function deviceOrientation() {
  // Some browsers expose lock() but TypeScript's DOM definitions don't.
  return window.screen.orientation as (ScreenOrientation & { lock?: (mode: "portrait" | "landscape") => Promise<void> }) | undefined;
}

function getFix(signal: AbortSignal, eligibleAccuracy: number): Promise<GeolocationPosition> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) { reject(signal.reason); return; }
    let watch: number | undefined;
    let best: GeolocationPosition | undefined;
    const finish = (value?: GeolocationPosition, error?: unknown) => {
      clear();
      if (value) resolve(value);
      else reject(error ?? new Error("Location timed out"));
    };
    const timeout = window.setTimeout(() => finish(best), 6500);
    function clear() {
      if (watch !== undefined) navigator.geolocation.clearWatch(watch);
      window.clearTimeout(timeout);
      signal.removeEventListener("abort", abort);
    }
    function abort() { clear(); reject(signal.reason); }
    signal.addEventListener("abort", abort, { once: true });
    try {
      watch = navigator.geolocation.watchPosition(value => {
        if (!best || value.coords.accuracy <= best.coords.accuracy) best = value;
        // The server still checks accuracy against the selected area boundary.
        if (value.coords.accuracy <= eligibleAccuracy) finish(value);
      }, error => finish(best, error), { enableHighAccuracy: true, maximumAge: 0, timeout: 6500 });
    } catch (error) { clear(); reject(error); }
  });
}
function locationError(error: unknown) {
  if (typeof error === "object" && error && "code" in error && error.code === 1)
    return "Location was not allowed. In Android site settings, allow precise location while using the player.";
  return "Couldn’t get a fresh location. Try near a window and check that Android Location is on.";
}
function confirmedLease(value: Lease | null, now: number, activeLease: Lease | null): Lease | null {
  if (!value || typeof value.id !== "string" || !value.id || !Number.isFinite(value.durationMs) || value.durationMs <= 0) return null;
  if (value.rawVideo && (!value.slotMs || ![10000, 15000, 30000].includes(value.slotMs) || value.durationMs >= value.slotMs)) return null;
  if (value.targetPlays !== undefined &&
      (!Number.isSafeInteger(value.targetPlays) || value.targetPlays < 1 || value.targetPlays > 20 ||
       !Number.isSafeInteger(value.confirmedPlays) || (value.confirmedPlays ?? -1) < 0 ||
       (value.confirmedPlays ?? 0) >= value.targetPlays)) return null;
  if (value.partialPlayMs !== undefined &&
      (!value.orderId || value.targetPlays !== 1 || value.confirmedPlays !== 0 ||
       !Number.isSafeInteger(value.partialPlayMs) || value.partialPlayMs <= 0 || value.partialPlayMs >= value.durationMs)) return null;
  const expiry = Date.parse(value.expiresAt);
  if (!Number.isFinite(expiry) || expiry <= now || expiry - now > MAX_LEASE_MS || (!activeLease && expiry - now < (value.partialPlayMs ?? value.durationMs))) return null;
  if (value.url === "/phone-pilot-test.webm" || value.url === "/phone-pilot-test.mp4") return value;
  try {
    const url = new URL(value.url);
    if (url.protocol !== "https:" || url.username || url.password) return null;
    return value;
  } catch { return null; }
}

function PlaybackVideo({clip,visible,audio,assign,onReady,onPlaying,onEnded,onError}:{
  clip:Lease;visible:boolean;audio:boolean;assign:(node:HTMLVideoElement|null,isVisible:boolean)=>void;
  onReady:(clip:Lease,video:HTMLVideoElement)=>void;onPlaying:(clip:Lease,video:HTMLVideoElement)=>void;
  onEnded:(clip:Lease)=>void;onError:(clip:Lease)=>void;
}){
  const element=useRef<HTMLVideoElement>(null);
  useEffect(()=>{
    const video=element.current;
    if(visible&&video&&video.readyState>=1)onReady(clip,video);
  },[clip,onReady,visible]);
  return <video ref={node=>{element.current=node;assign(node,visible);}} src={clip.url}
    autoPlay={visible&&!clip.rawVideo&&!audio} muted={!audio} playsInline preload="auto"
    className={visible?"":"bma-phone-standby-video"} aria-hidden={!visible}
    disablePictureInPicture disableRemotePlayback controlsList="nodownload noremoteplayback" aria-label={visible?"Approved clip":undefined}
    onLoadedMetadata={event=>{if(visible)onReady(clip,event.currentTarget);}}
    onPlaying={event=>{if(visible)onPlaying(clip,event.currentTarget);}}
    onEnded={()=>{if(visible)onEnded(clip);}}
    onError={()=>{if(visible)onError(clip);}}/>;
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
  const [switching, setSwitching] = useState(false);
  const [accountId, setAccountId] = useState("");
  const [password, setPassword] = useState("");
  const [signingIn, setSigningIn] = useState(false);
  const [authError, setAuthError] = useState(false);
  const loginRequest = useRef<AbortController | null>(null);
  const sessionRequest = useRef<AbortController | null>(null);
  const expire = useCallback(() => { setSession(null); setLoading(false); }, []);
  useSessionExpiry(session, expire);
  useEffect(() => {
    function refresh() {
      if (loginRequest.current) return;
      sessionRequest.current?.abort();
      const request = new AbortController();
      sessionRequest.current = request;
      void liveSession(request.signal).then(next => {
        if (request.signal.aborted || loginRequest.current) return;
        setWrongRole(next.role !== "driver");
        setSession(next.role === "driver" ? next : null);
      }).catch(() => {
        if (request.signal.aborted || loginRequest.current) return;
        setWrongRole(false);
        setSession(null);
      }).finally(() => { if (!request.signal.aborted) setLoading(false); });
    }
    function visible() { if (document.visibilityState === "visible") refresh(); }
    refresh();
    document.addEventListener("visibilitychange", visible);
    return () => { sessionRequest.current?.abort(); loginRequest.current?.abort(); document.removeEventListener("visibilitychange", visible); };
  }, []);
  async function signIn(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (loginRequest.current || !accountId.trim() || !password) return;
    const request = new AbortController();
    loginRequest.current = request;
    sessionRequest.current?.abort();
    setSigningIn(true);
    setAuthError(false);
    setPassword("");
    try {
      await api("/auth/login", {
        method: "POST", loginRole: "driver", signal: request.signal,
        body: { driverAccountId: accountId.trim().toUpperCase(), password },
      });
      const next = await liveSession(request.signal);
      if (request.signal.aborted) return;
      if (next.role !== "driver") throw new Error();
      setSession(next);
      setAccountId("");
      setWrongRole(false);
      setSwitching(false);
    } catch {
      if (!request.signal.aborted) setAuthError(true);
    } finally {
      if (loginRequest.current === request) {
        loginRequest.current = null;
        if (!request.signal.aborted) setSigningIn(false);
      }
    }
  }

  if (loading) return <main className="bma-screen-main"><SkeletonList rows={3} label="Checking Screen Portal access"/></main>;
  if (!session || switching) return <main className="bma-screen-main">
    <section className="bma-screen-auth">
      <div className="bma-phone-icon"><LockKeyhole size={23} aria-hidden="true"/></div>
      <h1>Screen Portal sign-in</h1>
      <p>{wrongRole ? "Sign in with the Driver ID for the account linked to this screen." : "Use the Driver ID from your Driver Portal and your Driver Portal password. Pairing comes next."}</p>
      <form className="bma-screen-form" onSubmit={e => void signIn(e)}>
        <label htmlFor="bma-screen-id">Driver ID</label>
        <input id="bma-screen-id" name="driverAccountId" type="text" autoComplete="username" autoCapitalize="characters" spellCheck={false}
          required maxLength={65} value={accountId} onChange={e => setAccountId(e.target.value)} disabled={signingIn} placeholder="Enter your Driver ID"/>
        <label htmlFor="bma-screen-password">Password</label>
        <input id="bma-screen-password" name="password" type="password" autoComplete="current-password" required maxLength={256}
          value={password} onChange={e => setPassword(e.target.value)} disabled={signingIn}/>
        {authError && <Alert tone="danger">Couldn’t sign in with that Driver ID and password. Check your details and try again.</Alert>}
        <button type="submit" className={primary} disabled={signingIn}>{signingIn ? "Signing in…" : "Sign in as driver"}</button>
        {session && <button type="button" className={secondary} disabled={signingIn} onClick={() => {
          setSwitching(false); setAccountId(""); setPassword(""); setAuthError(false);
        }}>Back to current driver</button>}
      </form>
    </section>
  </main>;
  return <main className="bma-screen-main">
    <PlayerWorkspace key={session.userId + ":" + session.csrfToken} csrfToken={session.csrfToken} expire={expire} switchDriver={() => setSwitching(true)} />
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

function PlayerWorkspace({ csrfToken, expire, switchDriver }: { csrfToken: string; expire: () => void; switchDriver: () => void }) {
  const settings = useScreenStatus(expire);
  const liveCampaigns = settings.data?.liveCampaigns === true;
  const [code, setCode] = useState("");
  const [pairing, setPairing] = useState(false);
  const [pairToken, setToken] = useState("");
  const token = pairToken || settings.data?.pairedToken || "";
  const [adminLocked, setAdminLocked] = useState<boolean | null>(null);
  const playerLocked = adminLocked ?? settings.data?.device?.playerLocked ?? false;
  const lockPending = useRef(false);
  const [active, setActive] = useState(false);
  const [shareTrail,setShareTrail]=useState(false);
  const [armed, setArmed] = useState(false);
  const [locked, setLocked] = useState(false);
  const [wakeStatus, setWakeStatus] = useState<"held" | "unavailable" | "off">("off");
  const [verifiedOnce, setVerifiedOnce] = useState(false);
  const [location, setLocation] = useState<LocationState>("unavailable");
  const [verificationIssue,setVerificationIssue] = useState<"gps"|"network"|null>(null);
  const [lease, setLease] = useState<Lease | null>(null);
  const [standby, setStandby] = useState<WarmLease | null>(null);
  const [notice, setNotice] = useState("");
  const [problem, setProblem] = useState("");
  const [playing, setPlaying] = useState(false);
  const [handoff, setHandoff] = useState(false);
  const [showHandoffFrame, setShowHandoffFrame] = useState(false);
  const [soundBlocked, setSoundBlocked] = useState(false);
  const [plays, setPlays] = useState(0);
  const lockedRef = useRef(false);
  const lockAttempt = useRef(0);
  const pairReq = useRef<AbortController | null>(null);
  const stopReq = useRef<Promise<unknown> | null>(null);
  const playerRun = useRef<PlayerRun | null>(null);
  const media = useRef<HTMLVideoElement>(null);
  const warmMedia = useRef<HTMLVideoElement>(null);
  const warmOffer = useRef<WarmLease | null>(null);
  const playedMedia = useRef(new WeakSet<HTMLVideoElement>());
  const stage = useRef<HTMLDivElement>(null);
  const handoffCanvas = useRef<HTMLCanvasElement>(null);
  const handoffFrameTimer = useRef<number | undefined>(undefined);
  const partialFrame = useRef<number | undefined>(undefined);
  const current = useRef<Lease | null>(null);
  const expiryTimer = useRef<number | undefined>(undefined);
  const receipt = useRef<string | null>(null);
  const spentLeases = useRef(new Set<string>());

  const clearHandoffFrame = useCallback(() => {
    window.clearTimeout(handoffFrameTimer.current);
    handoffFrameTimer.current = undefined;
    const canvas = handoffCanvas.current;
    if (canvas) canvas.width = 1; // also discards the old pixels
    setShowHandoffFrame(false);
  }, []);

  function coverHandoff(run: PlayerRun, lease: Lease, video: HTMLVideoElement) {
    if (!lease.orderId || document.visibilityState !== "visible") return;
    const remaining = Math.min(
      MAX_HANDOFF_FRAME_MS,
      (run.locationDeadline ?? 0) - performance.now(),
      Date.parse(lease.expiresAt) - Date.now(),
    );
    const canvas = handoffCanvas.current;
    if (!canvas || remaining <= 0) return;
    // Draw only to this local display. We do not read, store, or send canvas pixels.
    canvas.width = 360;
    canvas.height = 640;
    try {
      const context = canvas.getContext("2d");
      const scale = Math.min(canvas.width / video.videoWidth, canvas.height / video.videoHeight);
      if (context && Number.isFinite(scale) && scale > 0) {
        const width = video.videoWidth * scale;
        const height = video.videoHeight * scale;
        context.drawImage(video, (canvas.width - width) / 2, (canvas.height - height) / 2, width, height);
      }
    } catch { /* Some devices can't draw the final frame; use a plain black cover instead. */ }
    window.clearTimeout(handoffFrameTimer.current);
    setShowHandoffFrame(true);
    handoffFrameTimer.current = window.setTimeout(clearHandoffFrame, remaining);
  }

  const blank = useCallback(() => {
    if (partialFrame.current !== undefined) window.cancelAnimationFrame(partialFrame.current);
    partialFrame.current = undefined;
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

  const clearStandby = useCallback(() => {
    warmOffer.current = null;
    setStandby(null);
  }, []);

  const unlockPlayer = useCallback(() => {
    lockedRef.current = false;
    lockAttempt.current++;
    const run = playerRun.current;
    const lock = run?.wakeLock;
    if (run) delete run.wakeLock;
    if (lock) void lock.release().catch(() => {});
    if (document.fullscreenElement === stage.current && document.fullscreenElement) {
      deviceOrientation()?.unlock?.();
      void document.exitFullscreen().catch(() => {});
    }
    setLocked(false);
    setWakeStatus("off");
  }, []);

  const closeRun = useCallback(() => {
    clearHandoffFrame();
    clearStandby();
    unlockPlayer();
    const run = playerRun.current;
    playerRun.current = null;
    if (run) {
      run.controller.abort();
      window.clearTimeout(run.next);
      window.clearTimeout(run.locationTimer);
    }
    blank();
    if (run && !stopReq.current) {
      // This is best effort. Prohibiting playback locally never waits for Wi-Fi.
      const req = api(PLAYER + "/stop", { method: "POST", csrfToken, body: { token: run.token } }).catch(() => {});
      stopReq.current = req;
      void req.finally(() => { if (stopReq.current === req) stopReq.current = null; });
    }
  }, [blank, clearHandoffFrame, clearStandby, csrfToken, unlockPlayer]);

  const stop = useCallback((message: string, isProblem = false) => {
    closeRun();
    setLease(null);
    setPlaying(false);
    setHandoff(false);
    setActive(false);
    setArmed(false);
    setWakeStatus("off");
    setLocation("unavailable");
    setVerificationIssue(null);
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
      // The relay also saves a path-scoped HttpOnly cookie for this browser.
      setToken(pair.token);
      setAdminLocked(false);
      spentLeases.current.clear();
      settings.reload();
      setNotice("This screen is paired. Start playback when you’re ready.");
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
    const run: PlayerRun = { token, controller: new AbortController(),shareTrail:settings.data.playbackTrailAvailable&&shareTrail };
    playerRun.current = run;
    setActive(true);
    setVerifiedOnce(false);
    setVerificationIssue(null);
    setHandoff(false);
    setSoundBlocked(false);
    setArmed(false);
    setWakeStatus("off");
    if (playerLocked) activateDisplayLock(run);
    setPlays(0);
    setProblem("");
    setNotice(liveCampaigns?"Checking location…":"Getting a fresh location for the test area…");
    const valid = () => playerRun.current === run && !run.controller.signal.aborted && document.visibilityState === "visible";
    let readyToCheck = false;
    let pollInFlight = false;
    let pollRequested = false;
    function schedule(delay = POLL_MS) {
      window.clearTimeout(run.next);
      if (!readyToCheck || !valid() || run.finishing) return;
      run.next = window.setTimeout(() => {
        run.next = undefined;
        void poll();
      }, delay);
    }
    run.pollNow = () => {
      if (pollInFlight) pollRequested = true;
      else schedule(0);
    };
    function freshFix() {
      const fix = run.freshFix;
      const age = fix ? Date.now() - fix.timestamp : Infinity;
      return age >= -3_000 && age <= (liveCampaigns ? 12_000 : FRESH_FIX_MS) ? fix : undefined;
    }
    // Geolocation sampling is separate from server lease polling. Reusing a
    // fresh reading preserves its real timestamp; it never extends a geofence grant.
    try {
      const watch = navigator.geolocation.watchPosition(fix => {
        if (!valid()) return;
        if (!run.freshFix || fix.timestamp >= run.freshFix.timestamp) run.freshFix = fix;
        if (run.locationDeadline === undefined && run.freshFix === fix && fix.coords.accuracy <= (liveCampaigns ? 250 : 70)) run.pollNow?.();
      }, error => {
        if (valid() && error.code === 1) stop(locationError(error), true);
      }, { enableHighAccuracy: true, maximumAge: 0 });
      run.controller.signal.addEventListener("abort", () => navigator.geolocation.clearWatch(watch), { once: true });
    } catch { /* The awaited fix below will report a browser failure. */ }
    const retry=()=>schedule();
    function pauseForLocation(issue:"gps"|"network"="gps") {
      clearStandby();
      clearHandoffFrame();
      window.clearTimeout(run.locationTimer);
      run.locationDeadline = undefined;
      // A cleared video can't prove a complete play. Never replay the same lease.
      if (current.current) spentLeases.current.add(current.current.id);
      blank();
      setLease(null);
      setPlaying(false);
      setHandoff(false);
      const outside=liveCampaigns&&run.lastVerifiedZone==="outside";
      setLocation(outside?"outside":"unavailable");
      setArmed(false);
      setVerificationIssue(issue);
      setNotice(outside?"Screen is outside its service area. Playback resumes after a verified return."
        :issue==="network"?"The playback service did not reply in time. Reconnecting…"
        :"Playback paused. Retrying precise location while this screen is open.");
    }
    async function poll() {
      if (!valid() || pollInFlight || run.finishing) return;
      pollInFlight = true;
      try {
        let fix: GeolocationPosition;
        try {
          fix = freshFix() ?? await getFix(run.controller.signal, liveCampaigns ? 250 : 70);
          if (fix.coords.accuracy <= (liveCampaigns ? 250 : 70) &&
              (!run.freshFix || run.freshFix.timestamp < fix.timestamp)) run.freshFix = fix;
        }
        catch (e) {
          if (valid()) {
            const permissionDenied = typeof e === "object" && e && "code" in e && e.code === 1;
            if (permissionDenied) stop(locationError(e), true);
            else {
              if ((run.locationDeadline ?? 0) <= performance.now()) pauseForLocation();
              retry();
            }
          }
          return;
        }
        if (!readyToCheck || !valid() || run.finishing) return;
        const { latitude, longitude, accuracy } = fix.coords;
        const lockVersion = lockAttempt.current;
        const requestStartedAt = performance.now();
        const currentLeaseId=settings.data?.lightweightCheckInAvailable?current.current?.id:undefined;
        const frame=media.current;
        const activePlaybackId=run.shareTrail&&current.current?.orderId&&frame&&!frame.paused&&!frame.ended&&
          frame.currentTime>0&&frame.readyState>=2?current.current.id:undefined;
        const result = await api<CheckIn>(PLAYER + "/check-in", {
          method: "POST", csrfToken,
          signal: AbortSignal.any([run.controller.signal, AbortSignal.timeout(liveCampaigns?11_500:10_000)]),
          body: { token: run.token, repeatCapable:true, ...(settings.data?.lightweightCheckInAvailable?{lightweightCapable:true}:{}), ...(currentLeaseId?{currentLeaseId}:{}), ...(settings.data?.partialPlaybackAvailable?{partialCapable:true}:{}), ...(settings.data?.warmHandoffAvailable?{handoffCapable:true}:{}), ...(activePlaybackId?{activePlaybackId}:{}), position: { latitude, longitude, accuracy, observedAt: new Date(fix.timestamp).toISOString() } },
        });
        if (!valid()) return;
        if (!lockPending.current && lockVersion === lockAttempt.current && typeof result.playerLocked === "boolean") {
          setAdminLocked(result.playerLocked);
          if (!result.playerLocked && lockedRef.current) {
            clearStandby();
            unlockPlayer();
          }
        }
        const reported = result.location === "inside" || result.location === "outside" ? result.location : "unavailable";
        if (result.keepCurrent && run.locationDeadline === undefined) {
          // On initial entry the last accepted fix may belong to an earlier tab.
          // Keep looking for this session's own fix without authorizing a clip.
          schedule();
          return;
        }
        if (reported !== "inside") {
          clearStandby();
          clearHandoffFrame();
          window.clearTimeout(run.locationTimer);
          run.locationDeadline = undefined;
        } else if (typeof result.locationValidForMs === "number") {
          window.clearTimeout(run.locationTimer);
          const budget = Math.min(result.locationValidForMs, MAX_LOCATION_VALID_MS);
          // The API reports time left at response time. Bound it by this
          // fix's original age and the strict live TTL instead of subtracting
          // backend processing time a second time.
          const responseAt=performance.now();
          const sourceBound=responseAt+Math.max(0,MAX_LOCATION_VALID_MS-Math.max(0,Date.now()-fix.timestamp));
          const nextDeadline=liveCampaigns?Math.min(responseAt+budget,sourceBound):requestStartedAt+budget;
          // Never give an imprecise reading a new playback authorization window.
          run.locationDeadline = result.keepCurrent
            ? Math.min(run.locationDeadline ?? 0, nextDeadline)
            : nextDeadline;
          const remaining = run.locationDeadline - performance.now();
          if (remaining <= 0) {
            pauseForLocation();
            retry();
            return;
          }
          run.locationTimer = window.setTimeout(() => {
            if (valid()) pauseForLocation();
          }, remaining);
        }
        if (run.finishing && reported === "inside") return;
        if (result.keepCurrent && reported === "inside") {
          schedule();
          return;
        }
        if(reported==="inside"||reported==="outside")run.lastVerifiedZone=reported;
        if (reported === "inside") setVerifiedOnce(true);
        setVerificationIssue(reported==="unavailable"?"gps":null);
        const displayed=liveCampaigns&&reported==="unavailable"&&run.lastVerifiedZone==="outside"?"outside":reported;
        setLocation(displayed);
        setArmed(reported === "inside");
        const existing = current.current;
        if(result.retained&&reported==="inside"&&existing?.id!==result.retained.id){
          // The phone changed clips while an older heartbeat was in flight.
          schedule(0);
          return;
        }
        const proposed=result.retained?existing:result.lease;
        const next=reported==="inside"?confirmedLease(proposed,Date.now(),existing?.id===proposed?.id?existing:null):null;
        if(next&&(next.yieldAfterClip||result.retained?.yieldAfterClip)&&run.repeat?.id===next.id)run.repeat.yieldAfterClip=true;
        const justReceived=!!next&&existing?.id!==next.id;
        if (next && spentLeases.current.has(next.id)) {
          // A check-in started before the completion committed. Keep the
          // handoff frame and check again; never replay a completed lease.
          schedule(850);
          return;
        }
        setHandoff(false);
        if (!next) {
          blank();
          clearStandby();
          setLease(null);
          setPlaying(false);
        } else {
          if (existing?.id !== next.id) {
            const url=warmOffer.current?.id===next.id?warmOffer.current.url:next.url;
            blank();
            clearStandby(); // React retains the keyed video if this was buffered.
            activateLease(run,{...next,url});
          }
          const warm = result.nextLease;
          if(warm && warm.predecessorId===next.id && warm.id!==next.id &&
            Number.isFinite(Date.parse(warm.startsAt)) && Date.parse(warm.startBy)>Date.now() &&
            confirmedLease(warm,Date.now(),null)){
            warmOffer.current=warm;
            setStandby(warm);
          }
        }
        if (!receipt.current) setNotice(reported === "inside"
          ? next ? "Playing an approved clip." : liveCampaigns?"Location verified. No approved ad is ready right now.":"Online. Waiting for an approved clip."
          : displayed === "outside" ? liveCampaigns?"Screen is outside its service area. Playback is paused.":"Outside the test area. Playback is blocked."
          : accuracy > (liveCampaigns ? 250 : 70) ? "GPS is not precise enough yet. Allow precise location and try near a window."
          : "Location is not verified yet. If you’re near the edge of the test area, move farther inside and try again.");
        schedule(justReceived&&settings.data?.lightweightCheckInAvailable?0:undefined);
      } catch (reason) {
        if (valid() && reason instanceof ApiError && [401,403,404,409].includes(reason.status)) {
          setToken("");
          settings.reload();
          stop("Screen access changed. Ask Admin to confirm the pairing.", true);
        } else if (valid()) {
          if ((run.locationDeadline ?? 0) <= performance.now()) pauseForLocation("network");
          retry();
        }
      } finally {
        pollInFlight = false;
        if (pollRequested) {
          pollRequested = false;
          schedule(0);
        }
      }
    }
    // If a previous best-effort stop is still in-flight, finish it before opening a new session.
    void Promise.resolve(stopReq.current).then(() => { readyToCheck = true; return poll(); });
  }

  function activateLease(run:PlayerRun,next:Lease) {
    current.current=next;
    run.repeat=next.targetPlays&&!next.partialPlayMs?{id:next.id,ended:next.confirmedPlays??0,acknowledged:next.confirmedPlays??0,yieldAfterClip:next.yieldAfterClip===true,queue:Promise.resolve()}:undefined;
    setLease(next);
    setPlaying(false);
    expiryTimer.current=window.setTimeout(()=>{
      if(current.current?.id!==next.id)return;
      spentLeases.current.add(next.id);
      blank();
      clearStandby();
      setLease(null);
      setPlaying(false);
      setNotice("The playback slot expired. Waiting for the next available slot.");
      run.pollNow?.();
    },Date.parse(next.expiresAt)-Date.now());
  }

  function finishVisibleTurn(run:PlayerRun,watched:Lease,video:HTMLVideoElement) {
    coverHandoff(run,watched,video);
    const warm=warmOffer.current;
    const buffer=warmMedia.current;
    const now=Date.now();
    const canSwitch=warm&&buffer&&buffer.readyState>=2&&warm.predecessorId===watched.id&&
      now>=Date.parse(warm.startsAt)-100&&now<=Date.parse(warm.startBy)&&
      lockedRef.current&&navigator.onLine&&document.visibilityState==="visible"&&
      (run.locationDeadline??0)>performance.now()&&confirmedLease(warm,now,null);
    spentLeases.current.add(watched.id);
    blank();
    setHandoff(true);
    setNotice("Preparing the next approved clip…");
    if(canSwitch){
      clearStandby();
      activateLease(run,warm);
    }else{
      // Keep a still-valid buffer until the server returns its active lease.
      setLease(null);
      setPlaying(false);
    }
  }

  function lockPlayer() {
    const run = playerRun.current;
    if (!run || lockPending.current || document.visibilityState !== "visible") return;
    activateDisplayLock(run);
    if (playerLocked) return;
    lockPending.current = true;
    void api<{playerLocked:boolean}>(PLAYER + "/lock", {
      method:"POST", csrfToken, body:{token:run.token},
    }).then(() => setAdminLocked(true)).catch(() => {
      if (playerRun.current === run) {
        unlockPlayer();
        setProblem("Couldn’t save the lock. Check your connection and try again.");
      }
    }).finally(() => { lockPending.current = false; });
  }

  function activateDisplayLock(run:PlayerRun) {
    if (lockedRef.current || document.visibilityState !== "visible") return;
    const attempt = ++lockAttempt.current;
    lockedRef.current = true;
    setLocked(true);
    const element = stage.current;
    if (element?.requestFullscreen) {
      void element.requestFullscreen().then(() => {
        // A pending browser request may settle after Stop or Unlock.
        if (lockAttempt.current !== attempt) {
          if (document.fullscreenElement === element) void document.exitFullscreen().catch(() => {});
        } else if (window.matchMedia("(any-pointer: coarse)").matches && document.fullscreenElement === element) {
          const orientation = deviceOrientation();
          void orientation?.lock?.(liveCampaigns ? "portrait" : "landscape").catch(() => {});
        }
      }).catch(() => {});
    }
    if (!navigator.wakeLock?.request) setWakeStatus("unavailable");
    else void navigator.wakeLock.request("screen").then(lock => {
      if (playerRun.current !== run || lockAttempt.current !== attempt || document.visibilityState !== "visible") {
        void lock.release().catch(() => {});
        return;
      }
      run.wakeLock = lock;
      setWakeStatus(lock.released ? "unavailable" : "held");
      lock.addEventListener("release", () => {
        if (playerRun.current === run && lockAttempt.current === attempt) setWakeStatus("unavailable");
      }, { once: true });
    }).catch(() => {
      if (playerRun.current === run && lockAttempt.current === attempt) setWakeStatus("unavailable");
    });
  }

  function playClip(video:HTMLVideoElement,leaseId:string,message:string){
    const activeClip=()=>current.current?.id===leaseId&&media.current===video&&document.visibilityState==="visible";
    void playScreenVideo(video,activeClip,()=>setSoundBlocked(true)).catch(()=>{
      if(activeClip())stop(message,true);
    });
  }

  async function confirmPlay(run: PlayerRun, lease: Lease, body: { token: string; leaseId: string; completedPlays?: number; endBlock?: true; completedPartial?: true }) {
    const signal = run.controller.signal;
    if (!lease.orderId) return api(PLAYER + "/complete", { method: "POST", csrfToken, signal, body });

    // Campaign receipts are idempotent for the same lease and cumulative count.
    // A lost response must not replay the clip or count it twice.
    const delays = [0, 350, 1_000, 2_000, 3_000];
    for (let attempt = 0; attempt < delays.length; attempt++) {
      if (delays[attempt]) await new Promise<void>(resolve => window.setTimeout(resolve, delays[attempt]));
      if (signal.aborted || playerRun.current !== run || document.visibilityState !== "visible") return;
      // The expiry limits playback, not how long a valid server acknowledgement
      // can take to arrive. After expiry the same request can only recover a
      // previously recorded receipt; the API cannot credit an expired play.
      const budget = Math.min(CAMPAIGN_RECEIPT_TIMEOUT_MS, Date.parse(lease.expiresAt) + CAMPAIGN_RECEIPT_RECOVERY_MS - Date.now());
      if (budget <= 0) throw new Error("Playback receipt recovery expired");
      try {
        return await api(PLAYER + "/complete", {
          method: "POST", csrfToken, signal: AbortSignal.any([signal, AbortSignal.timeout(budget)]), body,
        });
      } catch (reason) {
        if (!canRetryCampaignReceipt(reason) || attempt + 1 === delays.length) throw reason;
      }
    }
  }

  function trackPartialCut(video: HTMLVideoElement, lease: Lease) {
    const limit = lease.partialPlayMs;
    if (limit === undefined) return;
    if (partialFrame.current !== undefined) window.cancelAnimationFrame(partialFrame.current);
    const inspect = () => {
      partialFrame.current = undefined;
      if (current.current?.id !== lease.id || media.current !== video || document.visibilityState !== "visible") return;
      if (video.currentTime * 1_000 >= limit) void completed(true);
      else if (!video.paused) partialFrame.current = window.requestAnimationFrame(inspect);
    };
    inspect();
  }

  async function completed(partial = false) {
    const run = playerRun.current;
    const watched = current.current;
    const video = media.current;
    if (!run || !watched || !video || (!watched.orderId && receipt.current) || spentLeases.current.has(watched.id) ||
      document.visibilityState !== "visible" || Date.parse(watched.expiresAt) <= Date.now()) return;
    if (partial !== (watched.partialPlayMs !== undefined) ||
        (partial ? video.currentTime * 1_000 < watched.partialPlayMs! : !video.ended)) return;
    if (partial) video.pause();
    const repeat=run.repeat;
    if(watched.targetPlays&&repeat?.id===watched.id){
      if(repeat.ended>=watched.targetPlays)return;
      const number=++repeat.ended;
      const yieldTurn=repeat.yieldAfterClip&&number<watched.targetPlays;
      const last=yieldTurn||number===watched.targetPlays;
      if(last){
        finishVisibleTurn(run,watched,video);
      }else{
        video.currentTime=0;
        playClip(video,watched.id,"Could not restart the ad. Resume playback to use remaining airtime.");
      }
      repeat.queue=repeat.queue.then(async()=>{
        if(playerRun.current!==run)return;
        const body={token:run.token,leaseId:watched.id,completedPlays:number,...(yieldTurn?{endBlock:true as const}:{})};
        try{
          await confirmPlay(run, watched, body);
        }catch{
          if(playerRun.current!==run)return;
          // A later cumulative receipt may recover an earlier one. A failed
          // response never replays this lease or stops subsequent approved ads.
          if(last && !current.current) setNotice("Only confirmed airtime counts. Checking for the next approved clip…");
          return;
        }
        if(playerRun.current===run){
          const newlyConfirmed = number - repeat.acknowledged;
          repeat.acknowledged = number;
          setPlays(count=>count+newlyConfirmed);
        }
      }).finally(()=>{
        if(last && playerRun.current===run) run.pollNow?.();
      });
      if(last) run.pollNow?.();
      return;
    }
    run.finishing = !watched.orderId;
    if(!watched.orderId) receipt.current = watched.id;
    finishVisibleTurn(run,watched,video);
    try {
      const confirmation=confirmPlay(run, watched, { token: run.token, leaseId: watched.id, ...(partial ? { completedPartial: true } : {}) });
      if(watched.orderId) run.pollNow?.();
      await confirmation;
      if (playerRun.current === run) {
        if (!partial) setPlays(count => count + 1);
        setNotice(partial ? "Remaining airtime recorded." : "Playback completion recorded.");
      }
    } catch {
      if(playerRun.current===run){
        if(!watched.orderId) stop("Completion couldn’t be confirmed. Check the order in Admin before trying again.",true);
        else if(!current.current) setNotice("Only confirmed airtime counts. Checking for the next approved clip…");
      }
    } finally {
      if (receipt.current === watched.id) receipt.current = null;
      if (playerRun.current === run) { run.finishing = false; run.pollNow?.(); }
    }
  }

  const liveAudio=liveCampaigns&&Boolean(lease?.orderId);
  const standbyText=!active?"Player paused":location==="outside"
    ? liveCampaigns?"Outside service area":"Outside the playback area"
    : !armed
      ? verificationIssue==="network"?"Reconnecting to playback service"
        : verificationIssue==="gps"||verifiedOnce?liveCampaigns?"Waiting for precise GPS":"Waiting for GPS signal":"Checking location"
      : handoff?"Preparing next clip":liveCampaigns?"No approved ad ready":"Waiting for content";

  function assignMedia(node:HTMLVideoElement|null,visible:boolean){
    if(visible)media.current=node;
    else warmMedia.current=node;
  }

  function startMedia(clip:Lease,video:HTMLVideoElement){
    if(current.current?.id!==clip.id||media.current!==video||playedMedia.current.has(video)||
      (!clip.rawVideo&&!liveAudio)||video.readyState<1)return;
    playedMedia.current.add(video);
    const duration=Math.ceil(video.duration*1000);
    if(clip.rawVideo&&(!clip.slotMs||!Number.isFinite(duration)||duration<=0||duration>=clip.slotMs||Math.abs(duration-clip.durationMs)>400)){
      stop("This video doesn’t fit its approved slot. No play was recorded.",true);
      return;
    }
    playClip(video,clip.id,"This clip couldn’t play. No play was recorded.");
  }

  function mediaPlaying(clip:Lease,video:HTMLVideoElement){
    if(current.current?.id!==clip.id)return;
    clearHandoffFrame();setPlaying(true);setHandoff(false);
    if(liveAudio)setSoundBlocked(video.muted);
    trackPartialCut(video,clip);
  }

  function mediaEnded(clip:Lease){
    if(current.current?.id===clip.id)void completed(clip.partialPlayMs!==undefined);
  }

  function mediaError(clip:Lease){
    if(current.current?.id===clip.id)stop("This clip couldn’t play. The player stopped without confirming a play.",true);
  }

  if (settings.loading && !token) return <SkeletonList rows={3} label="Checking phone player access"/>;
  if (!settings.data?.enabled && !token)
    return <div className="max-w-2xl space-y-4">
      <PlayerDocumentLink className="inline-flex items-center gap-2 text-sm font-semibold text-signal" href="/driver/delivery"><ArrowLeft size={16} aria-hidden="true"/>Back to Driver Portal</PlayerDocumentLink>
      <Alert tone={settings.error ? "danger" : "info"}>
        <p>{settings.error ? "The phone player couldn’t check access." : "No phone pilot is available for this driver yet. Ask Admin to activate the pilot and link the screen to your Driver ID."}</p>
        <button className="mt-2 underline" type="button" onClick={settings.reload}>Check access again</button>
      </Alert>
      <button className={secondary} type="button" onClick={switchDriver}>Use a different Driver ID</button>
    </div>;
  return <section className="bma-phone-player" aria-label="Phone screen player">
    <div className="bma-phone-heading">
      <PlayerDocumentLink className="inline-flex items-center gap-2 text-sm font-semibold text-signal" href="/driver/delivery"><ArrowLeft size={16} aria-hidden="true"/>Back to Driver Portal</PlayerDocumentLink>
      {!token && <button className={secondary + " justify-self-start"} type="button" onClick={switchDriver}>Use a different Driver ID</button>}
      <div className="bma-phone-title"><div className="bma-phone-icon"><MonitorPlay size={25} aria-hidden="true"/></div>
        <div><p className="bma-phone-eyebrow">{liveCampaigns?"CAMPAIGN PLAYBACK":"PRIVATE PRAYAGRAJ PILOT"}</p><h1>Playback console</h1></div>
      </div>
      <p className="text-sm text-ink-muted">Play approved content on this phone while the player is open and connected to Wi-Fi.{liveCampaigns?" Videos with audio start with sound.":""}</p>
    </div>
    <div className={"bma-phone-stage" + (liveCampaigns ? " bma-phone-stage-portrait" : "") + (locked ? " bma-phone-stage-locked" : "")} ref={stage} aria-label="Playback screen">
      <div className="bma-phone-surface">
      {[lease,standby].filter((clip):clip is Lease=>clip!==null).map(clip=>
        <PlaybackVideo key={clip.id} clip={clip} visible={clip.id===lease?.id}
          audio={clip.id===lease?.id&&liveAudio} assign={assignMedia} onReady={startMedia}
          onPlaying={mediaPlaying} onEnded={mediaEnded} onError={mediaError}/>)}
      {!lease&&!showHandoffFrame&&<div className="bma-phone-standby"><MonitorPlay size={36} strokeWidth={1.3} aria-hidden="true"/>
            <strong>{standbyText}</strong>
            <span>Only authorised clips appear here.</span></div>}
      <canvas ref={handoffCanvas} className="bma-phone-handoff-frame" hidden={!showHandoffFrame} aria-hidden="true"/>
      {/* The locked live screen is audience-facing; operator controls stay off the ad. */}
      {locked && !liveCampaigns && <div className="bma-phone-lock-controls">
        <p className="font-semibold">Only Admin can unlock this player.</p>
        <button type="button" className={actions + " bg-slate-800 text-white"} onClick={() => stop("Test session stopped.")}>Stop playback</button>
        {wakeStatus === "unavailable" && <p role="status">Keep this phone unlocked and the player visible.</p>}
        {wakeStatus === "held" && <p role="status">Screen wake lock is on for this session.</p>}
      </div>}
      </div>
    </div>
    <div className="bma-phone-console">
      <p className="text-xs font-semibold text-ink-muted">{liveCampaigns?"Live campaign screen":settings.data?.mode === "live" ? "Private BMA pilot" : "Sandbox · no live credits"}</p>
      <div className="bma-phone-indicators">
        <span><Radio size={17} aria-hidden="true"/><b>Session</b><StatusBadge tone={active ? "success" : "neutral"}>{playing?"Playing":!active?"Stopped":armed&&(lease||handoff)?"Preparing clip":standbyText}</StatusBadge></span>
        <span><LocateFixed size={17} aria-hidden="true"/><b>Location</b><StatusBadge tone={location === "inside" ? "success" : location === "outside" ? "warning" : "neutral"}>{liveCampaigns&&location!=="unavailable"?(location==="inside"?"Inside service area":"Outside service area"):labels[location]}</StatusBadge></span>
        <span><ShieldCheck size={17} aria-hidden="true"/><b>Device</b><StatusBadge tone={token ? "success" : "neutral"}>{token ? settings.data?.device?.name ?? "Paired to this browser" : "Not paired in this browser"}</StatusBadge></span>
      </div>
      {settings.data?.playbackTrailAvailable&&token&&!active&&<label className="flex items-start gap-2 text-xs text-ink-muted">
        <input type="checkbox" className="mt-0.5" checked={shareTrail} onChange={event=>setShareTrail(event.target.checked)}/>
        Share this screen’s approximate trail with the advertiser while its ad plays. No location trail is shared while idle.
      </label>}
      {playerLocked && !locked && <p className="text-xs font-semibold text-ink-muted">Player lock saved. Only Admin can unlock it.</p>}
      {problem && <Alert tone="danger">{problem}</Alert>}
      {soundBlocked && playing && <p role="status" className="text-xs text-ink-muted">This browser blocked automatic sound. Playback is continuing muted.</p>}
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
              ? <button type="button" className={primary + " inline-flex items-center gap-2"} onClick={start}><Wifi size={16} aria-hidden="true"/>{liveCampaigns?"Start playback":"Start test session"}</button>
              : !locked && <><button type="button" className={secondary + " inline-flex items-center gap-2"} onClick={() => stop(liveCampaigns?"Playback stopped.":"Test session stopped.")}><Square size={15} aria-hidden="true"/>Stop playback</button>
                <button type="button" className={secondary + " inline-flex items-center gap-2"} onClick={lockPlayer}><Maximize size={15} aria-hidden="true"/>Lock player</button></>}
          </div>}
      <p className="bma-phone-privacy"><ShieldCheck size={16} aria-hidden="true"/>Location is checked only while this player is visible. Lock player keeps this view open while the app is visible and tries to keep the screen awake. The Android power button and app switching still stop playback and new location checks. Reopen the player and tap Start to resume. This stops playback without clearing the Admin-managed lock or pairing. Never operate this player while driving.</p>
    </div>
  </section>;
}
