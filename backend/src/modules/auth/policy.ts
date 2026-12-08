import type { PrismaClient, AccountRole, BusinessRole } from "@prisma/client";
import type { Request } from "express";
import { HttpError } from "../../lib/http-error.js";
import { hashToken, readSessionCookie } from "./security.js";
import {internalAgreementVersion} from "../drivers/agreement.js";
import type { AuthSettings } from "./settings.js";

export interface AuthPrincipal {
  userId: string;
  role: AccountRole;
  sessionId: string;
  expiresAt: Date;
  tokenHash: string;
  mfaVerifiedAt: Date | null;
  advertiserKycApproved?: boolean;
  driverOnboardingApproved?: boolean;
  driverOnboardingRequired?: boolean;
}

/** Only these exact authenticated operations may run before KYC approval. */
export function isAdvertiserOnboardingAccess(method: string, originalUrl: string): boolean {
  const path = originalUrl.split("?")[0];
  return (method === "GET" && ["/api/v1/auth/session", "/api/v1/me/onboarding"].includes(path!)) ||
    (method === "POST" && ["/api/v1/auth/logout", "/api/v1/auth/logout-all", "/api/v1/me/onboarding/documents", "/api/v1/me/onboarding/submit", "/api/v1/me/workflow-progress"].includes(path!)) ||
    (method === "GET" && path === "/api/v1/me/onboarding/documents") ||
    (method === "POST" && /^\/api\/v1\/me\/onboarding\/documents\/[0-9a-f-]{36}\/complete$/.test(path!)) ||
    (method === "PATCH" && path === "/api/v1/me/onboarding/profile");
}

/** Pending drivers can complete setup, verify documents, or stop existing tracking. */
export function isDriverOnboardingAccess(method:string,originalUrl:string):boolean{
 const path=originalUrl.split("?")[0]??"";
 const app=/^\/api\/v1\/drivers\/applications\/[0-9a-f-]{36}$/i;
 if(method==="GET")return ["/api/v1/auth/session","/api/v1/drivers/applications","/api/v1/drivers/onboarding-cities",
   "/api/v1/drivers/me/vehicles","/api/v1/drivers/me/beneficiaries"].includes(path)||app.test(path)||
   /^\/api\/v1\/drivers\/applications\/[0-9a-f-]{36}\/(agreement|documents)$/i.test(path);
 if(method==="PATCH")return app.test(path);
 return method==="POST"&&(
  ["/api/v1/auth/logout","/api/v1/auth/logout-all","/api/v1/me/workflow-progress","/api/v1/drivers/applications",
   "/api/v1/drivers/me/vehicles","/api/v1/drivers/documents/upload-intents","/api/v1/drivers/me/beneficiaries",
   "/api/v1/phone-pilot/player/stop"].includes(path)||
  /^\/api\/v1\/drivers\/applications\/[0-9a-f-]{36}\/(accept-agreement|submit|reopen)$/i.test(path)||
  /^\/api\/v1\/drivers\/documents\/[0-9a-f-]{36}\/complete$/i.test(path)||
  /^\/api\/v1\/drivers\/(vehicles\/[0-9a-f-]{36}\/gps-consent\/revoke|trips\/[0-9a-f-]{36}\/stop)$/i.test(path));
}

/** Re-read role, status and MFA state from DB on EVERY protected request. */
export async function resolvePrincipal(
  req: Request, db: PrismaClient, settings: AuthSettings,
): Promise<AuthPrincipal> {
  const token = readSessionCookie(req, settings);
  if (!token) throw new HttpError(401, "UNAUTHENTICATED", "Authentication required");
  const session = await db.session.findUnique({
    where: { tokenHash: hashToken(token) },
    include: { user: { include: { mfaCredential: true } } },
  });
  if (!session || session.revokedAt || session.expiresAt <= new Date() ||
      session.user.status !== "ACTIVE" || !session.user.emailVerifiedAt ||
      !session.user.passwordHash) {
    throw new HttpError(401, "UNAUTHENTICATED", "Authentication required");
  }
  const mfaSessionValid = Boolean(session.mfaVerifiedAt && session.user.mfaCredential?.enabledAt &&
    session.mfaVerifiedAt >= session.user.mfaCredential.enabledAt);
  // Admin sessions must originate from a dedicated Admin login, never an existing
  // Advertiser/Driver cookie whose user role was changed in the database.
  if (session.user.role === "ADMIN" &&
      (settings.adminMfaRequired !== false ? !mfaSessionValid
        : !mfaSessionValid && !session.adminPasswordVerifiedAt)) {
    throw new HttpError(401, "MFA_REQUIRED", "Admin MFA verification required");
  }
  if (session.user.role !== "ADMIN" && (session.mfaVerifiedAt || session.adminPasswordVerifiedAt)) {
    // Demotion invalidates both MFA and password-only Admin sessions.
    throw new HttpError(401, "SESSION_INVALIDATED", "Sign in again after a role change");
  }
  const advertiserKycApproved = session.user.advertiserKycStatus === "APPROVED" &&
    session.user.advertiserKycApprovedAt !== null;
  if (session.user.role === "ADVERTISER" && !advertiserKycApproved &&
      !isAdvertiserOnboardingAccess(req.method, req.originalUrl)) {
    throw new HttpError(403, "ADVERTISER_KYC_REQUIRED", "Complete onboarding and receive KYC approval before accessing the advertiser portal");
  }
  const driverOnboardingRequired=session.user.role==="DRIVER"&&settings.driverOnboardingGateEnabled===true;
  const driverOnboardingApproved=driverOnboardingRequired&&Boolean(await db.driverApplication.findFirst({
    where:{driverUserId:session.userId,state:"APPROVED",completedStep:5,confirmedReadiness:true,submittedAt:{not:null},agreementTemplateVersion:{not:internalAgreementVersion},
      agreements:{some:{templateVersion:{not:internalAgreementVersion}}}},
    select:{id:true},
  }));
  if(driverOnboardingRequired&&!driverOnboardingApproved&&!isDriverOnboardingAccess(req.method,req.originalUrl))
    throw new HttpError(403,"DRIVER_ONBOARDING_REQUIRED","Complete onboarding and receive approval before opening the driver portal");
  return {
    advertiserKycApproved,driverOnboardingRequired,driverOnboardingApproved,
    userId: session.userId, role: session.user.role, sessionId: session.id,
    expiresAt: session.expiresAt, tokenHash: session.tokenHash,
    mfaVerifiedAt: mfaSessionValid ? session.mfaVerifiedAt : null,
  };
}
/** For the pilot's signed-in admin sessions only. Never grants MFA or affects other routes. */
export function requireAdminToolMfa(
  principal: AuthPrincipal, settings: AuthSettings,
  tool: "workflow-read" | "bma-read" | "bma-grant" | "bma-deduct" | "slot-plan-review",
  now = Date.now(),
): void {
  requireRole(principal, "ADMIN");
  if (principal.mfaVerifiedAt) return;
  const until = settings.adminPilotToolsUntil;
  const deadline = until ? Date.parse(until) : NaN;
  if (tool !== "bma-deduct" && settings.adminMfaRequired === false &&
      Number.isFinite(deadline) && new Date(deadline).toISOString() === until &&
      deadline > now && deadline - now <= 24 * 60 * 60_000) return;
  throw new HttpError(403, "MFA_REQUIRED", tool === "workflow-read" ?
    "Admin MFA required" : tool === "slot-plan-review" ? "Authenticator verification is required for BMA hold review." : "Admin MFA is required for BMA credits");
}

export function requireRole(principal: AuthPrincipal, ...roles: AccountRole[]): void {
  if (!roles.includes(principal.role)) throw new HttpError(403, "FORBIDDEN", "Insufficient permissions");
}
/** An Admin role never implicitly grants access to every advertiser's private records. */
export async function requireBusinessMembership(
  db: Pick<PrismaClient,"businessMembership">, principal: AuthPrincipal, businessId: string,
  allowedRoles: BusinessRole[] = ["OWNER", "MANAGER", "VIEWER"],
): Promise<BusinessRole> {
  if (!/^[0-9a-f]{8}-[0-9a-f-]{27}$/i.test(businessId)) {
    throw new HttpError(404, "NOT_FOUND", "Business not found");
  }
  const membership = await db.businessMembership.findUnique({
    where: { businessId_userId: { businessId, userId: principal.userId } },
    select: { role: true, revokedAt: true },
  });
  if (!membership || membership.revokedAt || !allowedRoles.includes(membership.role)) {
    // indistinguishable from nonexistent business: no tenant existence oracle.
    throw new HttpError(404, "NOT_FOUND", "Business not found");
  }
  return membership.role;
}
