import assert from "node:assert/strict";
import { launchBrowser } from "./browser-engine.mjs";

const base = process.env.BASE_URL ?? "http://127.0.0.1:3149";
const code = "ABCD1234EF56";
const token = "mock-player-token-must-not-be-persisted";
const csrf = "f".repeat(64);
const driver = "driver-player-fixture";
const device = {id: "device", name: "Prayagraj Phone 01", paired: false, status: "unpaired"};
const expires = () => new Date(Date.now() + 300_000).toISOString();
const playerRoute = "/screen";
const browser = await launchBrowser();
try {
  const context = await browser.newContext({
    baseURL: base, viewport: {width:390,height:844}, isMobile:true, hasTouch:true,
    permissions:["geolocation"],
    geolocation:{latitude:25.4358, longitude:81.8463, accuracy:20},
  });
  await context.addInitScript(() => {
    const metrics = { acquired: 0, released: 0 };
    window.__pilotWake = metrics;
    Object.defineProperty(navigator, "wakeLock", { configurable: true, value: {
      async request(type) {
        if (type !== "screen") throw new Error("Unexpected wake lock type");
        metrics.acquired++;
        return Object.assign(new EventTarget(), { released: false, async release() {
          if (!this.released) { this.released = true; metrics.released++; this.dispatchEvent(new Event("release")); }
        } });
      },
    } });
  });
  const page = await context.newPage();
  const requests = [];
  const authRequests=[];
  const accountId = "BMA-UPR-PYG-DVP-123456";
  let pilotEnabled = true;
  let lease = null, paired = false;
  let role = "driver", playerReads = 0;
  let live = false, liveReceipt = false, liveCheckCount = 0, liveReceiptAttempts = 0, partialReceipt = false, warmSent = false, liveReceiptReleased = false;
  let liveLocation="inside",liveFirstAt=0;
  let location = "inside", operatorLocked = false, locationValidForMs, serveLease = true;
  await page.route("**/api/backend/**", async route => {
    const req = route.request(), endpoint = new URL(req.url()).pathname.replace("/api/backend", "");
    const body = req.method() === "POST" ? req.postDataJSON() : null;
    const json = (data, status=200) => route.fulfill({ status, contentType:"application/json", body:JSON.stringify({data}) });
    if (endpoint === "/auth/login") authRequests.push(body);
    if (endpoint === "/auth/session") return role
      ? json({role, userId:driver, csrfToken:csrf, expiresAt:expires()})
      : route.fulfill({status:401,contentType:"application/json",body:JSON.stringify({error:{code:"UNAUTHENTICATED",message:"Signed out"}})});
    if (endpoint === "/auth/login" && req.method() === "POST") {
      assert.equal(req.headers()["x-login-role"],"driver");
      if (body.driverAccountId !== accountId || body.password !== "test-password") {
        return route.fulfill({status:401,contentType:"application/json",body:JSON.stringify({error:{code:"INVALID_CREDENTIALS",message:"Backend-only detail"}})});
      }
      pilotEnabled = true;
      role = "driver";
      return json({});
    }
    if (endpoint === "/drivers/me/operations") return json({asOf:new Date().toISOString(), screens:[], trips:[], assignments:[]});
    if (endpoint === "/phone-pilot/player") { playerReads++; return json({enabled:pilotEnabled, mode:live?"live":"sandbox", liveCampaigns:live, partialPlaybackAvailable:live, warmHandoffAvailable:live, lightweightCheckInAvailable:live, device:{...device,paired,playerLocked:operatorLocked}, ...(pilotEnabled && paired ? {pairedToken:token} : {})}); }
    if (!endpoint.startsWith("/phone-pilot/player/")) return json([]);
    assert.equal(req.headers()["x-csrf-token"], csrf);
    requests.push({endpoint, body});
    if (endpoint.endsWith("/pair")) {
      assert.deepEqual(body, {code});
      paired = true;
      return json({token, deviceId:device.id});
    }
    assert.equal(body.token, token);
    if (endpoint.endsWith("/lock")) { operatorLocked = true; return json({playerLocked:true}); }
    if (endpoint.endsWith("/check-in")) {
      assert.equal(body.position.latitude, 25.4358);
      assert.equal(body.position.longitude, 81.8463);
      assert.equal(body.position.accuracy, 20);
      assert.ok(Math.abs(Date.now() - Date.parse(body.position.observedAt)) < 30_000, "Observed fix timestamp: "+body.position.observedAt+" vs "+new Date().toISOString());
      if (live) { assert.equal(body.partialCapable,true); assert.equal(body.handoffCapable,true); assert.equal(body.lightweightCapable,true); }
      if (live && partialReceipt) return json({location:liveLocation,playerLocked:operatorLocked,locationValidForMs:20_000,lease:null});
      if (live) {
        const now=Date.now();
        if (liveReceiptReleased) return json({location:"inside",playerLocked:operatorLocked,locationValidForMs:20_000,lease:{
          id:"live-next",orderId:"other-campaign",url:"/phone-pilot-test.webm",durationMs:4000,targetPlays:1,confirmedPlays:0,
          partialPlayMs:2000,expiresAt:new Date(now+30_000).toISOString(),
        }});
        if (++liveCheckCount===1) {
          liveFirstAt=now;
          assert.equal(body.currentLeaseId,undefined,"First ad does not wait for a standby lookup");
          return json({location:"inside",playerLocked:operatorLocked,locationValidForMs:20_000,lease:{
            id:"live-first",orderId:"campaign",url:"/phone-pilot-test.webm",durationMs:4000,targetPlays:1,confirmedPlays:0,
            expiresAt:new Date(now+6_500).toISOString(),
          }});
        }
        if(!warmSent&&body.currentLeaseId==="live-first"){
          warmSent=true;
          return json({location:"inside",retained:{id:"live-first",yieldAfterClip:false},playerLocked:operatorLocked,locationValidForMs:20_000,lease:null,
           nextLease:{id:"live-next",predecessorId:"live-first",orderId:"other-campaign",url:"/phone-pilot-test.webm",durationMs:4000,targetPlays:1,confirmedPlays:0,
            partialPlayMs:2000,startsAt:new Date(liveFirstAt+3_600).toISOString(),startBy:new Date(liveFirstAt+10_000).toISOString(),
            expiresAt:new Date(now+30_000).toISOString()}});
        }
        return json({location:"inside",keepCurrent:true,lease:null,playerLocked:operatorLocked,locationValidForMs:16_000});
      }
      lease ??= {id:"test-lease",orderId:null,url:"/phone-pilot-test.webm",expiresAt:new Date(Date.now() + 30_000).toISOString(),durationMs:4000};
      return json({location,lease:serveLease?lease:null,playerLocked:operatorLocked,locationValidForMs});
    }
    if (endpoint.endsWith("/complete")) {
      if (live && body.leaseId === "live-first") {
        assert.equal(body.completedPlays,1);
        if (++liveReceiptAttempts === 1) return json({error:{code:"UNAVAILABLE",message:"Synthetic transient outage"}},503);
        liveReceipt = true;
        await new Promise(resolve=>setTimeout(resolve,4_000)); // Response arrives after the first lease deadline.
        liveReceiptReleased = true;
      } else if (live) {
        assert.deepEqual(body,{token,leaseId:"live-next",completedPartial:true});
        assert.equal(liveReceipt,true,"A standby receipt requires a committed predecessor");
        partialReceipt = true;
      } else assert.equal(body.leaseId,"test-lease");
    }
    return json({ok:true});
  });
  const delivery = await page.goto("/driver/delivery");
  assert.match(delivery.headers()["permissions-policy"], /geolocation=\(\)/);
  const linked=page.getByRole("complementary",{name:"Linked Screen Portal"});
  await linked.getByText("Prayagraj Phone 01").waitFor();
  await linked.getByText("Not paired",{exact:true}).waitFor();
  const entry = linked.getByRole("link",{name:"Open Screen Portal"});
  const navigated = page.waitForResponse(response => response.request().resourceType() === "document" && new URL(response.url()).pathname === playerRoute);
  await entry.click();
  const player = await navigated;
  assert.match(player.headers()["permissions-policy"], /geolocation=\(self\)/);
  assert.equal(player.headers()["referrer-policy"], "no-referrer");
  await page.getByRole("heading",{name:"Playback console"}).waitFor();
  assert.equal(await page.getByRole("button",{name:"Open menu",exact:true}).count(),0);
  assert.equal(await page.getByRole("navigation",{name:"Driver partner portal",exact:true}).count(),0);
  const manifest=await page.request.get("/phone-player.webmanifest");
  assert.equal((await manifest.json()).start_url,playerRoute);
  assert.equal(await page.locator('link[rel="manifest"]').getAttribute("href"), "/phone-player.webmanifest");
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),"No horizontal scrolling on a mobile viewport");
  const install = page.getByRole("button",{name:"Install Screen App",exact:true});
  await install.click();
  await page.getByRole("status").filter({hasText:"Add to Home screen"}).waitFor();
  await page.evaluate(() => {
    const offer = new Event("beforeinstallprompt",{cancelable:true});
    offer.prompt = async () => { window.dispatchEvent(new Event("appinstalled")); };
    offer.userChoice = Promise.resolve({outcome:"accepted"});
    window.dispatchEvent(offer);
  });
  await install.click();
  await install.waitFor({state:"detached"});
  assert.equal(requests.length,0,"Entering the player doesn't request location or start playback");
  await page.getByLabel("Pairing code").fill(code.toLowerCase());
  await page.getByRole("button",{name:"Pair phone"}).click();
  await page.getByText("Prayagraj Phone 01",{exact:true}).waitFor();
  await context.setGeolocation({latitude:25.4358,longitude:81.8463,accuracy:20});
  await page.getByRole("button",{name:"Start test session"}).click();
  await page.getByText("Inside test area",{exact:true}).waitFor();
  assert.deepEqual(await page.evaluate(()=>window.__pilotWake),{acquired:0,released:0},"Start does not lock the screen before consent");
  // Mobile browsers may reject full-screen and native orientation lock. The fallback still shows landscape.
  await page.evaluate(() => {
    document.querySelector(".bma-phone-stage").requestFullscreen = () => Promise.reject(new Error("Fullscreen unavailable"));
  });
  await page.getByRole("button",{name:"Lock player",exact:true}).click();
  if (await page.evaluate(() => matchMedia("(orientation:portrait) and (any-pointer:coarse)").matches)) {
    assert.equal(await page.locator(".bma-phone-surface").evaluate(element => {
      const angle = new DOMMatrix(getComputedStyle(element).transform);
      return Math.abs(angle.b - 1) < 0.01;
    }), true, "Locked player rotates in a portrait mobile browser without native fullscreen");
  }
  await page.getByText("Screen wake lock is on for this session.",{exact:true}).waitFor();
  await page.locator('video[src="/phone-pilot-test.webm"]').waitFor();
  await page.getByText("1 completed play recorded in this session",{exact:true}).waitFor({timeout:12_000});
  assert.equal(requests.filter(req=>req.endpoint.endsWith("/complete")).length,1);
  assert.equal(await page.locator("video").count(),0);
  assert.equal(await page.getByRole("button",{name:"Unlock player",exact:true}).count(),0);
  assert.equal(operatorLocked,true);
  operatorLocked = false; // Admin releases lock, communicated by the next check-in.
  await page.getByRole("button",{name:"Lock player",exact:true}).waitFor();
  await page.getByRole("button",{name:"Lock player",exact:true}).click();
  await page.getByText("Screen wake lock is on for this session.",{exact:true}).waitFor();
  assert.equal(await page.evaluate(key=>[JSON.stringify(localStorage),JSON.stringify(sessionStorage)].some(value=>value.includes(key)),token),false);

  // A synthetic visibility event covers the same handler Android invokes when locking or switching apps.
  await page.evaluate(()=>{
    Object.defineProperty(document,"visibilityState",{configurable:true,value:"hidden"});
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await page.getByText("Session stopped because the player is no longer visible.",{exact:true}).waitFor();
  assert.deepEqual(await page.evaluate(()=>window.__pilotWake),{acquired:2,released:2});
  assert.equal(await page.locator("video").count(),0);
  assert.equal(requests.filter(req=>req.endpoint.endsWith("/complete")).length,1);
  await page.waitForRequest(req=>req.url().endsWith("/player/stop") && req.method()==="POST",{ timeout:1000 }).catch(()=>{});
  assert.equal(requests.filter(req=>req.endpoint.endsWith("/stop")).length,1);
  await page.evaluate(()=>Reflect.deleteProperty(document,"visibilityState"));
  location = "outside";
  await context.setGeolocation({latitude:25.4358,longitude:81.8463,accuracy:20});
  await page.getByRole("button",{name:"Start test session"}).click();
  await page.getByText("Outside test area",{exact:true}).waitFor();
  assert.equal(await page.locator("video").count(),0,"Outside area denies even a returned lease");
  await page.getByRole("button",{name:"Stop playback"}).click();
  await page.reload();
  await page.getByRole("button",{name:"Start test session"}).waitFor();
  await page.getByText("Player lock saved.",{exact:false}).waitFor();
  assert.equal(await page.locator("video").count(),0,"Reload remembers pairing and Admin lock, but never auto-resumes playback");
  assert.equal(await page.getByRole("button",{name:"Pair phone"}).count(),0);
  // No campaign starts on stale GPS, but the visible locked session reconnects itself.
  location = "inside";
  locationValidForMs = 700;
  serveLease = false;
  await page.getByRole("button",{name:"Start test session"}).click();
  await page.getByText("Inside test area",{exact:true}).waitFor();
  await page.locator(".bma-phone-stage").getByText("Waiting for GPS signal",{exact:true}).waitFor();
  assert.equal(await page.getByRole("button",{name:"Start test session"}).count(),0);
  assert.equal(await page.getByText("Only Admin can unlock this player.",{exact:true}).count(),1);
  assert.equal(await page.locator("video").count(),0);
  locationValidForMs=15_000;
  await page.getByText("Inside test area",{exact:true}).waitFor();
  assert.equal(requests.filter(req=>req.endpoint.endsWith("/complete")).length,1,"Retry cannot register another play");
  await page.getByRole("button",{name:"Stop playback"}).click();
  const priorReads=playerReads;
  role="advertiser";
  await page.goto(playerRoute);
  await page.getByText("Sign in with the Driver ID for the account linked to this screen.",{exact:true}).waitFor();
  assert.equal(playerReads,priorReads);
  assert.equal(await page.getByRole("button",{name:"Pair phone"}).count(),0);
  role=null;
  await page.goto(playerRoute);
  const signIn=page.getByRole("button",{name:"Sign in as driver",exact:true});
  await page.getByLabel("Driver ID").fill(accountId.toLowerCase());
  await page.getByLabel("Password",{exact:true}).fill("wrong-password");
  await signIn.click();
  await page.getByText("Couldn’t sign in with that Driver ID and password.",{exact:false}).waitFor();
  assert.equal(await page.getByText("Backend-only detail",{exact:true}).count(),0);
  await page.getByLabel("Password",{exact:true}).fill("test-password");
  await signIn.click();
  await page.getByRole("button",{name:"Start test session"}).waitFor();
  assert.equal(new URL(page.url()).pathname,playerRoute);
  assert.deepEqual(authRequests.map(entry=>Object.keys(entry).sort()),[["driverAccountId","password"],["driverAccountId","password"]]);
  pilotEnabled = false;
  paired = false;
  operatorLocked = false;
  await page.reload();
  await page.getByText("No phone pilot is available for this driver yet.",{exact:false}).waitFor();
  await page.getByRole("button",{name:"Use a different Driver ID",exact:true}).click();
  await page.getByRole("heading",{name:"Screen Portal sign-in"}).waitFor();
  await page.getByLabel("Driver ID").fill(accountId);
  await page.getByLabel("Password",{exact:true}).fill("test-password");
  await signIn.click();
  await page.getByRole("button",{name:"Pair phone"}).waitFor();
  // The live Bike Bag canvas is portrait even when fullscreen isn't available.
  live = true;
  paired = true;
  operatorLocked = false;
  await context.setGeolocation({latitude:25.4358,longitude:81.8463,accuracy:20});
  await page.reload();
  await page.getByRole("button",{name:"Start playback",exact:true}).waitFor();
  const stage = page.locator(".bma-phone-stage");
  assert.equal(await stage.evaluate(element => getComputedStyle(element).aspectRatio),"9 / 16");
  await page.evaluate(() => {
    document.querySelector(".bma-phone-stage").requestFullscreen = () => Promise.reject(new Error("Fullscreen unavailable"));
  });
  const firstReceipt = page.waitForResponse(response =>
    response.ok() && response.url().endsWith("/player/complete") && response.request().postDataJSON().leaseId==="live-first");
  await page.getByRole("button",{name:"Start playback",exact:true}).click();
  const liveLock = page.waitForResponse(response => response.ok() && response.url().endsWith("/player/lock"));
  await page.getByRole("button",{name:"Lock player",exact:true}).click();
  await liveLock;
  assert.equal(await page.locator(".bma-phone-surface").evaluate(element => getComputedStyle(element).transform),"none");
  const visibleClip=stage.locator('video[aria-label="Approved clip"]');
  await visibleClip.waitFor();
  assert.equal(await stage.locator(".bma-phone-lock-controls").count(),0,"Locked live ads never show operator status or controls");
  assert.equal(await page.getByRole("button",{name:"Stop playback",exact:true}).count(),0);
  assert.equal(operatorLocked,true,"The clean display still saves the Admin-managed lock");
  const buffered=stage.locator(".bma-phone-standby-video");
  await buffered.waitFor({state:"attached"});
  assert.equal(warmSent,true);
  await buffered.evaluate(element=>element.setAttribute("data-buffer-proof","yes"));
  const lastPartial=page.waitForResponse(response=>
    response.ok()&&response.url().endsWith("/player/complete")&&response.request().postDataJSON().completedPartial===true);
  await stage.locator('video[aria-label="Approved clip"][data-buffer-proof="yes"]').waitFor({timeout:10_000});
  assert.equal(liveReceiptReleased,false,"The same buffered element starts before the preceding receipt reply");
  assert.equal(await page.locator(".bma-phone-standby").count(),0,"No waiting screen on a buffered ad handoff");
  assert.equal(await visibleClip.evaluate(element=>getComputedStyle(element).objectFit),"contain");
  await firstReceipt;
  assert.equal(liveReceiptAttempts,2,"A temporary outage retries the same scheduled playback receipt");
  await lastPartial;
  await page.getByText("1 completed play recorded in this session",{exact:true}).waitFor();
  assert.equal(await page.getByText("Some repeats couldn’t be confirmed.",{exact:false}).count(),0);
  await stage.getByText("No approved ad ready",{exact:true}).waitFor();
  liveLocation="outside";
  await context.setGeolocation({latitude:25.4358,longitude:81.8463,accuracy:20});
  await stage.getByText("Outside service area",{exact:true}).waitFor();
  assert.equal(await visibleClip.count(),0);
  const loss=page.waitForResponse(async response=>response.ok()&&response.url().endsWith("/player/check-in")&&
    (await response.json()).data.location==="unavailable");
  liveLocation="unavailable";
  await context.setGeolocation({latitude:25.4358,longitude:81.8463,accuracy:20});
  await loss;
  await stage.getByText("Outside service area",{exact:true}).waitFor();
  assert.equal(await visibleClip.count(),0,"An imprecise fix cannot clear the last verified outside status or start media");
  liveLocation="inside";
  await context.setGeolocation({latitude:25.4358,longitude:81.8463,accuracy:20});
  await stage.getByText("No approved ad ready",{exact:true}).waitFor();
  await context.close();
  console.log("Standalone Screen Portal: driver role, linked status, scoped location policy, real video end, no duplicate proof, hidden/outside fail-closed, mobile layout");
} finally {
  await browser.close();
}
