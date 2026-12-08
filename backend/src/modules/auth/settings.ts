import type { AppConfig } from "../../config/env.js";
import {publishedDriverAgreement} from "../drivers/agreement.js";
import {getKycPolicy} from "../kyc/settings.js";
export interface AuthSettings {
  secret: string;
  secureCookies: boolean;
  webOrigin: string;
  resendApiKey?: string;
  mailFrom?: string;
  mfaEncryptionKey?: string;
  /** Defaults to true. Only an explicit ADMIN_MFA_REQUIRED=false disables MFA. */
  adminMfaRequired?: boolean;
  driverOnboardingGateEnabled?: boolean;
  /** UTC deadline for the explicitly scoped pilot tools; unset means disabled. */
  adminPilotToolsUntil?: string;
}
export function loadAuthSettings(env: NodeJS.ProcessEnv, app: AppConfig): AuthSettings {
  const secret = env.AUTH_SECRET;
  if (!secret || secret.length < 32 || secret.length > 256) throw new Error("AUTH_SECRET must be at least 32 characters");
  const webOrigin = env.AUTH_WEB_ORIGIN || app.corsOrigins[0];
  if (!webOrigin || !app.corsOrigins.includes(webOrigin)) throw new Error("AUTH_WEB_ORIGIN must match configured CORS origin");
  if (app.nodeEnv === "production" && (!env.RESEND_API_KEY || !env.AUTH_EMAIL_FROM)) {
    throw new Error("Production auth requires RESEND_API_KEY and AUTH_EMAIL_FROM");
  }
  if (env.AUTH_EMAIL_FROM && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(env.AUTH_EMAIL_FROM)) {
    throw new Error("AUTH_EMAIL_FROM must be an email address");
  }
  if (env.ADMIN_MFA_REQUIRED !== undefined && !["true", "false"].includes(env.ADMIN_MFA_REQUIRED)) {
    throw new Error("ADMIN_MFA_REQUIRED must be true or false");
  }
  const adminMfaRequired = env.ADMIN_MFA_REQUIRED !== "false";
  if (env.MFA_ENCRYPTION_KEY && !/^[0-9a-f]{64}$/i.test(env.MFA_ENCRYPTION_KEY)) {
    throw new Error("MFA_ENCRYPTION_KEY must be 64 hexadecimal characters");
  }
  if (app.nodeEnv === "production" && adminMfaRequired && !env.MFA_ENCRYPTION_KEY) {
    throw new Error("Production Admin MFA requires MFA_ENCRYPTION_KEY");
  }
  if(env.DRIVER_ONBOARDING_GATE_ENABLED!==undefined&&!["true","false"].includes(env.DRIVER_ONBOARDING_GATE_ENABLED))
    throw new Error("DRIVER_ONBOARDING_GATE_ENABLED must be true or false");
  const driverOnboardingGateEnabled=env.DRIVER_ONBOARDING_GATE_ENABLED==="true";
  if(driverOnboardingGateEnabled&&app.nodeEnv==="production"){
    if(!publishedDriverAgreement(env)||!app.integrations.cloudStorage||
      !/^[a-z0-9.-]{3,63}$/.test(env.KYC_S3_BUCKET??"")||!env.KYC_S3_REGION?.trim())
      throw new Error("Driver onboarding requires published agreements and private versioned KYC storage");
    getKycPolicy(env);
  }
  return { driverOnboardingGateEnabled, mfaEncryptionKey: env.MFA_ENCRYPTION_KEY, adminMfaRequired, secret,
    adminPilotToolsUntil: env.ADMIN_PILOT_TOOLS_UNTIL,
    secureCookies: app.nodeEnv === "production", webOrigin,
    resendApiKey: env.RESEND_API_KEY, mailFrom: env.AUTH_EMAIL_FROM };
}
