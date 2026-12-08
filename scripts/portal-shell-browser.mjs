// M3 shared portal shell: per-role browser checks with intercepted backend responses.
// Proves the shell keeps the portals' session, role and sign-out behaviour.
//
//   BASE_URL=http://127.0.0.1:3101 npm run test:portal-shell
//
// Set PW_CHROMIUM_PATH to use a specific Chromium binary.
import assert from "node:assert/strict";
import {launchBrowser} from "./browser-engine.mjs";
import {saveBrowserEvidence} from "./browser-evidence.mjs";
import { AxeBuilder } from "@axe-core/playwright";
import {portalHome,ADMIN_LOGIN} from "../src/lib/admin-paths.mjs";

const BASE = process.env.BASE_URL || "http://127.0.0.1:3101";
const uid = "11111111-1111-4111-8111-111111111111";
const csrf = "c".repeat(64);

const roles = {
  advertiser: {
    portal: "Advertiser portal",
    gateTitle: "Secure advertiser access",
    signIn: "Sign in",
    wrongRoleMessage: "This account cannot access the advertiser portal.",
    navCount: 11,
    rootTitle: "Dashboard",
    next: { label: "My campaigns", href: "/advertiser/campaigns" },
  },
  driver: {
    portal: "Driver partner portal",
    gateTitle: "Live session required",
    signIn: "Secure sign in",
    wrongRoleMessage: "Your authenticated account does not have access to the driver portal.",
    navCount: 14,
    rootTitle: "Today",
    next: { label: "Earnings", href: "/driver/earnings" },
  },
  admin: {
    portal: "Admin portal",
    gateTitle: "Secure Admin access",
    signIn: "Secure Admin sign in",
    wrongRoleMessage: "This account has no Admin permission.",
    navCount: 20,
    rootTitle: "Dashboard",
    next: { label: "Users and roles", href: "/0000BMA0/admin/users" },
  },
};

const browser=await launchBrowser();

/** A context whose backend answers as `sessionRole` (null = signed out). */
async function portalContext(sessionRole, viewport = { width: 1440, height: 900 }) {
  const context = await browser.newContext({ viewport });
  const state = { sessionRole, requests: [], logout: null };
  await context.route("**/api/backend/**", async (route) => {
    const r = route.request();
    const path = new URL(r.url()).pathname.replace("/api/backend", "");
    const method = r.method();
    state.requests.push(method + " " + path);
    const json = (status, data) =>
      route.fulfill({
        status,
        contentType: "application/json",
        headers: { "cache-control": "no-store" },
        body: JSON.stringify({ data }),
      });
    const failed = (status, code) =>
      route.fulfill({
        status,
        contentType: "application/json",
        body: JSON.stringify({ error: { code, message: code } }),
      });
    if (path === "/auth/session") {
      if (state.releaseSession) await state.releaseSession;
      if (!state.sessionRole) return failed(401, "UNAUTHENTICATED");
      return json(200, {
        userId: uid,
        role: state.sessionRole,
        csrfToken: csrf,
        advertiserKycApproved: state.sessionRole === "advertiser",
        expiresAt: "2028-01-01T00:00:00Z",
      });
    }
    if (state.geo && state.sessionRole==="admin"){
      if (path==="/public/pilot-city") return json(200,{city:{id:uid,slug:"lucknow",name:"Lucknow",timeZone:"Asia/Kolkata"}});
      if (path==="/admin/cities") return json(200,[
        {id:uid,name:"Lucknow",slug:"lucknow",state:"published",regionCode:"UP",timeZone:"Asia/Kolkata"},
        {id:"22222222-2222-4222-8222-222222222222",name:"Prayagraj",slug:"prayagraj",state:"published",regionCode:"UP",timeZone:"Asia/Kolkata"},
      ]);
      if (path==="/admin/zones"||path==="/admin/locations") return json(200,[]);
    }
    if (state.pricing && state.sessionRole==="admin"){
      if(path==="/auth/admin-security")return json(200,{mfaVerified:state.pricing.verified,mfaAvailable:true,mfaRequired:false});
      if(path==="/auth/login"&&method==="POST"){
        state.pricing.requested=r.postDataJSON().verifyAdminAuthenticator===true;
        return json(202,{challengeId:uid,ticket:"challenge-fixture"});
      }
      if(path==="/auth/mfa/verify"&&method==="POST"&&state.pricing.requested){
        state.pricing.verified=r.postDataJSON().code==="123456";
        return json(201,{});
      }
      if(path==="/public/pilot-city")
        return json(200,{city:{id:uid,slug:"lucknow",name:"Lucknow",timeZone:"Asia/Kolkata"}});
      if(path==="/admin/cities")return json(200,[{id:uid,name:"Lucknow",state:"published"}]);
      if(path==="/admin/zones")return json(200,[{id:uid,cityId:uid,name:"Fixture area",state:"published"}]);
      if(path==="/admin/campaign-slots/rates")
        return json(200,{rates:[{areaId:uid,durationSeconds:10,pricePaise:300,updatedAt:"2026-12-06T10:00:00Z"}]});
      if(path==="/pricing/rules")return json(200,[]);
      if(path==="/admin/pricing/tax-policies"){
        if(method==="POST"){
          if(r.headers()["x-csrf-token"]!==csrf)return failed(403,"FORBIDDEN");
          state.pricing.tax={id:uid,...r.postDataJSON()};
          return json(201,state.pricing.tax);
        }
        return json(200,state.pricing.tax?[state.pricing.tax]:[]);
      }
    }
    if (!state.sessionRole) return failed(401, "UNAUTHENTICATED");
    if (path === "/auth/logout" && method === "POST") {
      state.logout = { csrf: r.headers()["x-csrf-token"] };
      if (state.failLogout) return failed(503, "Logout temporarily unavailable");
      state.sessionRole = null;
      return json(200, {});
    }
    if (path === "/businesses") return json(200, [{ id: uid, displayName: "Business Example" }]);
    if (path === "/admin/workflow-progress") {
      if(state.sessionRole!=="admin"||method!=="GET")return failed(403,"FORBIDDEN");
      const when="2026-12-06T10:00:00Z";
      return json(200,{limit:100,truncated:false,rows:[{userId:uid,accountName:"Sample Advertiser",workflow:"onboarding",step:"terms",observedAt:when,issue:"upload_failed",issueAt:when,issueStep:"documents"}]});
    }
    if (path === "/admin/bma") {
      if(state.sessionRole!=="admin"||method!=="GET")return failed(403,"FORBIDDEN");
      return json(200,{account:{id:uid,displayName:"Sample Advertiser",accountCode:"BMA-UTT-LKW-ADV-000001",status:"active",canGrant:true},balance:"500",asOf:"2026-12-06T10:00:00Z",nextExpiry:null,availableBySource:{signup:"0",referral:"500",admin:"0"},adjustments:[],olderAdjustments:false,grantPolicyReady:true,adjustmentLimits:{grant:1000000,deduct:10000}});
    }
    if (path === "/admin/review-queue-summary") {
      if (state.sessionRole !== "admin" || method !== "GET") return failed(403,"FORBIDDEN");
      return json(200,{asOf:"2026-12-06T10:00:00.000Z",campaigns:{count:1,capped:false},
        creatives:{count:100,capped:true},drivers:{count:0,capped:false},advertisers:{count:2,capped:false}});
    }
    if (path === "/admin/audit-events" || path === "/admin/audit-events/export") {
      if (state.sessionRole !== "admin") return failed(403,"FORBIDDEN");
      const query = new URL(r.url()).searchParams;
      if (path.endsWith("/export")) {
        state.auditExport = Object.fromEntries(query);
        return route.fulfill({status:200,contentType:"text/csv",body:"action\nadmin.audit_exported\n"});
      }
      state.auditFilters = Object.fromEntries(query);
      return route.fulfill({status:200,contentType:"application/json",body:JSON.stringify({
        data:[],meta:{nextCursor:null},
      })});
    }
    if (path === "/campaigns" && state.sessionRole==="admin") {
      return route.fulfill({status:200,contentType:"application/json",body:JSON.stringify({
        data:[{id:uid,title:"Review campaign fixture",ownerBusinessId:uid,creativeId:uid,
          status:"submitted",revision:1,submissionNumber:1,startDate:"2026-12-10",endDate:"2026-12-12",reviewReason:null}],meta:{nextCursor:null},
      })});
    }
    if (path === "/campaigns/"+uid && state.sessionRole==="admin")
      return json(200,{id:uid,title:"Review campaign fixture",ownerBusinessId:uid,creativeId:uid,
        status:"submitted",revision:1,submissionNumber:1,startDate:"2026-12-10",endDate:"2026-12-12",reviewReason:null});
    if (path === "/admin/users" && state.sessionRole === "admin" && method === "GET") {
      const search = new URL(r.url()).searchParams.get("search");
      const email = "sample.advertiser@example.test";
      state.accountSearch = search;
      return route.fulfill({status:200,contentType:"application/json",body:JSON.stringify({
        data:!search || email.includes(search)?[{id:uid,displayName:"Sample Advertiser",email,role:"advertiser",status:"active",verified:true,createdAt:"2026-12-06T10:00:00Z"}]:[],
        meta:{nextCursor:null},
      })});
    }
    if (path === "/admin/reports")
      return json(200, {
        period: { from: "2026-10-01", to: "2026-10-31", timezone: "UTC" },
        counts: { newUsers: 1 },
        financial: {},
        currency: "INR",
      });
    if (path === "/drivers/me") return json(200, { id: uid, displayName: "Driver Example" });
    if (state.driverCityDraft && state.sessionRole==="driver"){
      if(path==="/drivers/onboarding-cities")return json(200,[
        {id:uid,slug:"lucknow",name:"Lucknow"},
        {id:"22222222-2222-4222-8222-222222222222",slug:"prayagraj",name:"Prayagraj"},
      ]);
      if(path==="/drivers/applications"&&method==="GET")return json(200,[state.driverCityDraft]);
      const applicationPath="/drivers/applications/"+uid;
      if(state.driverAgreementFixture){
        if(path===applicationPath+"/agreement"&&method==="GET")return json(200,state.driverAgreementFixture);
        if(path===applicationPath+"/accept-agreement"&&method==="POST"){
          assert.equal(r.headers()["x-csrf-token"],csrf);
          const publication=state.driverAgreementFixture.publication;
          assert.deepEqual(r.postDataJSON(),{templateVersion:publication.templateVersion,templateSha256:publication.templateSha256,
            privacyVersion:publication.privacyVersion,acceptAgreement:true,privacyConsent:true});
          assert.equal(state.driverCityDraft.agreementTemplateVersion,publication.templateVersion);
          state.driverAgreementFixture.accepted=true;
          return json(201,{acceptedAt:"2026-12-07T08:00:00Z"});
        }
        if(path===applicationPath+"/submit"&&method==="POST"){
          assert.ok(r.headers()["idempotency-key"]);
          assert.equal(state.driverAgreementFixture.accepted,true);
          assert.equal(state.driverCityDraft.confirmedReadiness,true);
          const isPrivateTest=state.driverAgreementFixture.publication.internalTest===true;
          state.driverCityDraft={...state.driverCityDraft,version:4,...(isPrivateTest?
            {state:"draft",internalTestSubmittedAt:"2026-12-07T08:00:00Z"}:{state:"submitted",submittedAt:"2026-12-07T08:00:00Z"})};
          return json(201,state.driverCityDraft);
        }
        if(path===applicationPath&&method==="PATCH"){
          const input=r.postDataJSON();
          if(input.step===4){
            assert.deepEqual(input,{step:4,expectedVersion:1,agreementTemplateVersion:"fixture-driver-v1"});
            state.driverCityDraft={...state.driverCityDraft,agreementTemplateVersion:input.agreementTemplateVersion,completedStep:4,version:2};
          }else{
            assert.equal(state.driverAgreementFixture.accepted,true);
            assert.deepEqual(input,{step:5,expectedVersion:2,confirmedReadiness:true});
            state.driverCityDraft={...state.driverCityDraft,confirmedReadiness:true,completedStep:5,version:3};
          }
          return json(200,state.driverCityDraft);
        }
      }
      if(path===applicationPath&&method==="PATCH"){
        assert.equal(r.headers()["x-csrf-token"],csrf);
        const input=r.postDataJSON();
        assert.deepEqual(input,{step:1,expectedVersion:1,city:"Prayagraj",experience:"new",
          accountPlace:{state:"UP",city:"Lucknow"}});
        state.driverCityDraft={...state.driverCityDraft,city:input.city,experience:input.experience,version:2,completedStep:1};
        return json(200,state.driverCityDraft);
      }
    }
    if(method==="POST"&&state.sessionRole==="driver"&&state.driverPrivacy){
      if(path==="/drivers/trips/"+uid+"/stop"){
        assert.equal(r.headers()["x-csrf-token"],csrf);
        assert.deepEqual(r.postDataJSON(),{});
        state.driverPrivacy.open=false;
        return json(200,{id:uid,stopped:true});
      }
      if(path==="/drivers/vehicles/"+uid+"/gps-consent/revoke"){
        assert.equal(r.headers()["x-csrf-token"],csrf);
        assert.deepEqual(r.postDataJSON(),{});
        state.driverPrivacy.consent=false;state.driverPrivacy.open=false;
        return json(200,{revokedGrants:1,purgedSamples:0});
      }
    }
    if (path === "/drivers/me/operations") return json(200, {
      asOf:"2026-12-06T10:00:00Z",
      gps:{purposeVersion:null,vehicles:state.driverPrivacy?[{vehicleId:uid,vehicle:"Driver fixture bike",
        screenId:uid,openTripId:state.driverPrivacy.open?uid:null,
        consent:state.driverPrivacy.consent?{purposeVersion:"synthetic-pilot-v1",expiresAt:"2026-12-07T09:00:00Z"}:null}]:[]},
      screens:[{id:uid,state:"paired",placement:"bike_rear",vehicle:"Driver fixture bike",lastCheckIn:"2026-12-06T10:00:00Z"}],
      trips:[{id:uid,state:"ended",placement:"bike_rear",vehicle:"Driver fixture bike",startedAt:"2026-12-06T09:00:00Z",
        endedAt:"2026-12-06T10:00:00Z",verifiedPlays:2}],
      assignments:[{id:uid,state:"scheduled",placement:"bike_rear",vehicle:"Driver fixture bike",startsAt:"2026-12-06T10:00:00Z",
        endsAt:"2026-12-06T11:00:00Z",timeZone:"Asia/Kolkata"}],
    });
    return json(200, []);
  });
  const page = await context.newPage();
  return { context, page, state };
}

async function noOverflow(page, label) {
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1,
  );
  const hints=overflow?await page.evaluate(()=>Array.from(document.querySelectorAll("body *"))
    .filter(e=>{const b=e.getBoundingClientRect();return b.width>0&&b.right>document.documentElement.clientWidth+1&&getComputedStyle(e).position!=="absolute";})
    .slice(0,6).map(e=>e.tagName+"."+String(e.className).slice(0,60))):[];
  assert.equal(overflow, false, "horizontal overflow: " + label + " " + hints.join(", "));
}

async function axeClean(page, label) {
  const result = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
    .analyze();
  const serious = result.violations.filter((v) => ["serious", "critical"].includes(v.impact));
  await saveBrowserEvidence(page, label, { violations: result.violations });
  assert.deepEqual(
    serious.map((v) => v.id),
    [],
    "axe serious/critical on " + label,
  );
}

let checks = 0;
const pass = (msg) => {
  checks++;
  console.log("ok   " + msg);
};

try {
  {
    const {context,page,state}=await portalContext("driver",{width:390,height:844});
    state.driverCityDraft={id:uid,state:"draft",completedStep:0,version:1,city:null,experience:null,
      vehicleId:null,vehicleCategory:null,screenChoice:null,agreementTemplateVersion:null,confirmedReadiness:false,
      submittedAt:null,createdAt:"2026-12-07T08:00:00Z",updatedAt:"2026-12-07T08:00:00Z"};
    await page.goto(BASE+"/driver/onboarding");
    const launchCity=page.getByRole("combobox",{name:/Launch city/});
    await launchCity.locator('option[value="Prayagraj"]').waitFor({state:"attached"});
    assert.deepEqual(await launchCity.locator("option:not([disabled])").allTextContents(),["Lucknow","Prayagraj"]);
    await launchCity.selectOption("Prayagraj");
    await page.getByLabel("Home state or union territory").selectOption("UP");
    await page.getByLabel("Home city").fill("Lucknow");
    await page.getByRole("radio",{name:"New to driving for work"}).check();
    assert.equal(await launchCity.inputValue(),"Prayagraj","Loading the draft must not reset a chosen launch city");
    await page.getByRole("button",{name:"Save and continue"}).click();
    await page.getByText("Prayagraj, new to driving for work",{exact:true}).waitFor();
    await noOverflow(page,"driver launch city 390");
    await context.close();
    pass("driver: Prayagraj is selectable and saves separately from home city");
  }
  for(const internalTest of [false,true]){
    const {context,page,state}=await portalContext("driver",{width:390,height:844});
    state.driverCityDraft={id:uid,state:"draft",completedStep:3,version:1,city:"Prayagraj",experience:"new",
      vehicleId:uid,vehicleCategory:"bike",screenChoice:"Bike bag screen",agreementTemplateVersion:null,confirmedReadiness:false,
      submittedAt:null,createdAt:"2026-12-07T08:00:00Z",updatedAt:"2026-12-07T08:00:00Z"};
    state.driverAgreementFixture={publication:null,accepted:false};
    await page.goto(BASE+"/driver/onboarding");
    await page.getByText("BlinkMyAd hasn’t published the partner agreement and privacy notice yet.",{exact:true}).waitFor();
    assert.equal(await page.getByRole("button",{name:"Submit for review"}).count(),0);
    await page.getByRole("button",{name:"Preview steps 4 and 5"}).click();
    const preview=page.getByRole("region",{name:"Onboarding preview · test only"});
    await preview.getByRole("checkbox",{name:"I reviewed the sample agreement."}).check();
    await preview.getByRole("checkbox",{name:"I reviewed the sample privacy notice."}).check();
    await preview.getByRole("button",{name:"Continue preview"}).click();
    const documentsNext=preview.getByRole("button",{name:"Continue to final check"});
    assert.equal(await documentsNext.isDisabled(),true);
    const file={name:"fixture.pdf",mimeType:"application/pdf",buffer:Buffer.from("%PDF-synthetic-no-personal-content")};
    await preview.getByLabel("Driving licence file").setInputFiles(file);
    await preview.getByLabel("PAN card file").setInputFiles(file);
    await preview.getByLabel("Masked Aadhaar file (optional)").setInputFiles(file);
    await preview.getByLabel("Account holder",{exact:true}).fill("Fixture only");
    await preview.getByLabel("IFSC",{exact:true}).fill("ZZZZ0123456");
    await preview.getByLabel("Account number",{exact:true}).fill("012345678901");
    await preview.getByLabel("Confirm account number",{exact:true}).fill("012345678902");
    await documentsNext.click();
    await preview.getByRole("alert").getByText("Account numbers don’t match.",{exact:true}).waitFor();
    await preview.getByLabel("Confirm account number",{exact:true}).fill("012345678901");
    await documentsNext.click();
    assert.equal(await preview.getByLabel("Account number",{exact:true}).count(),0,"Sensitive inputs are cleared before review");
    assert.equal(state.requests.some(request=>/bank-details|documents\/upload-intents/.test(request)),false,"The preview must never send identity or bank data");
    await preview.getByRole("checkbox",{name:"I checked my details for this test."}).check();
    await preview.getByRole("button",{name:"Simulate submission"}).click();
    await preview.getByText("Preview complete. No application was submitted.").waitFor();
    await page.reload();
    await page.getByRole("button",{name:"Preview steps 4 and 5"}).click();
    await preview.getByText("Preview complete. No application was submitted.").waitFor();
    const previewStorage=await page.evaluate(()=>Object.entries(sessionStorage).filter(([key])=>key.startsWith("bma-driver-preview-step:")).map(([,value])=>value));
    assert.deepEqual(previewStorage,["done"],"Only a checkpoint is cached; no bank or document data");
    assert.equal(state.driverCityDraft.state,"draft");
    assert.equal(state.requests.some(request=>/^(PATCH|POST) .*drivers\/applications/.test(request)),false,
      "The test preview must not create a consent receipt or submit an application");
    await preview.getByRole("button",{name:"Close preview"}).click();
    state.driverAgreementFixture.publication={templateVersion:"fixture-driver-v1",templateSha256:"a".repeat(64),
      privacyVersion:"fixture-privacy-v1",agreementText:"Synthetic driver fixture, never production terms.",privacyText:"Synthetic privacy fixture.",internalTest};
    await page.reload();
    await page.getByText("Synthetic driver fixture, never production terms.",{exact:true}).waitFor();
    const accept=page.getByRole("button",{name:internalTest?"Confirm test terms and continue":"Accept and continue"});
    await page.getByRole("checkbox",{name:internalTest?"I understand this is only an onboarding test.":"I have read and accept the driver partner agreement."}).check();
    assert.equal(await accept.isDisabled(),true);
    await page.getByRole("checkbox",{name:internalTest?/I have read the private test notice/:/I have read the driver privacy notice/}).check();
    await accept.click();
    const submit=page.getByRole("button",{name:internalTest?"Submit test application":"Submit for review"});
    await submit.waitFor();
    assert.equal(await submit.isDisabled(),true);
    await page.getByRole("checkbox",{name:/I confirm these details are correct/}).check();
    await submit.click();
    if(internalTest){
      await page.getByRole("heading",{name:"Test onboarding submitted"}).waitFor();
      assert.equal(state.driverCityDraft.state,"draft","Private submissions stay out of real Admin review");
    }else{
      await page.getByText(/Your application has been sent/).waitFor();
      assert.equal(state.driverCityDraft.state,"submitted");
    }
    await noOverflow(page,"driver final onboarding 390");
    await context.close();
    pass(internalTest?"driver: private onboarding completion is saved without submitting a real application":"driver: unpublished agreement stays locked; verified agreement and final check submit for review");
  }
  {
    const {context,page,state}=await portalContext("driver",{width:390,height:844});
    try {
      await page.goto(BASE+"/driver/trips");
      await page.getByText(/2 verified plays/).waitFor();
      const links=page.getByRole("navigation",{name:"Driver operations"});
      await links.getByRole("link",{name:"Screens"}).click();
      await page.getByText(/Last check-in/).waitFor();
      await links.getByRole("link",{name:"Assigned ads",exact:true}).click();
      await page.getByText("Scheduled",{exact:true}).waitFor();
      await noOverflow(page,"driver operations 390");
      assert.ok(state.requests.includes("GET /drivers/me/operations"));
      assert.ok(!state.requests.some(request=>request.startsWith("POST ")),
        "Viewing driver operations must not start tracking, operate devices or initiate payouts");
      pass("driver: mobile trips, screen check-in and assignments load read-only data");
    } finally { await context.close(); }
  }
  {
    const {context,page,state}=await portalContext("driver",{width:390,height:844});
    state.driverPrivacy={open:true,consent:true};
    try {
      await page.goto(BASE+"/driver/trips");
      const privacy=page.getByRole("region",{name:"Trip privacy controls"});
      await privacy.getByRole("button",{name:"Stop trip",exact:true}).waitFor();
      assert.equal(await privacy.getByRole("button",{name:"Start trip",exact:true}).count(),0);
      assert.equal(await privacy.getByRole("button",{name:"Save consent",exact:true}).count(),0);
      assert.ok(!state.requests.some(request=>request.startsWith("POST ")),"Viewing privacy controls does not collect or mutate");
      await privacy.getByRole("button",{name:"Stop trip",exact:true}).click();
      await page.getByRole("status").filter({hasText:"Trip stopped."}).waitFor();
      await privacy.getByText("Withdraw existing consent",{exact:true}).click();
      await privacy.getByRole("button",{name:"Withdraw consent and delete location"}).click();
      await page.getByRole("status").filter({hasText:"Consent withdrawn"}).waitFor();
      assert.deepEqual(state.requests.filter(request=>request.startsWith("POST ")),[
        "POST /drivers/trips/"+uid+"/stop","POST /drivers/vehicles/"+uid+"/gps-consent/revoke",
      ]);
      await noOverflow(page,"driver privacy controls 390");
      pass("driver: withdrawal and stop remain usable while new tracking is unavailable");
    } finally { await context.close(); }
  }
  for (const [role, expect] of Object.entries(roles)) {
    const root = portalHome(role);

    // 1. Signed out: gate, sign-in link with return path, no portal chrome.
    {
      const { context, page } = await portalContext(null);
      await page.goto(BASE + root);
      await page.getByRole("heading", { level: 1, name: expect.gateTitle }).waitFor();
      const link = page.getByRole("link", { name: expect.signIn });
      assert.equal(await link.getAttribute("href"), (role==="admin"?ADMIN_LOGIN:"/login") + "?next=" + encodeURIComponent(root));
      assert.equal(await page.getByRole("navigation", { name: expect.portal }).count(), 0);
      assert.equal(await page.getByRole("button", { name: "Sign out" }).count(), 0);
      await axeClean(page, role + " gate");
      await context.close();
      pass(`${role}: signed-out visitor sees "${expect.gateTitle}" and no portal`);
    }

    // 2. Wrong role: gate with the portal's own message, no portal chrome.
    {
      const other = role === "admin" ? "advertiser" : "admin";
      const { context, page } = await portalContext(other);
      await page.goto(BASE + root);
      await page.getByRole("heading", { level: 1, name: expect.gateTitle }).waitFor();
      await page.getByRole("alert").filter({ hasText: expect.wrongRoleMessage }).waitFor();
      assert.equal(await page.getByRole("navigation", { name: expect.portal }).count(), 0);
      await context.close();
      pass(`${role}: ${other} session is refused with "${expect.wrongRoleMessage}"`);
    }

    // 3. Correct role on desktop: shell, navigation, current page, title, breadcrumbs.
    {
      const { context, page, state } = await portalContext(role);
      await page.goto(BASE + root);
      const nav = page.getByRole("navigation", { name: expect.portal });
      await nav.waitFor();
      assert.equal(await nav.getByRole("link").count(), expect.navCount, "nav link count");
      const studio=nav.getByRole("link",{name:"Design Studio",exact:true});
      assert.equal(await studio.count(),role==="advertiser"?1:0,"Studio link is advertiser-only");
      if(role==="advertiser"){
        assert.equal(await studio.getAttribute("href"),"/advertiser/design-studio");
        assert.equal(await nav.getByRole("link",{name:"Locations",exact:true}).count(),0,"Advertiser navigation omits Locations");
      }

      const current = nav.locator('[aria-current="page"]');
      assert.equal(await current.count(), 1);
      assert.equal(await current.getAttribute("href"), root);
      await page.getByRole("heading", { level: 1, name: expect.rootTitle }).waitFor();
      if (role === "driver") {
        const driverShell = page.locator(".bma-driver-portal");
        assert.equal(await driverShell.count(), 1, "Driver theme attached to portal root");
        const hero = page.locator(".bma-driver-dashboard-hero");
        await hero.waitFor();
        assert.equal(await hero.locator("img").getAttribute("src"), "/images/hero/driver-screen-portrait-bike.webp",
          "Driver hero uses uploaded BlinkMyAd vehicle artwork");
        assert.equal(await page.locator(".bma-driver-sidebar-promo").count(), 1,
          "Driver sidebar includes an onboarding shortcut");
        assert.ok(await page.locator(".bma-driver-panel").count() >= 2,
          "Driver content uses redesigned shared panels");
      }

      if (role === "admin") {
         assert.equal(await page.locator(".bma-admin-portal").count(), 1, "Admin theme attached to the portal root");
         await page.locator(".bma-admin-dashboard-hero").waitFor();
         await page.getByRole("heading",{name:"Operations desk",exact:true}).waitFor();
         await page.locator(".bma-ops-queue").getByText("100+",{exact:true}).waitFor();
         assert.equal(await page.locator(".bma-ops-load").count(),4);
         assert.equal(await page.locator(".bma-ops-load > span").evaluateAll(bars=>bars.some(bar=>bar.style.width==="100%")),true);

         assert.equal(await nav.getByRole("link",{name:"Workflow monitoring",exact:true}).getAttribute("href"),root+"/monitoring");
         assert.equal(await nav.getByRole("link",{name:"BMA credits",exact:true}).getAttribute("href"),root+"/bma");
         const period=page.getByRole("button",{name:"7 days",exact:true});
         await Promise.all([page.waitForResponse(r=>r.url().includes("/admin/reports?from=")&&r.ok()),period.click()]);
         assert.equal(await period.getAttribute("aria-pressed"),"true");
         assert.equal(await page.locator(".bma-admin-sidebar-promo").count(), 1,
           "Admin sidebar provides review queue access");
         assert.ok(await page.locator(".bma-admin-shortcut").count() >= 4,
           "Admin dashboard exposes operational quick links");
       }

       await page.getByRole("navigation", { name: "Breadcrumb" }).waitFor();
      assert.equal(
        await page
          .getByRole("link", { name: "Notifications", exact: true })
          .first()
          .getAttribute("href"),
        root + "/notifications",
      );
      await noOverflow(page, role + " 1440");
      await axeClean(page, role + " home");

      await nav.getByRole("link", { name: expect.next.label }).click();
      await page.waitForURL("**" + expect.next.href);
      await page.getByRole("heading", { level: 1, name: expect.next.label }).waitFor();
      assert.equal(
        await nav.locator('[aria-current="page"]').getAttribute("href"),
        expect.next.href,
      );
      pass(`${role}: shell renders ${expect.navCount} links, current page, title and breadcrumbs`);

      // 4. Session revalidation when the tab becomes visible still signs the user out.
      state.sessionRole = null;
      await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
      await page.getByRole("heading", { level: 1, name: expect.gateTitle }).waitFor();
      assert.equal(await page.getByRole("navigation", { name: expect.portal }).count(), 0);
      await context.close();
      pass(`${role}: expired session on tab focus returns to the gate`);
    }

    // 5. Sign out sends the CSRF token and redirects home.
    {
      const { context, page, state } = await portalContext(role);
      let allowSession;
      state.releaseSession = new Promise(resolve => { allowSession = resolve; });
      await page.goto(BASE + root);
      await page.locator("[data-portal-skeleton]").waitFor();
      assert.equal(await page.getByRole("navigation", { name: expect.portal }).count(), 0);
      assert.equal(await page.getByText(/against the backend/).count(), 0);
      allowSession();
      const signOut = page.getByRole("button", { name: "Sign out" });
      state.failLogout = true;
      await signOut.click();
      await page.getByText("Logout temporarily unavailable", { exact: true }).waitFor();
      assert.equal(new URL(page.url()).pathname, root);
      state.failLogout = false;
      await signOut.click();
      await page.waitForURL(url => url.pathname === "/");
      assert.equal(state.logout?.csrf, csrf, "logout carries CSRF token");
      await context.close();
      pass(`${role}: sign out posts /auth/logout with CSRF and redirects home`);
    }

    // 6. Mobile: menu dialog opens, traps focus, closes on Escape and on navigation.
    {
      const { context, page } = await portalContext(role, { width: 390, height: 844 });
      await page.goto(BASE + root);
      const menu = page.getByRole("button", { name: "Open menu" });
      await menu.waitFor();
      assert.equal(await page.getByRole("navigation", { name: expect.portal }).count(), 0);
      await noOverflow(page, role + " 390");
      await menu.click();
      const dialog = page.getByRole("dialog", { name: expect.portal + " menu" });
      await dialog.waitFor();
      await page.keyboard.press("Escape");
      await dialog.waitFor({ state: "detached" });
      await page.waitForTimeout(100);
      assert.equal(
        await page.evaluate(() => document.activeElement?.getAttribute("aria-label")),
        "Open menu",
        "focus returns to the menu button",
      );
      await menu.click();
      await dialog.getByRole("link", { name: expect.next.label }).click();
      await page.waitForURL("**" + expect.next.href);
      await dialog.waitFor({ state: "detached" });
      await context.close();
      pass(
        `${role}: mobile menu opens, closes on Escape with focus restored, closes on navigation`,
      );
    }
  }
  {
    const {context,page,state}=await portalContext("admin",{width:390,height:844});
    await page.goto(BASE+portalHome("admin")+"/audit");
    await page.getByLabel("From (UTC)").fill("2026-12-01");
    await page.getByRole("button",{name:"Apply filters"}).click();
    await page.getByText("Enter both dates, or leave both blank.").waitFor();
    await page.getByLabel("To (UTC)").fill("2026-12-06");
    await page.getByLabel("Exact action").fill("admin.audit_exported");
    await page.getByLabel("Exact record type").fill("audit_log");
    await page.getByRole("button",{name:"Apply filters"}).click();
    await page.getByText("No audit events match the current filters.").waitFor();
    await Promise.all([page.waitForEvent("download"),page.getByRole("button",{name:"Export matching events"}).click()]);
    const {limit,...applied}=state.auditFilters;
    assert.equal(limit,"30");
    assert.deepEqual(applied,{from:"2026-12-01",to:"2026-12-06",action:"admin.audit_exported",resourceType:"audit_log"});
    assert.deepEqual(state.auditExport,applied);
    await noOverflow(page,"admin audit filters 390");
    await context.close();
    pass("admin: audit filters and CSV use the same applied selection");
  }
  {
    const {context,page,state}=await portalContext("admin",{width:390,height:844});
    await page.goto(BASE+portalHome("admin")+"/advertisers");
    const accounts=page.getByRole("table",{name:"Accounts",exact:true});
    await accounts.getByText("sample.advertiser@example.test",{exact:true}).waitFor();
    const search=page.getByRole("searchbox",{name:"Search name or email"});
    await search.fill("sample.advertiser@example.test");
    await Promise.all([
      page.waitForResponse(r=>new URL(r.url()).searchParams.get("search")==="sample.advertiser@example.test"&&r.ok()),
      search.press("Enter"),
    ]);
    assert.equal(state.accountSearch,"sample.advertiser@example.test");
    await Promise.all([
      page.waitForResponse(r=>new URL(r.url()).pathname.endsWith("/admin/users")&&!new URL(r.url()).searchParams.has("search")&&r.ok()),
      page.getByRole("button",{name:"Clear account search"}).click(),
    ]);
    assert.equal(await search.inputValue(),"");
    assert.equal(state.accountSearch,null);
    await noOverflow(page,"admin advertiser search 390");
    await context.close();
    pass("admin: advertiser email search and reset fit mobile");
  }
  {
    const {context,page,state}=await portalContext("admin");
    await page.goto(BASE+portalHome("admin")+"/approvals");
    const workload=page.locator('dl[aria-label="Waiting for review"]');
    await workload.getByText("100+",{exact:true}).waitFor();
    assert.ok(state.requests.includes("GET /admin/review-queue-summary"));
    assert.equal(await page.getByRole("link",{name:"Open advertiser KYC queue"}).getAttribute("href"),
      portalHome("admin")+"/advertisers#advertiser-kyc-review");
    const queue=page.getByRole("region",{name:"Campaigns",exact:true});
    await queue.getByText("Review campaign fixture").waitFor();
    await page.getByRole("button",{name:"Campaigns",exact:true}).focus();
    await page.keyboard.press("Enter");
    assert.equal(await page.getByRole("region",{name:"Campaign under review"}).count(),0);
    await queue.focus();
    await page.keyboard.press("Enter");
    await page.getByRole("region",{name:"Campaign under review"}).waitFor();
    assert.equal(state.requests.some(r=>r.startsWith("POST ")),false);
    await context.close();
    pass("admin: bounded workload and queue shortcuts never submit a decision");
  }
  for (const width of [390,1440]) {
    const {context,page,state}=await portalContext("admin",{width,height:844});
    state.geo=true;
    await page.goto(BASE+portalHome("admin")+"/locations");
    const cities=page.getByRole("table",{name:"Cities",exact:true});
    const pilot=cities.getByRole("row",{name:/Lucknow/});
    await pilot.getByRole("cell",{name:/Published\s*Active pilot/}).waitFor();
    await pilot.getByRole("button",{name:"Edit",exact:true}).waitFor();
    assert.equal(await pilot.getByRole("button").count(),1);
    const other=cities.getByRole("row",{name:/Prayagraj/});
    assert.equal(await other.getByText("Active pilot",{exact:true}).count(),0);
    await other.getByRole("button",{name:"Set as pilot",exact:true}).waitFor();
    await other.getByRole("button",{name:"Delete Prayagraj",exact:true}).waitFor();
    await noOverflow(page,"admin pilot marker "+width);
    await context.close();
    pass("admin: pilot badge stays in the status column at "+width+"px");
  }
  {
    const {context,page,state}=await portalContext("admin",{width:390,height:844});
    state.pricing={verified:false};
    await page.goto(BASE+portalHome("admin")+"/pricing");
    const area=page.getByRole("list",{name:"Rates for Fixture area"});
    await area.getByText("₹3.00",{exact:true}).waitFor();
    assert.equal(await area.getByRole("button").count(),0);
    await noOverflow(page,"admin pricing 390");
    await page.getByRole("button",{name:"Add tax policy"}).click();
    await page.getByLabel("Policy version").fill("fixture-gst-01");
    await page.getByLabel("Tax rate (%)").fill("18.25");
    await page.getByLabel("Approved reference").fill("Fixture finance review");
    const form=page.locator("form").filter({has:page.getByLabel("Policy version")});
    await form.getByLabel("Valid from").fill("2027-01-01");
    await form.getByLabel("Valid to").fill("2027-12-31");
    await form.getByLabel("Activate for quotes").check();
    await page.getByRole("button",{name:"Review tax policy"}).click();
    await page.getByRole("button",{name:"Save tax policy",exact:true}).click();
    const table=page.getByRole("region",{name:"Tax policies",exact:true});
    await table.getByText("18.25%",{exact:true}).waitFor();
    assert.equal(state.pricing.tax.taxBps,1825);
    assert.equal(state.pricing.tax.active,true);
    await page.getByRole("link",{name:"Verify to edit slot rates"}).click();
    await page.getByLabel("Email",{exact:true}).fill("fixture-admin@example.invalid");
    await page.getByLabel("Password",{exact:true}).fill("FixturePass!2026");
    await page.getByRole("button",{name:"Sign in",exact:true}).click();
    await page.getByLabel("Authenticator code").fill("123456");
    await page.getByRole("button",{name:"Verify authenticator",exact:true}).click();
    await page.getByRole("button",{name:"Edit 10-second slot rate"}).waitFor();
    assert.equal(state.pricing.requested,true);
    await context.close();
    pass("admin: current slot prices, authenticator step-up and tax policy create");
  }
  {
    const {context,page,state}=await portalContext("admin",{width:390,height:844});
    await page.goto(BASE+portalHome("admin")+"/settings");
    const policies=page.getByRole("navigation",{name:"Admin policy controls"});
    await policies.getByRole("link",{name:/Pricing and tax/}).waitFor();
    assert.equal(await policies.getByRole("link",{name:/Pricing and tax/}).getAttribute("href"),
      portalHome("admin")+"/pricing");
    assert.equal(state.requests.some(r=>/^(POST|PATCH|PUT|DELETE) /.test(r)),false);
    await noOverflow(page,"admin policy controls 390");
    await context.close();
    pass("admin: policy controls link to existing guarded destinations");
  }
  {
    const {context,page,state}=await portalContext("admin",{width:390,height:844});
    await page.goto(BASE+portalHome("admin")+"/monitoring");
    await page.getByRole("heading",{name:"Workflow monitoring",exact:true}).waitFor();
    const table=page.getByRole("region",{name:"Recent advertiser workflow observations",exact:true});
    await table.getByText("Terms and review",{exact:true}).waitFor();
    await table.getByText("Upload unsuccessful",{exact:true}).waitFor();
    await table.getByRole("button",{name:/View details for Sample Advertiser/}).click();
    await page.locator("#workflow-detail").getByText(/Upload unsuccessful.*Documents and bank evidence/).waitFor();
    await page.getByLabel("Known issues only").check();
    await Promise.all([page.waitForResponse(r=>r.url().includes("issues=true")&&r.ok()),page.getByRole("button",{name:"Apply filters"}).click()]);
    await noOverflow(page,"admin workflow monitoring 390");
    await page.goto(BASE+portalHome("admin")+"/bma");
    await page.getByLabel("BMA account ID or user UUID").fill("BMA-UTT-LKW-ADV-000001");
    await page.getByRole("button",{name:"Find account"}).click();
    await page.getByText("Available BMA",{exact:true}).waitFor();
    await page.getByText("500 BMA",{exact:true}).waitFor();
    assert.equal(await page.getByLabel("BMA amount").getAttribute("max"),"1000000");
    await page.getByRole("combobox",{name:"BMA adjustment action",exact:true}).selectOption("deduct");
    assert.equal(await page.getByLabel("BMA amount").getAttribute("max"),"10000");
    assert.equal(state.requests.some(r=>/^(POST|PATCH|PUT|DELETE) .*admin/.test(r)),false);
    await noOverflow(page,"admin BMA credits 390");
    await context.close();
    pass("admin: monitor observed issues and view a BMA balance on mobile");
  }
  console.log(`\nPortal shell browser checks passed: ${checks}`);
} finally {
  await browser.close();
}

// These private-pilot workflows play real test video on the Chromium runner.
if ((process.env.PLAYWRIGHT_BROWSER ?? "chromium") === "chromium") {
  await import("./phone-pilot-driver-browser.mjs");
  await import("./phone-pilot-portals-browser.mjs");
}
