import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import type { AddressInfo } from "node:net";
import test from "node:test";
import argon2 from "argon2";
import { PrismaClient } from "@prisma/client";
import { createApp } from "../src/app.js";
import { loadConfig } from "../src/config/env.js";
import { createLogger } from "../src/lib/logger.js";
import type { AuthEmail } from "../src/modules/auth/email.js";
import { loadAuthSettings } from "../src/modules/auth/settings.js";
import {encryptTotpSecret,totpForStep} from "../src/modules/auth/mfa.js";

const dbUrl = process.env.DATABASE_URL;
if (process.env.NODE_ENV !== "test" || process.env.DB_TEST_ALLOWED !== "true" || !dbUrl) {
  throw new Error("B3 tests require disposable PostgreSQL");
}
const uri = new URL(dbUrl);
if (!["localhost", "127.0.0.1", "::1"].includes(uri.hostname) ||
    !/(^|[_-])(ci|test)([_-]|$)/.test(uri.pathname.slice(1))) {
  throw new Error("Refusing to execute B3 tests against remote/non-test database");
}
const config = loadConfig({ NODE_ENV: "test", LOG_LEVEL: "silent" });
const settings = loadAuthSettings({
  AUTH_SECRET: "ci_only_dev_test_auth_secret_32_characters_long_value",
}, config);

test("B3 register, verification, session, reset, logout and security tests", async () => {
  assert.deepEqual(config.integrations, { cloudStorage: false, cashfree: false });
  const db = new PrismaClient();
  const sent: AuthEmail[] = [];
  const app = createApp(config, createLogger(config), async () => { await db.user.count(); }, {
    db, settings, sender: async email => { sent.push(email); },
  });
  const server = app.listen(0, "127.0.0.1");
  try {
    await once(server, "listening");
    await db.$connect();
    const base = "http://127.0.0.1:" + (server.address() as AddressInfo).port + "/api/v1/auth/";
    const email = "b3-" + randomUUID().slice(0, 12) + "@example.invalid";
    const pwd = "AUniqueSecurePassphrase!2026";
    const post = (path: string, body: Record<string, unknown>, cookie?: string, csrf?: string, origin = "http://localhost:3000") => {
      const headers: Record<string, string> = { "Content-Type": "application/json", Origin: origin };
      if (cookie) headers.Cookie = cookie;
      if (csrf) headers["X-CSRF-Token"] = csrf;
      return fetch(base + path, { method: "POST", headers, body: JSON.stringify(body) });
    };
    const get = (path: string, cookie?: string) => fetch(base + path, {
      headers: cookie ? { Cookie: cookie } : {},
    });
    const registration = { email, password: pwd, role: "advertiser", displayName: "Test B3" };
    assert.equal((await post("register", { ...registration, role: "admin" })).status, 422);
    assert.equal((await post("register", registration, undefined, undefined, "https://untrusted.example")).status, 403);
    process.env.BMA_SIGNUP_CREDITS_ENABLED="true";
    process.env.BMA_PROMOTIONAL_EXPIRY="30";
    const reg = await post("register", {...registration,email:email.toUpperCase(),bmaState:"UP",bmaCity:"Prayagraj"});
    assert.equal(reg.status, 201);
    const registered = await reg.json() as { data: { challengeId: string } };
    assert.match(registered.data.challengeId, /^[0-9a-f-]{36}$/i);
    assert.equal(sent.length, 1);
    const code = sent[0]!.text.match(/Verification code: (\d{6})\b/)?.[1];
    const challengeId = registered.data.challengeId;
    assert.ok(code);
    const emailMessage = sent[0]!;
    const verificationLink = "http://localhost:3000/verify?challengeId=" + challengeId;
    assert.ok(emailMessage.text.includes(verificationLink));
    assert.doesNotMatch(emailMessage.text, /Challenge ID:/i);
    assert.ok(emailMessage.html?.includes('href="' + verificationLink + '"'));
    assert.ok(emailMessage.html?.includes(">" + code + "</p>"));
    assert.ok(emailMessage.html?.includes("expires in 10 minutes"));
    assert.doesNotMatch(emailMessage.subject, new RegExp(code));
    const user = await db.user.findUniqueOrThrow({ where: { email } });
    assert.equal(user.status, "PENDING");
    assert.equal(await db.bmaSignupCredit.count({where:{userId:user.id}}),0);
    assert.equal(user.role, "ADVERTISER");
    assert.ok(user.passwordHash?.startsWith("$argon2id$"));
    assert.equal((await post("login", { email, password: pwd })).status, 401);
    const wrongCode = code === "000000" ? "000001" : "000000";
    assert.equal((await post("verify", { challengeId: challengeId, code: wrongCode })).status, 401);
    assert.equal((await db.otpChallenge.findUniqueOrThrow({ where: { id: challengeId } })).attempts, 1);
    const verified = await post("verify", { challengeId: challengeId, code: code });
    assert.equal(verified.status,201);
    const verifiedCookie=(verified.headers.get("set-cookie")||"").split(";")[0]!;
    assert.ok(verifiedCookie);
    const bmaSession=await get("session",verifiedCookie);
    assert.equal(bmaSession.status,200);
    const {data:bma}=await bmaSession.json() as {data:{bmaAccountCode:string;signupBmaCredits:number}};
    assert.match(bma.bmaAccountCode,/^BMA-UP-IXD-ADV-[0-9]{6}$/);
    assert.equal(bma.signupBmaCredits,0,"Verified email can expose the account ID, not a signup award");
    assert.equal(await db.bmaSignupCredit.count({where:{userId:user.id}}),0);
    delete process.env.BMA_SIGNUP_CREDITS_ENABLED;
    delete process.env.BMA_PROMOTIONAL_EXPIRY;
    assert.equal((await fetch(base.replace(/auth\/$/,"")+"businesses",{headers:{Cookie:verifiedCookie}})).status,403);
    assert.equal((await post("verify", { challengeId, code })).status, 401);
    assert.equal((await post("login", { email, password: "AnotherIncorrectPassword!" })).status, 401);
    const mismatched = await fetch("http://127.0.0.1:" +
      (server.address() as AddressInfo).port + "/api/v1/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json", "Origin": "http://localhost:3000",
        "X-Login-Role": "driver" },
      body: JSON.stringify({ email, password: pwd }),
    });
    assert.equal(mismatched.status, 403);
    assert.equal((await mismatched.json() as { error: { code: string } }).error.code, "ACCOUNT_ROLE_MISMATCH");
    assert.equal(await db.session.count({ where: { userId: user.id } }), 1,
      "Wrong role must not create a second authenticated session");
    const login = await post("login", { email, password: pwd },verifiedCookie);
    assert.equal(login.status, 201);
    const cookieHeader = login.headers.get("set-cookie") || "";
    assert.match(cookieHeader, /HttpOnly/i);
    assert.match(cookieHeader, /SameSite=Lax/i);
    const cookie = cookieHeader.split(";")[0]!;
    const loginBody = await login.json() as { data: { csrfToken: string; userId: string; role: string } };
    assert.equal(loginBody.data.userId, user.id);
    assert.equal(loginBody.data.role, "advertiser");
    assert.match(loginBody.data.csrfToken, /^[a-f0-9]{64}$/);
    assert.equal((await get("session")).status, 401);
    const pendingSession=await get("session",cookie);
    assert.equal(pendingSession.status,200);
    assert.equal((await pendingSession.json() as {data:{advertiserKycApproved:boolean}}).data.advertiserKycApproved,false);
    const protectedBase=base.replace(/auth\/$/,"");
    const guarded=async(path:string,method="GET",body?:object,csrf=loginBody.data.csrfToken)=>fetch(protectedBase+path,{
      method,headers:{Cookie:cookie,Origin:"http://localhost:3000","X-CSRF-Token":csrf,
        ...(body?{"Content-Type":"application/json"}:{})},...(body?{body:JSON.stringify(body)}:{})});
    for(const path of ["me","businesses","campaigns","notifications","support/tickets"]){
      const response=await guarded(path);
      assert.equal(response.status,403,"Pending advertiser cannot access "+path);
      assert.equal((await response.json() as {error:{code:string}}).error.code,"ADVERTISER_KYC_REQUIRED");
    }
    const initialOnboarding=await guarded("me/onboarding");
    assert.equal(initialOnboarding.status,200);
    assert.equal((await initialOnboarding.json() as {data:{profileSaved:boolean}}).data.profileSaved,false);
    const onboarding={name:"Test B3",organizationType:"individual",businessName:"",industry:"Retail",
      addressLine:"Synthetic address",city:"Prayagraj",billingState:"Uttar Pradesh",postalCode:"211001"};
    assert.equal((await guarded("me/onboarding/profile","PATCH",onboarding,"invalid")).status,403);
    assert.equal((await guarded("me/onboarding/profile","PATCH",{...onboarding,advertiserKycStatus:"APPROVED"})).status,422);
    assert.equal((await guarded("me/onboarding/profile","PATCH",onboarding)).status,200);
    assert.equal((await guarded("me/onboarding/profile","PATCH",{...onboarding,industry:"Hospitality"})).status,200);
    const saved=await guarded("me/onboarding");
    const stage=(await saved.json() as {data:{profileSaved:boolean;approved:boolean;profile:{industry:string}}}).data;
    assert.equal(stage.profileSaved,true);
    assert.equal(stage.approved,false);
    assert.equal(stage.profile.industry,"Hospitality");
    assert.equal(await db.business.count({where:{ownerUserId:user.id}}),1,"Profile saves must not duplicate businesses");
    assert.equal((await guarded("businesses")).status,403,"Profile completion must not unlock portal");
    // Only the synthetic disposable-DB fixture simulates a trusted, external approval.
    await db.user.update({where:{id:user.id},data:{advertiserKycStatus:"APPROVED",advertiserKycApprovedAt:new Date()}});
    assert.equal((await guarded("businesses")).status,200);
    assert.equal((await guarded("me/onboarding/profile","PATCH",onboarding)).status,409);
    await db.user.update({where:{id:user.id},data:{advertiserKycStatus:"REJECTED",advertiserKycApprovedAt:null}});
    assert.equal((await guarded("businesses")).status,403,"Revoked approval blocks the existing session immediately");
    assert.equal((await post("logout", {}, cookie)).status, 403);
    assert.equal((await post("logout", {}, cookie, "a".repeat(64))).status, 403);
    assert.equal((await get("session", cookie)).status, 200);

    const forgot = await post("forgot-password", { email });
    const unknown = await post("forgot-password", { email: "unknown-" + email });
    assert.equal(forgot.status, 201);
    assert.deepEqual(await unknown.json(), await forgot.json());
    const mail = sent.filter(m => m.subject.includes("password reset")).at(-1);
    assert.ok(mail);
    const token = mail.text.match(/#token=([A-Za-z0-9_.-]+)/)?.[1];
    assert.ok(token);
    const newPassword = "AnotherSecureLongPassword!2026";
    assert.equal((await post("reset-password", { resetToken: token, newPassword })).status, 201);
    assert.equal((await post("reset-password", { resetToken: token, newPassword })).status, 401);
    assert.equal((await get("session", cookie)).status, 401, "Reset revokes previous sessions");
    assert.equal((await post("login", { email, password: pwd })).status, 401);
    const login2 = await post("login", { email, password: newPassword });
    assert.equal(login2.status, 201);
    const token2 = (await login2.json() as { data: { csrfToken: string } }).data.csrfToken;
    const cookie2 = (login2.headers.get("set-cookie") || "").split(";")[0]!;
    assert.equal((await post("logout-all", {}, cookie2, token2)).status, 201);
    assert.equal((await get("session", cookie2)).status, 401);
    assert.equal((await post("register", registration)).status, 409);
    assert.equal((await post("resend-verification", { email: "missing-" + email })).status, 201);
  } finally {
    delete process.env.BMA_SIGNUP_CREDITS_ENABLED;
    delete process.env.BMA_PROMOTIONAL_EXPIRY;
    await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
    await db.$disconnect();
  }
});

test("B3 blocks unprotected Admin login before B4 MFA", async () => {
  const db = new PrismaClient();
  await db.$connect();
  const email = "b3-admin-" + randomUUID().slice(0, 12) + "@example.invalid";
  const password = "AdminSecurePassphrase!2026";
  const user = await db.user.create({ data: { email, displayName: "Test Admin",
    passwordHash: await argon2.hash(password, { type: argon2.argon2id }),
    emailVerifiedAt: new Date(), status: "ACTIVE", role: "ADMIN" } });
  const app = createApp(config, createLogger(config), async () => {}, {
    db, settings, sender: async () => {},
  });
  const server = app.listen(0, "127.0.0.1");
  try {
    await once(server, "listening");
    const response = await fetch("http://127.0.0.1:" +
      (server.address() as AddressInfo).port + "/api/v1/auth/login", {
      method: "POST", headers: { "Content-Type": "application/json",
        Origin: "http://localhost:3000" },
      body: JSON.stringify({ email, password }),
    });
    assert.equal(response.status, 403);
    assert.equal(await db.session.count({ where: { userId: user.id } }), 0);
  } finally {
    await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
    await db.$disconnect();
  }
});


test("BMA pending signup resumes after provider email outage without creating a duplicate", async () => {
  const db = new PrismaClient();
  const sent: AuthEmail[] = [];
  let sends = 0;
  const app = createApp(config, createLogger(config), async () => { await db.user.count(); }, {
    db, settings, sender: async message => {
      sends++;
      if (sends === 1) throw new Error("Simulated email provider outage");
      sent.push(message);
    },
  });
  const server = app.listen(0, "127.0.0.1");
  try {
    await once(server, "listening");
    await db.$connect();
    const base = "http://127.0.0.1:" + (server.address() as AddressInfo).port + "/api/v1/auth/";
    const emailAddress = "bma-pending-" + randomUUID().slice(0, 12) + "@example.invalid";
    const registration = {
      email: emailAddress, password: "SecureResumablePass!2026",
      role: "advertiser", displayName: "Pending Advertiser",
    };
    const post = (path: string, body: Record<string, unknown>) => fetch(base + path, {
      method: "POST", headers: { "Content-Type": "application/json",
        Origin: "http://localhost:3000" }, body: JSON.stringify(body),
    });

    const first = await post("register", registration);
    assert.equal(first.status, 503, "Failed email leaves a pending user");
    assert.equal((await first.json() as {error:{code:string}}).error.code, "DELIVERY_UNAVAILABLE");
    const pending = await db.user.findUniqueOrThrow({ where: { email: emailAddress } });
    assert.equal(pending.status, "PENDING");
    assert.equal(await db.user.count({ where: { email: emailAddress } }), 1);

    const retry = await post("register", registration);
    assert.equal(retry.status, 201, "Matching pending user can retry");
    const body = await retry.json() as {data:{challengeId:string}};
    assert.match(body.data.challengeId, /^[a-f0-9-]{36}$/i);
    assert.equal(sent.length, 1);
    assert.equal(await db.user.count({ where: { email: emailAddress } }), 1);
    const persisted = await db.user.findUniqueOrThrow({ where: { email: emailAddress } });
    assert.equal(persisted.id, pending.id);
    assert.equal(persisted.role, "ADVERTISER");
    assert.equal(persisted.displayName, "Pending Advertiser");

    const impostor = await post("register", { ...registration, password: "DifferentSecret!2026" });
    assert.equal(impostor.status, 409, "A different password cannot hijack pending registration");
    assert.equal((await impostor.json() as {error:{code:string}}).error.code, "ACCOUNT_EXISTS");
    assert.equal(sent.length, 1);

    const code = sent[0]!.text.match(/Verification code: (\d{6})\b/)?.[1];
    assert.ok(code);
    const verified = await post("verify", { challengeId: body.data.challengeId, code });
    assert.equal(verified.status, 201);
    const duplicate = await post("register", registration);
    assert.equal(duplicate.status, 409, "Verified accounts must never re-register");
  } finally {
    await new Promise<void>((resolve, reject) =>
      server.close(error => error ? reject(error) : resolve()));
    await db.$disconnect();
  }
});

test("BMA temporary Admin MFA opt-out only allows fresh Admin sign-ins and fails closed when re-enabled", async () => {
  const db = new PrismaClient();
  const toggleSettings = loadAuthSettings({
    AUTH_SECRET: "bma_admin_mfa_toggle_test_secret_over_32_chars",
    ADMIN_MFA_REQUIRED: "false",
    MFA_ENCRYPTION_KEY:"3f4e8bb1976542ac8ef51b03d9607a2acb8970645a1ed3c0b7d14982f63a0e57",
  }, config);
  const prefix = randomUUID().slice(0, 12);
  const password = "AdminTemporarySecurePass!2026";
  const passwordHash = await argon2.hash(password, { type: argon2.argon2id });
  await db.$connect();
  const [admin, advertiser] = await Promise.all([
    db.user.create({ data: { email: "toggle-admin-" + prefix + "@example.invalid",
      displayName: "Temporary Admin", role: "ADMIN", status: "ACTIVE",
      emailVerifiedAt: new Date(), passwordHash } }),
    db.user.create({ data: { email: "toggle-advertiser-" + prefix + "@example.invalid",
      displayName: "Temporary Advertiser", role: "ADVERTISER", status: "ACTIVE",
      emailVerifiedAt: new Date(), passwordHash } }),
  ]);
  const app = createApp(config, createLogger(config), async () => {}, {
    db, settings: toggleSettings, sender: async () => {},
  });
  const server = app.listen(0, "127.0.0.1");
  try {
    await once(server, "listening");
    const base = "http://127.0.0.1:" + (server.address() as AddressInfo).port + "/api/v1/auth";
    const postLogin = (email: string, loginRole?: string, verify=false) => fetch(base + "/login", {
      method: "POST", headers: { "Content-Type": "application/json",
        Origin: "http://localhost:3000", ...(loginRole ? { "X-Login-Role": loginRole } : {}) },
      body: JSON.stringify({ email, password, ...(verify ? { verifyAdminAuthenticator: true } : {}) }),
    });
    const get = (path: string, cookie: string) => fetch(base + path, { headers: { Cookie: cookie } });

    const mismatch = await postLogin(admin.email, "advertiser");
    assert.equal(mismatch.status, 403, "Role switching cannot bypass the selected sign-in portal");
    const adminLogin = await postLogin(admin.email);
    assert.equal(adminLogin.status, 201, "Admin login succeeds without MFA only when opted out");
    const adminCookie = (adminLogin.headers.get("set-cookie") || "").split(";")[0]!;
    assert.ok(adminCookie);
    const adminSecurity = await get("/admin-security", adminCookie);
    assert.equal(adminSecurity.status, 200);
    const securityBody = await adminSecurity.json() as { data: { mfaVerified: boolean; mfaRequired: boolean } };
    assert.deepEqual({ verified: securityBody.data.mfaVerified, required: securityBody.data.mfaRequired },
      { verified: false, required: false });
    const passwordSession = await db.session.findFirstOrThrow({
      where: { userId: admin.id, revokedAt: null }, orderBy: { createdAt: "desc" },
    });
    assert.ok(passwordSession.adminPasswordVerifiedAt, "Password-only Admin sessions need dedicated provenance");
    assert.equal(passwordSession.mfaVerifiedAt, null, "Password login must never be mislabeled as MFA");

    assert.equal((await postLogin(advertiser.email, "advertiser", true)).status,403);
    assert.equal((await postLogin(admin.email, undefined, true)).status,403,
      "Requesting verification fails closed without an enrolled authenticator");
    const secret="GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ";
    const csrf=(await adminLogin.json() as {data:{csrfToken:string}}).data.csrfToken;
    const probeStep=Math.floor(Date.now()/30_000);
    const activate=(currentPassword:string,code:string,token=csrf,cookie=adminCookie)=>fetch(base+"/admin-security/activate",{
      method:"POST",headers:{"Content-Type":"application/json",Origin:"http://localhost:3000",Cookie:cookie,"X-CSRF-Token":token},
      body:JSON.stringify({password:currentPassword,code}),
    });
    assert.equal((await activate(password,totpForStep(secret,probeStep))).status,409,
      "The browser cannot create an authenticator");
    await db.adminMfaCredential.create({data:{userId:admin.id,
      secretCipher:encryptTotpSecret(toggleSettings,admin.id,secret)}});
    const pending=await (await get("/admin-security",adminCookie)).json() as {data:Record<string,unknown>};
    assert.equal(pending.data.mfaPending,true);
    assert.equal(pending.data.mfaAvailable,false);
    assert.ok(!JSON.stringify(pending).includes(secret),"The seed is never returned to the browser");
    assert.equal((await activate(password,totpForStep(secret,probeStep),"")).status,403);
    assert.equal((await activate("wrong-password",totpForStep(secret,probeStep))).status,401);
    const checkStep=Math.floor(Date.now()/30_000);
    const wrongCode=[0,1,2,3,4,5,6,7,8,9].map(n=>String(n).repeat(6))
      .find(candidate=>![-1,0,1,2].some(add=>totpForStep(secret,checkStep+add)===candidate))!;
    assert.equal((await activate(password,wrongCode)).status,401);
    // Use the current code at the request, not the previous interval captured
    // before the password checks. CI can cross an interval during those checks.
    const activationStep=Math.floor(Date.now()/30_000);
    const activated=await activate(password,totpForStep(secret,activationStep));
    assert.equal(activated.status,200);
    assert.equal((await get("/admin-security",adminCookie)).status,401,"Activation revokes the old session");
    assert.equal((await activate(password,totpForStep(secret,activationStep))).status,401,"The old cookie cannot replay activation");
    assert.equal(await db.auditEvent.count({where:{actorUserId:admin.id,action:"auth.admin_mfa_activated"}}),1);
    const challenge=await postLogin(admin.email,undefined,true);
    assert.equal(challenge.status,202,"An enrolled admin can request MFA while it is optional");
    assert.equal(challenge.headers.has("set-cookie"),false);
    const challenged=(await challenge.json() as {data:{challengeId:string;ticket:string}}).data;
    const upgraded=await fetch(base+"/mfa/verify",{method:"POST",headers:{"Content-Type":"application/json",Origin:"http://localhost:3000"},
      body:JSON.stringify({challengeId:challenged.challengeId,ticket:challenged.ticket,code:totpForStep(secret,Math.max(activationStep+1,Math.floor(Date.now()/30_000)))})});
    assert.equal(upgraded.status,201);
    const upgradedCookie=(upgraded.headers.get("set-cookie")||"").split(";")[0]!;
    assert.equal(((await (await get("/admin-security",upgradedCookie)).json()) as {data:{mfaVerified:boolean}}).data.mfaVerified,true);

    const advertiserLogin = await postLogin(advertiser.email, "advertiser");
    assert.equal(advertiserLogin.status, 201);
    const advertiserCookie = (advertiserLogin.headers.get("set-cookie") || "").split(";")[0]!;
    await db.user.update({ where: { id: advertiser.id }, data: { role: "ADMIN" } });
    assert.equal((await get("/admin-security", advertiserCookie)).status, 401,
      "Promotion cannot reuse a lower-role session even with MFA temporarily off");

    await db.user.update({ where: { id: admin.id }, data: { role: "DRIVER" } });
    assert.equal((await get("/session", adminCookie)).status, 401,
      "Demotion invalidates password-only Admin sessions");
    await db.user.update({ where: { id: admin.id }, data: { role: "ADMIN" } });

    // Same settings object simulates a backend restart with MFA required again.
    toggleSettings.adminMfaRequired = true;
    assert.equal((await get("/admin-security", adminCookie)).status, 401,
      "Re-enabling MFA immediately rejects sessions that bypassed MFA");
    assert.equal((await postLogin(admin.email)).status, 202,
      "After policy re-enables MFA, normal Admin login must request an authenticator challenge");
  } finally {
    await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
    await db.$disconnect();
  }
});

test("Screen Portal uses Driver ID and password with canonical alias throttling", async () => {
  const db = new PrismaClient();
  const app = createApp(config, createLogger(config), async () => { await db.user.count(); }, {
    db, settings, sender: async () => {},
  });
  const server = app.listen(0, "127.0.0.1");
  try {
    await once(server, "listening");
    const base = "http://127.0.0.1:" + (server.address() as AddressInfo).port + "/api/v1/auth/";
    const password = "AnotherStrongPassword!2026";
    const passwordHash = await argon2.hash(password);
    const suffix = String(parseInt(randomUUID().slice(0, 6), 16) % 1_000_000).padStart(6, "0");
    const email = randomUUID() + "@example.invalid";
    const legacy = "BMA-UTT-XYZ-DVP-" + suffix;
    const canonical = "BMA-UP-IXD-DRI-" + suffix;
    const long = legacy.replace("-DVP-", "-DRIVER-");
    const driver = await db.user.create({ data: {
      email, passwordHash, displayName: "Old ID Driver", role: "DRIVER", status: "ACTIVE",
      emailVerifiedAt: new Date(), bmaAccountCode: canonical, bmaPreviousAccountCode: legacy,
    } });
    const login = (body: unknown, role?: string) => fetch(base + "login", { method: "POST",
      headers: { "Content-Type": "application/json", Origin: "http://localhost:3000",
        ...(role ? { "X-Login-Role": role } : {}) }, body: JSON.stringify(body),
    });
    const signedIn = await login({ driverAccountId: canonical.toLowerCase(), password }, "driver");
    assert.equal(signedIn.status, 201);
    assert.equal((await signedIn.json() as {data:{userId:string}}).data.userId, driver.id);
    const session = await fetch(base + "session", { headers: { Cookie: signedIn.headers.get("set-cookie")!.split(";")[0]! } });
    assert.equal((await session.json() as {data:{bmaAccountCode:string}}).data.bmaAccountCode, canonical);
    assert.equal((await login({ driverAccountId: long, password }, "driver")).status, 201);
    assert.equal((await login({ driverAccountId: legacy, password }, "driver")).status, 201);
    assert.equal((await login({ driverAccountId: legacy, password })).status, 401);
    assert.equal((await login({ driverAccountId: legacy, password }, "advertiser")).status, 401);
    assert.equal((await login({ driverAccountId: legacy, password, email }, "driver")).status, 422);
    assert.equal((await login({ driverAccountId: canonical.replace("-DRI-", "-ADV-"), password }, "driver")).status, 401);

    // Accounts that normalize to one ID must never produce a session for either account.
    await db.user.create({ data: {
      email: randomUUID() + "@example.invalid", passwordHash, displayName: "Ambiguous Driver",
      role: "DRIVER", status: "ACTIVE", emailVerifiedAt: new Date(), bmaAccountCode: long,
    } });
    for (let i = 0; i < 6; i++) {
      const ambiguous = await login({ driverAccountId: [long, legacy][i % 2]!, password }, "driver");
      assert.equal(ambiguous.status, 401);
      assert.equal(ambiguous.headers.get("set-cookie"), null);
    }
    assert.equal((await login({ driverAccountId: legacy, password }, "driver")).status, 429);
    assert.equal((await login({ driverAccountId: canonical, password }, "driver")).status, 201);
    assert.equal((await login({ email, password }, "driver")).status, 201);
  } finally {
    server.close();
    await db.$disconnect();
  }
});
