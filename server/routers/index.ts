import type { Express } from "express";
import { runtimeStatsRouter } from "./runtime-stats";
import { systemHealthRouter } from "./system-health";
import { verifyRouter } from "./verify";
import { webhooksRouter } from "./webhooks";
import memoryRouter from "./memory";
import evidenceRouter from "./evidence";
import analyticsRouter from "./analytics";
import benchmarksRouter from "./benchmarks";
import billingRouter from "./billing";
import emergenceRouter from "./emergence";
import evolutionRouter from "./evolution";
import explainRouter from "./explain";
import invitesRouter from "./invites";
import operationsRouter from "./operations";
import patternsRouter from "./patterns";
import deployHookRouter from "./deploy-hook";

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
 *   - analytics     : admin usage/cost, session usage, enriched IP detail,
 *                     symbol intelligence, creator insights
 *   - benchmarks    : benchmark system, cases, harness, failure-family regression
 *   - billing       : admin billing orgs, keys, credits, tiers, entitlements
 *   - emergence     : admin EFDL, intelligence backfill, final answer backfill
 *   - evolution     : system evolution layer, benchmark cases, anomaly clusters,
 *                     patent validation campaigns (/api/validation/*)
 *   - explain       : ECPE endpoints, explanations, forensic audit, adaptive intel
 *   - invites       : admin bans, QA bypass, invite codes, access requests
 *   - memory        : /api/memory/*, /api/public/memory/*, /api/admin/memory/*,
 *                     /api/admin/outcome-stats
 *   - operations    : cost & speed dashboard, evaluation runner, issue reports,
 *                     admin log-sessions, pricing & shielded-mode settings
 *   - patterns      : cross-run patterns, behavioral feedback, resonance patterns
 *   - deploy-hook   : post-deploy benchmark trigger + run history
 *
 * Shared HTTP helpers (so future router extractions are mechanical):
 *   server/lib/http/helpers.ts — getSessionToken, requireAdminToken,
 *   logApiError, getClientIp, AuthedRequest.
 */
export function mountDomainRouters(app: Express): void {
  app.use(runtimeStatsRouter);
  app.use(systemHealthRouter);
  app.use(verifyRouter);
  app.use(webhooksRouter);
  app.use(memoryRouter);
  app.use(evidenceRouter);
  app.use(analyticsRouter);
  app.use(benchmarksRouter);
  app.use(billingRouter);
  app.use(emergenceRouter);
  app.use(evolutionRouter);
  app.use(explainRouter);
  app.use(invitesRouter);
  app.use(operationsRouter);
  app.use(patternsRouter);
  app.use(deployHookRouter);
}
