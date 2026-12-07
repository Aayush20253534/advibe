import cors from "cors";
import express, { type Express } from "express";
import helmet from "helmet";
import type { Logger } from "pino";
import type { AppConfig } from "./config/env.js";
import { requireIntegration } from "./config/integrations.js";
import { HttpError } from "./lib/http-error.js";
import { errorHandler, notFound } from "./middleware/error-handler.js";
import { requestContext } from "./middleware/request-context.js";
import { createAuthRouter, type AuthDependencies } from "./modules/auth/routes.js";
import { createAccountsRouter } from "./modules/accounts/routes.js";
import { createTurnstileVerifier, type CaptchaVerifier } from "./modules/enquiries/captcha.js";
import { createDriverRouter } from "./modules/drivers/routes.js";
import { createKycRouter, type KycDependencies } from "./modules/kyc/routes.js";
import { createDeviceRouter } from "./modules/devices/routes.js";
import type { PlayerDependencies } from "./modules/devices/player.js";
import { createGeoRouter } from "./modules/geo/routes.js";
import { createCreativeRouter, type CreativeDependencies } from "./modules/creatives/routes.js";
import { createPricingAdminRouter } from "./modules/pricing/admin.js";
import { createDiscountRouter } from "./modules/pricing/discounts.js";
import { createQuoteRouter } from "./modules/pricing/quotes.js";
import {createSandboxScreensRouter} from "./modules/campaign-slots/sandbox-screens.js";
import {createCampaignBmaHoldRouter} from "./modules/campaign-slots/bma-hold.js";
import {createPhonePilotRouter} from "./modules/phone-pilot/routes.js";
import {createCampaignSlotsRouter} from "./modules/campaign-slots/routes.js";
import { createCampaignRouter } from "./modules/campaigns/routes.js";
import { createReservationRouter } from "./modules/reservations/routes.js";
import { createPaymentRoutes,type PaymentDependencies } from "./modules/payments/routes.js";
import { createDeliveryRouter } from "./modules/delivery/routes.js";
import { createTelemetryRouter } from "./modules/telemetry/routes.js";
import { createEarningsRoutes,type EarningsDependencies } from "./modules/earnings/routes.js";
import { createFinanceRouter,type FinanceDependencies } from "./modules/finance/routes.js";
import { createSupportRouter } from "./modules/support/routes.js";
import { createAdminRouter } from "./modules/admin/routes.js";
import { createTokenRouter } from "./modules/tokens/routes.js";
import { createStudioRouter } from "./modules/studio/routes.js";
import { createWorkflowProgressRouter } from "./modules/workflow-progress/routes.js";
import { externalMode } from "./integrations/mock-mode.js";
import { createPublicCatalogCache, upstashPublicCatalogStore } from "./lib/public-catalog-cache.js";

/** Every live API server supplies a database probe; omitted probes fail closed. */
export function createApp(
  config: AppConfig, logger: Logger, checkDatabase?: () => Promise<void>, auth?: AuthDependencies,
  verifyCaptcha?: CaptchaVerifier, kyc?: KycDependencies, creative?: CreativeDependencies,
  payment?: PaymentDependencies, player?:PlayerDependencies,
  earnings?:EarningsDependencies,finance?:FinanceDependencies,
): Express {
  const app = express();
  app.disable("x-powered-by");
  app.set("trust proxy", config.trustProxy ? 1 : false); // Trust only one managed reverse-proxy hop.
  app.locals.ready = true;
  app.use(requestContext(logger));
  app.use(helmet());
  app.use(cors({
    credentials: true,
    origin(origin, callback) {
      if (!origin || config.corsOrigins.includes(origin)) return callback(null, true);
      return callback(new HttpError(403, "ORIGIN_FORBIDDEN", "Origin is not allowed"));
    },
    methods: ["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allowedHeaders: ["Content-Type", "X-CSRF-Token", "Idempotency-Key", "X-Login-Role", "X-Request-ID", "X-Device-ID", "X-Device-Timestamp", "X-Device-Nonce", "X-Device-Signature"],
    maxAge: 600,
  }));
  const paymentRoutes=auth?createPaymentRoutes(config,auth,payment):undefined;
  const earningsRoutes=auth?createEarningsRoutes(config,auth,earnings):undefined;
  if(paymentRoutes)app.use("/api/v1/webhooks/cashfree/payments",
    (_req, _res, next) => { requireIntegration(config.integrations, "cashfree"); next(); },
    express.raw({type:"application/json",limit:"64kb"}),paymentRoutes.webhooks);
  if(earningsRoutes)app.use("/api/v1/webhooks/cashfree/payouts",
    (_req, _res, next) => { requireIntegration(config.integrations, "cashfree"); next(); },
    express.raw({type:"application/json",limit:"32kb"}),earningsRoutes.webhooks);
  app.use(express.json({ limit: "64kb", strict: true }));
  app.get("/api/v1/integrations/status", (_req, res) => {
    const mode = externalMode();
    res.set("Cache-Control","no-store").json({data:{
      mode,
      enabled: config.integrations,
      externalProviders:mode==="mock"?"SIMULATED_OR_DISABLED":"PROVIDER_CONFIG_DEPENDENT",
      paymentSettlement:!config.integrations.cashfree||mode==="mock"?"DISABLED":"REQUIRES_PROVIDER_VERIFICATION",
      identityVerification:!config.integrations.cloudStorage||mode==="mock"?"DISABLED":"REQUIRES_SECURE_STORAGE_AND_REVIEW",
    }});
  });
  // Root: confirms the API is running and points to the health checks. No version,
  // environment or configuration details are exposed.
  app.get("/", (_req, res) => {
    res.status(200).json({ data: {
      service: "AdVibe API",
      status: "ok",
      health: "/api/v1/health",
      ready: "/api/v1/ready",
    } });
  });
  app.get("/api/v1/health", (_req, res) => {
    res.status(200).json({ data: { message: "ok" } });
  });
  app.get("/api/v1/ready", async (_req, res) => {
    if (!app.locals.ready || !checkDatabase) {
      throw new HttpError(503, "NOT_READY", "API or database is unavailable");
    }
    try { await checkDatabase(); }
    catch { throw new HttpError(503, "NOT_READY", "API or database is unavailable"); }
    res.status(200).json({ data: { message: "ready" } });
  });
  if (auth) {
    app.use("/api/v1/auth", createAuthRouter(config, auth));
    app.use("/api/v1/drivers", createDriverRouter(config, auth));
    app.use("/api/v1", createKycRouter(config, auth, kyc));
    app.use("/api/v1", createDeviceRouter(config, auth, player));
    app.use("/api/v1", createTelemetryRouter(config, auth));
    if(earningsRoutes)app.use("/api/v1",earningsRoutes.api);
    app.use("/api/v1",createFinanceRouter(config,auth,finance));
    app.use("/api/v1",createWorkflowProgressRouter(config,auth));
    app.use("/api/v1",createSupportRouter(config,auth,creative?.storage));
    app.use("/api/v1",createAdminRouter(config,auth));
    app.use("/api/v1",createTokenRouter(config,auth));
    app.use("/api/v1",createStudioRouter(config,auth));
    const geoCatalog = createPublicCatalogCache(config.nodeEnv === "test" ? undefined :
      upstashPublicCatalogStore(process.env.UPSTASH_REDIS_REST_URL, process.env.UPSTASH_REDIS_REST_TOKEN,
        config.nodeEnv === "production" ? "pilot" : "nonproduction", () => logger.info("Upstash public catalog cache connected")));
    app.use("/api/v1", createGeoRouter(config, auth, geoCatalog));
    app.use("/api/v1", createCreativeRouter(config, auth, creative));
    app.use("/api/v1", createPricingAdminRouter(config, auth));
    app.use("/api/v1", createDiscountRouter(config, auth));
    app.use("/api/v1", createQuoteRouter(config, auth));
    app.use("/api/v1",createCampaignSlotsRouter(config,auth));
    app.use("/api/v1",createSandboxScreensRouter(config,auth));
    app.use("/api/v1",createCampaignBmaHoldRouter(config,auth));
    app.use("/api/v1",createPhonePilotRouter(config,auth));
    app.use("/api/v1", createCampaignRouter(config, auth, logger));
    app.use("/api/v1", createReservationRouter(config, auth));
    if(paymentRoutes)app.use("/api/v1",paymentRoutes.api);
    app.use("/api/v1",createDeliveryRouter(config,auth));
    app.use("/api/v1", createAccountsRouter(config, auth,
      verifyCaptcha ?? createTurnstileVerifier()));
  }
  // B23 deployment and operator signoffs are external release gates; demo remains isolated.
  app.use(notFound);
  app.use(errorHandler(logger));
  return app;
}
