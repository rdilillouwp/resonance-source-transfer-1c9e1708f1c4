import type { Express } from "express";
import { runtimeStatsRouter } from "./runtime-stats";
import { systemHealthRouter } from "./system-health";
import { verifyRouter } from "./verify";
import { webhooksRouter } from "./webhooks";
import memoryRouter from "./memory";
import evidenceRouter from "./evidence";

/**
 * Mount domain routers onto the Express app.
 *
 * This is the new entry point for route modularization (task #758).
 * Routes that have been extracted from `server/routes.ts` live in
 * `server/routers/<domain>.ts` and are mounted here.
 *
 * Mounting order: this is invoked AFTER `cookieParser`, `adminCacheHeaders`,
 * and `publicResponseLeakGuard` are installed by `registerRoutes`, so each
 * router benefits from the global middleware stack.
 *
 * Extracted domains:
 *   - runtime-stats : public runtime statistics
 *   - system-health : admin schema health + system status
 *   - verify        : public certificate verification (/verify/:verificationId)
 *   - webhooks      : PayPal webhook ingestion
 *   - memory        : adaptive-memory entries + status (Zod-validated)
 *   - evidence      : ECPE intake/score/evaluate (Zod-validated)
 *
 * Shared HTTP helpers (so future router extractions are mechanical):
 *   server/lib/http/helpers.ts — getSessionToken, requireAdminToken,
 *   logApiError, getClientIp, AuthedRequest.
 *
 * Domains still inside `server/routes.ts` (deferred — see task drift notes):
 *   auth, sessions, billing, admin (broad), public-api, benchmark-harness,
 *   certificates (non-verify), governance, ades-monitor,
 *   email/notifications, intelligence, EFDL, and the long tail of /api/admin/*
 *   diagnostic endpoints.
 */
export function mountDomainRouters(app: Express): void {
  app.use(runtimeStatsRouter);
  app.use(systemHealthRouter);
  app.use(verifyRouter);
  app.use(webhooksRouter);
  app.use(memoryRouter);
  app.use(evidenceRouter);
}
