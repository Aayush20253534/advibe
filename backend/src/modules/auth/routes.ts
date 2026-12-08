import {serializableTransaction} from "../../db/transaction.js";
import { randomUUID } from "node:crypto";
import argon2 from "argon2";
import { Prisma, type PrismaClient } from "@prisma/client";
import { Router, type NextFunction, type Request, type Response } from "express";
import type { AppConfig } from "../../config/env.js";
import { HttpError } from "../../lib/http-error.js";
import { validateBody } from "../../middleware/validate.js";
import { verificationEmail, type EmailSender } from "./email.js";
import { adminMfaActivationSchema, emailSchema, loginSchema, mfaVerifySchema, registerSchema, resetSchema, verifySchema } from "./schemas.js";
import { decryptTotpSecret, verifyTotpStep } from "./mfa.js";
import { requireBusinessMembership, requireRole, resolvePrincipal } from "./policy.js";
import { CHALLENGE_LIFETIME_MS, RESET_LIFETIME_MS, SESSION_LIFETIME_MS,
  clearSessionCookie, constantTimeHexMatch, hashToken, mac, makeCode, makeResetSecret,
  makeSessionToken, readSessionCookie, setSessionCookie } from "./security.js";
import type { AuthSettings } from "./settings.js";
import { takeAuthRateSlot } from "./throttle.js";
import {driverAccountLookup,ensureBmaAccountId,shortBmaAccountId,SIGNUP_BMA_CREDITS} from "../tokens/account-id.js";
import {promotionalExpiry} from "../tokens/promo-expiry.js";

export interface AuthDependencies {
  db: PrismaClient;
  settings: AuthSettings;
  sender: EmailSender;
}
const argonOptions = { type: argon2.argon2id, memoryCost: 19456, timeCost: 2, parallelism: 1 } as const;
const invalid = (message = "Invalid or expired credential"): HttpError =>
  new HttpError(401, "INVALID_CREDENTIALS", message);
const asyncRoute = (f: (req: Request, res: Response) => Promise<void>) =>
  (req: Request, res: Response, next: NextFunction): void => { void f(req, res).catch(next); };

function safeUser(user: { id: string; role: string }, expiresAt: Date, csrfToken: string) {
  return { userId: user.id, role: user.role.toLowerCase(), expiresAt: expiresAt.toISOString(), csrfToken };
}

function requestIp(req: Request): string {
  // req.ip respects only audited Express TRUST_PROXY configuration.
  return req.ip || req.socket.remoteAddress || "unknown";
}

/** Explicit Origin and Fetch Metadata checks for all public auth state mutations. */
function publicMutationGuard(config: AppConfig) {
  return (req: Request, _res: Response, next: NextFunction) => {
    const origin = req.get("origin");
    if (origin && !config.corsOrigins.includes(origin)) {
      return next(new HttpError(403, "ORIGIN_FORBIDDEN", "Origin is not allowed"));
    }
    if (req.get("sec-fetch-site") === "cross-site") {
      return next(new HttpError(403, "CROSS_SITE_FORBIDDEN", "Cross-site request blocked"));
    }
    if (!req.is("application/json")) {
      return next(new HttpError(415, "UNSUPPORTED_MEDIA_TYPE", "JSON content type required"));
    }
    next();
  };
}

async function getSession(req: Request, db: PrismaClient, settings: AuthSettings) {
  const principal = await resolvePrincipal(req, db, settings);
  return {
    session: {
      id: principal.sessionId, userId: principal.userId, expiresAt: principal.expiresAt,
      user: { id: principal.userId, role: principal.role },
    },
    csrfToken: mac(settings, "csrf", principal.tokenHash),
    advertiserKycApproved: principal.advertiserKycApproved === true,
    driverOnboardingRequired: principal.driverOnboardingRequired === true,
    driverOnboardingApproved: principal.driverOnboardingApproved === true,
  };
}

async function ensureCsrf(req: Request, db: PrismaClient, settings: AuthSettings) {
  const result = await getSession(req, db, settings);
  const submitted = req.get("x-csrf-token") || "";
  if (!constantTimeHexMatch(submitted, result.csrfToken)) {
    throw new HttpError(403, "CSRF_FAILED", "CSRF token missing or invalid");
  }
  return result;
}

async function issueChallenge(
  db: PrismaClient, settings: AuthSettings,
  user: { id: string; email: string }, purpose: "VERIFY_EMAIL" | "PASSWORD_RESET",
) {
  const id = randomUUID();
  const code = purpose === "VERIFY_EMAIL" ? makeCode() : makeResetSecret();
  const digest = mac(settings, purpose, id + "." + code);
  await db.$transaction(async tx => {
    await tx.otpChallenge.updateMany({
      where: { userId: user.id, purpose, consumedAt: null },
      data: { consumedAt: new Date() },
    });
    await tx.otpChallenge.create({
      data: { id, userId: user.id, email: user.email, purpose, codeHash: digest,
        expiresAt: new Date(Date.now() + (purpose === "VERIFY_EMAIL"
          ? CHALLENGE_LIFETIME_MS : RESET_LIFETIME_MS)) },
    });
  });
  return { id, code };
}

async function sendVerification(sender: EmailSender, webOrigin: string, to: string, challenge: { id: string; code: string }) {
  await sender(verificationEmail(to, webOrigin, challenge, CHALLENGE_LIFETIME_MS / 60_000));
}

export function createAuthRouter(
  config: AppConfig, { db, settings, sender }: AuthDependencies,
): Router {
  const router = Router();
  const guard = publicMutationGuard(config);

  router.post("/register", guard, validateBody(registerSchema), asyncRoute(async (req, res) => {
    const input = registerSchema.parse(req.body);
    await takeAuthRateSlot(db, settings, "register-ip", requestIp(req), 12, 3600);
    await takeAuthRateSlot(db, settings, "register-email", input.email, 4, 3600);
    const hash = await argon2.hash(input.password, argonOptions);
    let user: { id: string; email: string };
    try {
      user = await serializableTransaction(db, async tx=>{
       const created=await tx.user.create({data:{
        email: input.email, passwordHash: hash, displayName: input.displayName,
        role: input.role === "driver" ? "DRIVER" : "ADVERTISER",
        status: "PENDING",
        ...(input.bmaState&&input.bmaCity?{
         city:input.bmaCity,
         bmaRequestedReferralCode:input.referralCode,
        }:{}),
       }});
       if(input.bmaState&&input.bmaCity)await ensureBmaAccountId(tx,created.id,created.role==="DRIVER"?"DRIVER":"ADVERTISER",input.bmaState,input.bmaCity);
       return created;
      });
    } catch (error) {
      if (!(error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002")) {
        throw error;
      }
      // An email provider outage must not trap users in a permanent 409 loop.
      // Reuse only an unverified account with the SAME password and role:
      // a different applicant must never be able to take over or change it.
      const pending = await db.user.findUnique({ where: { email: input.email } });
      if (!pending || pending.status !== "PENDING" || pending.emailVerifiedAt ||
          pending.role !== (input.role === "driver" ? "DRIVER" : "ADVERTISER") ||
          !pending.passwordHash || !(await argon2.verify(pending.passwordHash, input.password))) {
        throw new HttpError(409, "ACCOUNT_EXISTS", "Account already registered");
      }
      user = { id: pending.id, email: pending.email };
    }
    const challenge = await issueChallenge(db, settings, user, "VERIFY_EMAIL");
    try {
      await sendVerification(sender, settings.webOrigin, user.email, challenge);
    } catch {
      // User remains pending; resend-verification can recover delivery.
      throw new HttpError(503, "DELIVERY_UNAVAILABLE", "Verification email unavailable; retry verification request");
    }
    res.status(201).json({ data: { message: "Verification email sent", challengeId: challenge.id } });
  }));

  router.post("/resend-verification", guard, validateBody(emailSchema), asyncRoute(async (req, res) => {
    const { email } = emailSchema.parse(req.body);
    await takeAuthRateSlot(db, settings, "resend-ip", requestIp(req), 12, 3600);
    await takeAuthRateSlot(db, settings, "resend-email", email, 3, 3600);
    const user = await db.user.findUnique({ where: { email } });
    if (user && user.status === "PENDING" && !user.emailVerifiedAt) {
      const challenge = await issueChallenge(db, settings, user, "VERIFY_EMAIL");
      try { await sendVerification(sender, settings.webOrigin, user.email, challenge); } catch { /* avoid account enumeration */ }
    }
    res.status(201).json({ data: { message: "If verification is pending, a new code has been sent" } });
  }));

  router.post("/verify", guard, validateBody(verifySchema), asyncRoute(async (req, res) => {
    const { challengeId, code } = verifySchema.parse(req.body);
    await takeAuthRateSlot(db, settings, "verify-ip", requestIp(req), 35, 3600);
    await takeAuthRateSlot(db, settings, "verify-challenge", challengeId, 10, 3600);
    const challenge = await db.otpChallenge.findUnique({ where: { id: challengeId } });
    if (!challenge || !challenge.userId || challenge.purpose !== "VERIFY_EMAIL" ||
        challenge.consumedAt || challenge.expiresAt <= new Date() || challenge.attempts >= 5) {
      throw invalid("Invalid or expired verification code");
    }
    if (!constantTimeHexMatch(challenge.codeHash, mac(settings, "VERIFY_EMAIL", challengeId + "." + code))) {
      await db.otpChallenge.updateMany({
        where: { id: challengeId, consumedAt: null, attempts: { lt: 5 } },
        data: { attempts: { increment: 1 } },
      });
      throw invalid("Invalid or expired verification code");
    }
    const token = makeSessionToken();
    const expiresAt = new Date(Date.now() + SESSION_LIFETIME_MS);
    const activatedUser = await db.$transaction(async tx => {
      const consumed = await tx.otpChallenge.updateMany({
        where: { id: challengeId, consumedAt: null, expiresAt: { gt: new Date() }, attempts: { lt: 5 } },
        data: { consumedAt: new Date() },
      });
      if (consumed.count !== 1) throw invalid("Verification code already used");
      const activated = await tx.user.updateMany({
        where: { id: challenge.userId!, status: "PENDING", emailVerifiedAt: null },
        data: { status: "ACTIVE", emailVerifiedAt: new Date() },
      });
      if (activated.count !== 1) throw invalid("Account is not eligible for verification");
      await tx.auditEvent.create({ data: {
        actorUserId: challenge.userId, action: "auth.email_verified",
        resourceType: "user", resourceId: challenge.userId!,
      } });
      const user = await tx.user.findUniqueOrThrow({where:{id:challenge.userId!}});
      const awardedAt=new Date(),promoExpiresAt=promotionalExpiry(process.env.BMA_PROMOTIONAL_EXPIRY,awardedAt);
      // Advertiser signup rewards are posted by final onboarding approval, not email verification.
      if(user.role==="DRIVER"&&!config.integrations.cashfree&&promoExpiresAt!==undefined&&process.env.BMA_SIGNUP_CREDITS_ENABLED==="true"&&user.bmaAccountCode){
        await tx.bmaSignupCredit.create({data:{userId:user.id,credits:SIGNUP_BMA_CREDITS,createdAt:awardedAt,expiresAt:promoExpiresAt}});
        await tx.auditEvent.create({data:{actorUserId:user.id,action:"bma.signup_credits_awarded",
         resourceType:"user",resourceId:user.id,metadata:{credits:SIGNUP_BMA_CREDITS,expiresAt:promoExpiresAt?.toISOString()??null}}});
      }
      if(user.role==="ADVERTISER"){
        const oldToken=readSessionCookie(req,settings);
        if(oldToken)await tx.session.updateMany({where:{tokenHash:hashToken(oldToken),revokedAt:null},data:{revokedAt:new Date()}});
        await tx.session.create({data:{userId:user.id,tokenHash:hashToken(token),expiresAt}});
        await tx.auditEvent.create({data:{actorUserId:user.id,action:"auth.signup_session_created",resourceType:"session",resourceId:user.id}});
      }
      return user;
    });
    if(activatedUser.role==="ADVERTISER"){
      setSessionCookie(res,token,settings,false);
      res.status(201).json({data:{message:"Email verified. Continue onboarding",...safeUser(activatedUser,expiresAt,mac(settings,"csrf",hashToken(token))),advertiserKycApproved:false}});
      return;
    }
    res.status(201).json({ data: { message: "Email verified. Sign in to continue" } });
  }));

  router.post("/login", guard, validateBody(loginSchema), asyncRoute(async (req, res) => {
    const input = loginSchema.parse(req.body);
    const { password, remember } = input;
    const loginRole = req.get("x-login-role");
    const verifyAdminAuthenticator = "verifyAdminAuthenticator" in input && input.verifyAdminAuthenticator;
    await takeAuthRateSlot(db, settings, "login-ip", requestIp(req), 30, 900);
    let user;
    if ("driverAccountId" in input) {
      if (loginRole !== "driver") throw invalid();
      const lookup = driverAccountLookup(input.driverAccountId);
      if (lookup) {
        await takeAuthRateSlot(db, settings, "login-driver-account", lookup.canonical, 8, 900);
        const matches = await db.user.findMany({ where: { role: "DRIVER", OR: [
          { bmaAccountCode: { in: lookup.variants } },
          { bmaLegacyReferralCode: { in: lookup.variants } },
          { bmaPreviousAccountCode: { in: lookup.variants } },
        ] }, take: 2 });
        if (matches.length === 1) {
          user = matches[0]!;
          await takeAuthRateSlot(db, settings, "login-driver-user", user.id, 8, 900);
        }
      }
    } else {
      await takeAuthRateSlot(db, settings, "login-email", input.email, 8, 900);
      user = await db.user.findUnique({ where: { email: input.email } });
    }
    // Verify an Argon2id hash on unknown accounts too, to reduce timing-based enumeration.
    const dummyHash = await argon2.hash("invalid-placeholder-password", argonOptions);
    const validPassword = await argon2.verify(user?.passwordHash || dummyHash, password);
    if (!user || !user.passwordHash || !validPassword || user.status !== "ACTIVE" ||
        !user.emailVerifiedAt) throw invalid();
    // A chosen sign-in role must match before any session or MFA challenge is issued.
    // Older clients without the header retain the existing login contract.
    if (loginRole && (loginRole !== "advertiser" && loginRole !== "driver" ||
        user.role.toLowerCase() !== loginRole)) {
      throw new HttpError(403, "ACCOUNT_ROLE_MISMATCH",
        "This account does not match the selected account type.");
    }
    if (verifyAdminAuthenticator && (user.role !== "ADMIN" || loginRole)) {
      throw new HttpError(403, "ACCOUNT_ROLE_MISMATCH", "Use the dedicated Admin sign-in to verify an authenticator.");
    }
    if (user.role === "ADMIN" && (settings.adminMfaRequired !== false || verifyAdminAuthenticator)) {
      const enrolled = await db.adminMfaCredential.findUnique({ where: { userId: user.id } });
      if (!enrolled?.enabledAt || !settings.mfaEncryptionKey) {
        throw new HttpError(403, "ADMIN_MFA_REQUIRED", "Admin authenticator enrollment required");
      }
      const challengeId = randomUUID();
      const ticket = makeSessionToken();
      await db.$transaction(async tx => {
        await tx.mfaLoginChallenge.updateMany({
          where: { userId: user.id, consumedAt: null },
          data: { consumedAt: new Date() },
        });
        await tx.mfaLoginChallenge.create({ data: {
          id: challengeId, userId: user.id, tokenHash: hashToken(ticket),
          expiresAt: new Date(Date.now() + 5 * 60_000),
        } });
      });
      // No authenticated cookie or session is issued until a valid TOTP completes.
      res.status(202).json({ data: { challengeId, ticket, message: "Authenticator code required" } });
      return;
    }
    const token = makeSessionToken();
    const expiresAt = new Date(Date.now() + SESSION_LIFETIME_MS);
    await db.$transaction(async tx => {
      const oldToken = readSessionCookie(req, settings);
      if (oldToken) await tx.session.updateMany({
        where: { tokenHash: hashToken(oldToken), revokedAt: null },
        data: { revokedAt: new Date() },
      });
      await tx.session.create({ data: {
        userId: user.id, tokenHash: hashToken(token), expiresAt,
        ...(user.role === "ADMIN" ? { adminPasswordVerifiedAt: new Date() } : {}),
      } });
      await tx.auditEvent.create({ data: {
        actorUserId: user.id, action: user.role === "ADMIN" ? "auth.admin_password_login" : "auth.login",
        resourceType: "session", resourceId: user.id,
      } });
    });
    setSessionCookie(res, token, settings, remember !== false);
    res.status(201).json({ data: safeUser(user, expiresAt, mac(settings, "csrf", hashToken(token))) });
  }));

  router.post("/mfa/verify", guard, validateBody(mfaVerifySchema), asyncRoute(async (req, res) => {
    const { challengeId, ticket, code } = mfaVerifySchema.parse(req.body);
    await takeAuthRateSlot(db, settings, "mfa-ip", requestIp(req), 30, 900);
    await takeAuthRateSlot(db, settings, "mfa-challenge", challengeId, 7, 900);
    const pending = await db.mfaLoginChallenge.findUnique({
      where: { id: challengeId }, include: { user: { include: { mfaCredential: true } } },
    });
    if (!pending || pending.consumedAt || pending.expiresAt <= new Date() ||
        pending.attempts >= 5 || pending.user.role !== "ADMIN" ||
        pending.user.status !== "ACTIVE" || !pending.user.emailVerifiedAt ||
        !pending.user.passwordHash || !pending.user.mfaCredential?.enabledAt ||
        !constantTimeHexMatch(pending.tokenHash, hashToken(ticket))) {
      throw invalid("Invalid or expired MFA challenge");
    }
    const secret = decryptTotpSecret(settings, pending.userId, pending.user.mfaCredential.secretCipher);
    const step = verifyTotpStep(secret, code);
    if (step === null) {
      await db.mfaLoginChallenge.updateMany({
        where: { id: challengeId, consumedAt: null, attempts: { lt: 5 } },
        data: { attempts: { increment: 1 } },
      });
      throw invalid("Invalid or expired MFA challenge");
    }
    const token = makeSessionToken();
    const expiresAt = new Date(Date.now() + SESSION_LIFETIME_MS);
    const verifiedAt = new Date();
    await db.$transaction(async tx => {
      const consumed = await tx.mfaLoginChallenge.updateMany({
        where: { id: challengeId, consumedAt: null, attempts: { lt: 5 },
          expiresAt: { gt: new Date() } },
        data: { consumedAt: verifiedAt },
      });
      if (consumed.count !== 1) throw invalid("MFA challenge already used");
      const accepted = await tx.adminMfaCredential.updateMany({
        where: { userId: pending.userId, enabledAt: { not: null }, lastUsedStep: { lt: step } },
        data: { lastUsedStep: step },
      });
      if (accepted.count !== 1) throw invalid("Authenticator code already used");
      await tx.session.create({ data: {
        userId: pending.userId, tokenHash: hashToken(token), expiresAt,
        mfaVerifiedAt: verifiedAt,
      } });
      await tx.auditEvent.create({ data: {
        actorUserId: pending.userId, action: "auth.admin_mfa_login",
        resourceType: "user", resourceId: pending.userId,
      } });
    });
    setSessionCookie(res, token, settings);
    res.status(201).json({
      data: safeUser(pending.user, expiresAt, mac(settings, "csrf", hashToken(token))),
    });
  }));

  // B4 read-only access checks are server-scoped, not caller-selected role claims.
  router.get("/permissions", asyncRoute(async (req, res) => {
    const principal = await resolvePrincipal(req, db, settings);
    const memberships = await db.businessMembership.findMany({
      where: { userId: principal.userId, revokedAt: null },
      select: { businessId: true, role: true },
      orderBy: { createdAt: "desc" },
    });
    res.json({ data: { role: principal.role.toLowerCase(), businesses: memberships } });
  }));
  router.get("/permissions/businesses/:businessId", asyncRoute(async (req, res) => {
    const principal = await resolvePrincipal(req, db, settings);
    const businessId = req.params.businessId;
    if (typeof businessId !== "string") throw new HttpError(404, "NOT_FOUND", "Business not found");
    const role = await requireBusinessMembership(db, principal, businessId);
    res.json({ data: { businessId, role: role.toLowerCase() } });
  }));
  router.get("/admin-security", asyncRoute(async (req, res) => {
    const principal = await resolvePrincipal(req, db, settings);
    requireRole(principal, "ADMIN");
    const mfaVerified=Boolean(principal.mfaVerifiedAt);
    const credential=await db.adminMfaCredential.findUnique({
      where:{userId:principal.userId},select:{enabledAt:true},
    });
    const mfaAvailable=mfaVerified||Boolean(settings.mfaEncryptionKey&&credential?.enabledAt);
    const mfaPending=Boolean(settings.mfaEncryptionKey&&credential&&!credential.enabledAt);
    res.set("Cache-Control","private, no-store").json({data:{userId:principal.userId,mfaVerified,mfaAvailable,mfaPending,
      mfaRequired:settings.adminMfaRequired!==false}});
  }));

  // Settings confirms possession of an operator-provisioned authenticator.
  // It never creates, reveals, replaces, or resets an authenticator seed.
  router.post("/admin-security/activate", guard, validateBody(adminMfaActivationSchema), asyncRoute(async (req, res) => {
    const {session}=await ensureCsrf(req,db,settings);
    if(session.user.role!=="ADMIN") throw new HttpError(403,"FORBIDDEN","Insufficient permissions");
    const {password,code}=adminMfaActivationSchema.parse(req.body);
    await takeAuthRateSlot(db,settings,"mfa-activate-admin",session.userId,6,900);
    await takeAuthRateSlot(db,settings,"mfa-activate-ip",requestIp(req),30,900);
    if(!settings.mfaEncryptionKey) throw new HttpError(409,"MFA_NOT_PROVISIONED","Secure authenticator setup is not ready.");
    await serializableTransaction(db,async tx=>{
      const account=await tx.user.findUnique({where:{id:session.userId},include:{mfaCredential:true}});
      const current=await tx.session.findUnique({where:{id:session.id},select:{revokedAt:true,expiresAt:true}});
      if(!account||account.role!=="ADMIN"||account.status!=="ACTIVE"||!account.emailVerifiedAt||!account.passwordHash||
         !current||current.revokedAt||current.expiresAt<=new Date()) throw invalid();
      if(!account.mfaCredential||account.mfaCredential.enabledAt)
        throw new HttpError(409,"MFA_NOT_PENDING","No pending operator-provisioned authenticator.");
      if(!await argon2.verify(account.passwordHash,password)) throw invalid("Password or authenticator code did not match.");
      const secret=decryptTotpSecret(settings,account.id,account.mfaCredential.secretCipher);
      const step=verifyTotpStep(secret,code);
      if(step===null) throw invalid("Password or authenticator code did not match.");
      const at=new Date();
      const activated=await tx.adminMfaCredential.updateMany({
        where:{userId:account.id,enabledAt:null,secretCipher:account.mfaCredential.secretCipher,lastUsedStep:{lt:step}},
        data:{enabledAt:at,lastUsedStep:step},
      });
      if(activated.count!==1) throw new HttpError(409,"MFA_NOT_PENDING","Authenticator activation is no longer pending.");
      await tx.session.updateMany({where:{userId:account.id,revokedAt:null},data:{revokedAt:at}});
      await tx.auditEvent.create({data:{actorUserId:account.id,resourceType:"user",resourceId:account.id,
        action:"auth.admin_mfa_activated"}});
    });
    clearSessionCookie(res,settings);
    res.set("Cache-Control","private, no-store").json({data:{activated:true}});
  }));

  router.get("/session", asyncRoute(async (req, res) => {
    const { session, csrfToken, advertiserKycApproved,driverOnboardingRequired,driverOnboardingApproved } = await getSession(req, db, settings);
    const now=new Date();
    const bmaAccount=await db.user.findUnique({where:{id:session.userId},select:{
      bmaAccountCode:true,bmaSignupCredit:{select:{credits:true,expiresAt:true}},
    }});
    const validExpiry=[{expiresAt:null},{expiresAt:{gt:now}}];
    const [given,received]=bmaAccount?.bmaAccountCode?await db.$transaction([
      db.bmaReferralAward.aggregate({where:{referrerUserId:session.userId,OR:validExpiry},_sum:{credits:true}}),
      db.bmaReferralAward.findFirst({where:{referredUserId:session.userId,OR:validExpiry},select:{receiverCredits:true}}),
    ],{isolationLevel:"RepeatableRead"}):[null,null];
    res.set("Cache-Control", "private, no-store").json({ data: { ...safeUser(session.user, session.expiresAt, csrfToken), ...(session.user.role === "ADVERTISER" ? { advertiserKycApproved } : {}), ...(session.user.role==="DRIVER"?{driverOnboardingRequired,driverOnboardingApproved}:{}), ...(bmaAccount?.bmaAccountCode ? { bmaAccountCode:shortBmaAccountId(bmaAccount.bmaAccountCode),signupBmaCredits:bmaAccount.bmaSignupCredit&&(!bmaAccount.bmaSignupCredit.expiresAt||bmaAccount.bmaSignupCredit.expiresAt>now)?bmaAccount.bmaSignupCredit.credits:0,referralBmaCredits:(given?._sum.credits??0)+(received?.receiverCredits??0) } : {}) } });
  }));

  router.post("/logout", asyncRoute(async (req, res) => {
    const { session } = await ensureCsrf(req, db, settings);
    await db.session.updateMany({ where: { id: session.id, revokedAt: null },
      data: { revokedAt: new Date() } });
    clearSessionCookie(res, settings);
    res.status(201).json({ data: { message: "Signed out" } });
  }));

  router.post("/logout-all", asyncRoute(async (req, res) => {
    const { session } = await ensureCsrf(req, db, settings);
    await db.session.updateMany({ where: { userId: session.userId, revokedAt: null },
      data: { revokedAt: new Date() } });
    clearSessionCookie(res, settings);
    res.status(201).json({ data: { message: "All sessions revoked" } });
  }));

  router.post("/forgot-password", guard, validateBody(emailSchema), asyncRoute(async (req, res) => {
    const { email } = emailSchema.parse(req.body);
    await takeAuthRateSlot(db, settings, "forgot-ip", requestIp(req), 15, 3600);
    await takeAuthRateSlot(db, settings, "forgot-email", email, 3, 3600);
    const user = await db.user.findUnique({ where: { email } });
    if (user && user.status === "ACTIVE" && user.emailVerifiedAt && user.role !== "ADMIN") {
      const challenge = await issueChallenge(db, settings, user, "PASSWORD_RESET");
      const resetToken = challenge.id + "." + challenge.code;
      try {
        await sender({ to: user.email, subject: "BlinkMyAd password reset",
          text: "To reset your BlinkMyAd password open: " + settings.webOrigin +
            "/reset-password#token=" + resetToken +
            "\nThis link expires in 20 minutes. If you did not request it, ignore this email.",
        });
      } catch { /* never disclose whether an account exists */ }
    }
    res.status(201).json({ data: { message: "If your account is eligible, reset instructions have been sent" } });
  }));

  router.post("/reset-password", guard, validateBody(resetSchema), asyncRoute(async (req, res) => {
    const { resetToken, newPassword } = resetSchema.parse(req.body);
    await takeAuthRateSlot(db, settings, "reset-ip", requestIp(req), 20, 3600);
    const dot = resetToken.indexOf(".");
    const id = resetToken.slice(0, dot);
    const secret = resetToken.slice(dot + 1);
    const challenge = await db.otpChallenge.findUnique({ where: { id } });
    if (!challenge || !challenge.userId || challenge.purpose !== "PASSWORD_RESET" ||
        challenge.consumedAt || challenge.expiresAt <= new Date() ||
        !constantTimeHexMatch(challenge.codeHash, mac(settings, "PASSWORD_RESET", id + "." + secret))) {
      throw invalid("Invalid or expired reset token");
    }
    const hash = await argon2.hash(newPassword, argonOptions);
    await db.$transaction(async tx => {
      const consumed = await tx.otpChallenge.updateMany({
        where: { id, consumedAt: null, expiresAt: { gt: new Date() } },
        data: { consumedAt: new Date() },
      });
      if (consumed.count !== 1) throw invalid("Reset token already used");
      const changed = await tx.user.updateMany({
        where: { id: challenge.userId!, status: "ACTIVE", role: { not: "ADMIN" } },
        data: { passwordHash: hash },
      });
      if (changed.count !== 1) throw invalid("Account is not eligible for reset");
      await tx.session.updateMany({
        where: { userId: challenge.userId!, revokedAt: null },
        data: { revokedAt: new Date() },
      });
      await tx.otpChallenge.updateMany({
        where: { userId: challenge.userId!, purpose: "PASSWORD_RESET", consumedAt: null },
        data: { consumedAt: new Date() },
      });
      await tx.auditEvent.create({ data: {
        actorUserId: challenge.userId, action: "auth.password_reset",
        resourceType: "user", resourceId: challenge.userId!,
      } });
    });
    clearSessionCookie(res, settings);
    res.status(201).json({ data: { message: "Password updated. Sign in again" } });
  }));
  return router;
}
