import express, { type Request, Response, NextFunction } from "express";
import compression from "compression";
import { registerRoutes, seedDatabase } from "./routes";
import { legacyWriteSessionStatusColumns } from "./lib/runtime/terminal-outcome/legacy-fallback";
import { seedEfRegistry } from "./lib/runtime/seed-ef-registry";
import { seedProtocolTiers, seedSubscriptionPlans, seedCreditPacks } from "./v1-routes";
import { signalBound, bindGate, isServerBound } from "./lib/background/lifecycle";
import { serveStatic } from "./static";
import { createServer } from "http";
import cookieParser from "cookie-parser";
import { csrfProtection } from "./lib/csrf";
import { isEmailConfigured } from "./lib/email-service";
import type { Socket } from "net";
import { HTTP_TIMEOUT_CONFIG, WATCHDOG_CONFIG } from "./lib/config/infra-timeouts";
import { REPAIR_TERMINAL_STATUS_SET, STATUS_TO_PUBLICATION_STATE as TAXONOMY_STATUS_TO_PUBLICATION_STATE } from "./lib/runtime/status-taxonomy";

// Task #1554 — all HTTP timeout and watchdog values resolved from env-configurable
// helpers in server/lib/config/infra-timeouts.ts (exported, unit-tested).
const HTTP_KEEPALIVE_TIMEOUT_MS   = HTTP_TIMEOUT_CONFIG.keepAliveTimeoutMs;
const _effectiveHeadersTimeout    = HTTP_TIMEOUT_CONFIG.headersTimeoutMs;
const HTTP_REQUEST_TIMEOUT_MS     = HTTP_TIMEOUT_CONFIG.requestTimeoutMs;
const WATCHDOG_INTERVAL_MS        = WATCHDOG_CONFIG.intervalMs;
const WATCHDOG_STUCK_THRESHOLD_MS = WATCHDOG_CONFIG.stuckThresholdMs;

const app = express();
app.disable("x-powered-by");
app.set("trust proxy", 1);

// Task #1554 — gzip compression. Registered as the first middleware so all
// eligible responses (JSON, HTML, JS, CSS, text) are compressed before
// reaching the client.
//
// Streaming safety: SSE (text/event-stream), chunked progressive output, and
// live-progress feeds must NEVER be buffered by compression. We bypass on:
//  1. Content-Type includes "text/event-stream" — explicit SSE routes
//  2. Transfer-Encoding includes "chunked" — already-chunked streaming output
//  3. Known streaming route path prefixes (stream, progress, live-progress)
//  4. Caller's explicit x-no-compression header
//
// Websocket upgrades never reach Express middleware (handled at TCP level).

// Routes whose progressive/streaming nature makes compression unsafe.
// These are path prefixes checked against req.path before any buffering occurs.
const STREAMING_PATH_PREFIXES = [
  "/api/sessions/",   // covers /api/sessions/:id/stream and progress feeds
  "/api/progress/",
  "/api/live",
];

function isStreamingPath(path: string): boolean {
  return STREAMING_PATH_PREFIXES.some(prefix => path.startsWith(prefix))
    && /\/(stream|progress|live|sse|feed|events)(\/|$)/i.test(path);
}

// Exported for unit testing.
export function compressionFilter(req: import("express").Request, res: import("express").Response): boolean {
  // 1. SSE content-type — most reliable signal when headers are set early.
  const contentType = res.getHeader("Content-Type");
  if (typeof contentType === "string" && contentType.includes("text/event-stream")) {
    return false;
  }
  // 2. Chunked transfer-encoding — response is already being streamed.
  const transferEncoding = res.getHeader("Transfer-Encoding");
  if (typeof transferEncoding === "string" && transferEncoding.includes("chunked")) {
    return false;
  }
  // 3. Known streaming route paths — defence-in-depth before Content-Type is set.
  if (isStreamingPath(req.path)) {
    return false;
  }
  // 4. Caller explicitly opts out.
  if (req.headers["x-no-compression"]) {
    return false;
  }
  return compression.filter(req, res);
}

app.use(
  compression({
    filter: compressionFilter,
    level: 6,       // balanced CPU/compression ratio
    threshold: 1024, // skip responses under 1 KB (not worth the CPU)
  }),
);
console.log("[compression] gzip middleware registered; SSE/chunked/streaming routes bypassed");

app.use(cookieParser());
const httpServer = createServer(app);

// Task #1554 — apply HTTP server-level timeouts after server creation.
// keepAliveTimeout: closes idle keepalive connections after N ms (prevents zombie sockets).
// headersTimeout: must be > keepAliveTimeout (enforced by _effectiveHeadersTimeout above).
// requestTimeout: applies per-request; 600 s keeps long-running AI sessions alive without
//   infinite hangs on truly abandoned connections. Does NOT use short express middleware
//   timeouts which would kill valid runs.
httpServer.keepAliveTimeout = HTTP_KEEPALIVE_TIMEOUT_MS;
httpServer.headersTimeout = _effectiveHeadersTimeout;
httpServer.requestTimeout = HTTP_REQUEST_TIMEOUT_MS;

console.log(
  `[http-timeout] configured keepAliveTimeout=${HTTP_KEEPALIVE_TIMEOUT_MS}ms headersTimeout=${_effectiveHeadersTimeout}ms requestTimeout=${HTTP_REQUEST_TIMEOUT_MS}ms`,
);

// Task #1554 — aborted-request observability and cleanup.
// When a client disconnects mid-flight (network drop, browser navigation away,
// proxy timeout), Node emits a "close" event on the request before the response
// is finished. We log this so orphaned long-running AI tasks become visible in
// operator logs.
//
// IMPORTANT — do NOT call req.socket.destroy() here.
// In Node.js 20+ the IncomingMessage "close" event fires as soon as the request
// body has been fully consumed by body-parser (express.json), even when the TCP
// connection is still perfectly alive and the handler is mid-flight on its first
// async DB await.  Destroying the socket at that point kills every POST route
// that performs any async work before sending a response (login, invite-redeem,
// run submission, …).  Genuinely stalled connections are cleaned up by the
// HTTP-level requestTimeout (600 s) configured above.
httpServer.on("request", (req, res) => {
  // Timeout: requestTimeout fired — the socket is still alive but the request
  // stalled. Node will auto-destroy the socket; we log for observability.
  res.once("timeout", () => {
    console.warn(
      `[http-abort] request_timeout fired method=${req.method} url=${req.url ?? "?"} — socket will be destroyed`,
    );
  });

  // Observability only: log when the response was not completed before the
  // request stream closed.  Socket teardown is intentionally omitted — see
  // the note above.
  req.once("close", () => {
    if (!res.writableEnded) {
      console.warn(
        `[http-abort] client_disconnected method=${req.method} url=${req.url ?? "?"} — response was not completed; orphaned work may still be running`,
      );
    }
  });
});

// Track active connections so we can force-destroy them during shutdown,
// ensuring the port is released before process.exit().
const activeConnections = new Set<Socket>();
httpServer.on("connection", (socket: Socket) => {
  activeConnections.add(socket);
  socket.once("close", () => activeConnections.delete(socket));
});

function destroyActiveConnections(): void {
  if (activeConnections.size > 0) {
    console.log(`[SHUTDOWN] Destroying ${activeConnections.size} active connection(s) to release port.`);
    for (const socket of activeConnections) {
      socket.destroy();
    }
    activeConnections.clear();
  }
}

declare module "http" {
  interface IncomingMessage {
    rawBody: unknown;
  }
}

app.use(
  express.json({
    limit: "15mb", // 15MB to accommodate ~10MB files sent as base64 data URLs (~33% inflation)

    verify: (req, _res, buf) => {
      req.rawBody = buf;
    },
  }),
);

app.use(express.urlencoded({ extended: false }));

app.use(csrfProtection());

app.use((_req, res, next) => {
  const isDev = process.env.NODE_ENV !== "production";
  const directives = [
    "default-src 'self'",
    isDev
      ? "script-src 'self' 'unsafe-inline' 'unsafe-eval'"
      : "script-src 'self' 'unsafe-eval'",
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "font-src 'self' https://fonts.gstatic.com",
    isDev
      ? "connect-src 'self' ws: wss:"
      : "connect-src 'self'",
    "img-src 'self' data: blob:",
    "frame-ancestors 'self'",
    "base-uri 'self'",
    "form-action 'self'",
  ];
  res.setHeader("Content-Security-Policy", directives.join("; "));
  next();
});

export function log(message: string, source = "express") {
  const formattedTime = new Date().toLocaleTimeString("en-US", {
    hour: "numeric",
    minute: "2-digit",
    second: "2-digit",
    hour12: true,
  });

  console.log(`${formattedTime} [${source}] ${message}`);
}

// Boot-hygiene readiness gate (task #762).
// `bootReady` flips to true only after all required seeds complete. Until then,
// /healthz/ready returns 503 so load balancers / uptime monitors can defer
// traffic until the server is actually ready to serve correct data.
let bootReady = false;
let bootError: string | null = null;
const PROCESS_START_TIME = Date.now();

app.get("/healthz/live", (_req, res) => {
  res.status(200).json({
    status: "alive",
    pid: process.pid,
    uptimeMs: Date.now() - PROCESS_START_TIME,
  });
});

async function handleReadinessCheck(_req: import("express").Request, res: import("express").Response) {
  if (!bootReady) {
    return res.status(503).json({
      status: "not_ready",
      reason: bootError ?? "seeds_pending",
      uptimeMs: Date.now() - PROCESS_START_TIME,
    });
  }
  if (!isServerBound()) {
    return res.status(503).json({
      status: "not_ready",
      reason: "not_bound",
      uptimeMs: Date.now() - PROCESS_START_TIME,
    });
  }
  try {
    const { db } = await import("./db");
    const { sql } = await import("drizzle-orm");
    await db.execute(sql`SELECT 1`);
    return res.status(200).json({
      status: "ready",
      uptimeMs: Date.now() - PROCESS_START_TIME,
    });
  } catch (err) {
    return res.status(503).json({
      status: "not_ready",
      reason: "db_unreachable",
      error: err instanceof Error ? err.message : String(err),
    });
  }
}

app.get("/healthz/ready", handleReadinessCheck);

// Task #1459 (#778): `/healthz` returns the same readiness payload directly
// (not a redirect) so health probes that do not follow 3xx still receive a
// proper 503/200 based on boot + bind + DB state.
app.get("/healthz", handleReadinessCheck);

app.use((req, res, next) => {
  const start = Date.now();
  const path = req.path;
  let capturedJsonResponse: Record<string, any> | undefined = undefined;

  const originalResJson = res.json;
  res.json = function (bodyJson, ...args) {
    capturedJsonResponse = bodyJson;
    return originalResJson.apply(res, [bodyJson, ...args]);
  };

  res.on("finish", () => {
    const duration = Date.now() - start;
    if (path.startsWith("/api")) {
      let logLine = `${req.method} ${path} ${res.statusCode} in ${duration}ms`;
      if (capturedJsonResponse) {
        logLine += ` :: ${JSON.stringify(capturedJsonResponse)}`;
      }

      log(logLine);
    }
  });

  next();
});

(async () => {
  // Task #1461: Run pending migrations before anything else so the DB schema
  // is up-to-date before schema-health checks, seeds, or route registration.
  // drizzle-orm's migrate() is idempotent — it reads drizzle.__drizzle_migrations
  // and only applies entries not yet recorded. Safe to run on every boot.
  const { runMigrations } = await import("./lib/boot/run-migrations");
  const migStart = Date.now();
  const migResult = await runMigrations();
  if (!migResult.applied) {
    console.error(`[MIGRATIONS] Failed to apply migrations: ${migResult.error}`);
    process.exit(1);
  }
  console.log(`[MIGRATIONS] Migration check completed in ${Date.now() - migStart}ms`);

  const { checkSchemaHealth } = await import("./lib/schema-health");
  try {
    const health = await checkSchemaHealth();
    if (!health.valid) {
      console.error("[SCHEMA-HEALTH] Schema validation FAILED — refusing to start.");
      if (health.missingTables.length > 0) {
        console.error(`[SCHEMA-HEALTH] Missing tables: ${health.missingTables.join(", ")}`);
      }
      if (health.missingColumns.length > 0) {
        console.error(`[SCHEMA-HEALTH] Missing columns: ${health.missingColumns.map(c => `${c.table}.${c.column}`).join(", ")}`);
      }
      console.error("[SCHEMA-HEALTH] Run 'npx drizzle-kit generate' to author a migration for the schema drift, then 'npm run db:migrate' to apply it.");
      process.exit(1);
    }
    console.log(`[SCHEMA-HEALTH] Schema validation passed at ${health.checkedAt}`);
  } catch (err) {
    console.error("[SCHEMA-HEALTH] Schema health check failed:", err);
    process.exit(1);
  }

  try {
    const { db } = await import("./db");
    const { sql } = await import("drizzle-orm");
    await db.execute(sql`UPDATE user_sessions SET is_admin = false WHERE is_admin = true`);
  } catch (err) {
    console.error("[SECURITY] Failed to clear legacy admin sessions:", err);
  }

  if (isEmailConfigured()) {
    console.log("[EMAIL] SMTP is configured — completion emails will be sent.");
  } else {
    console.warn("[EMAIL] WARNING: SMTP is NOT configured (SMTP_HOST, SMTP_USER, or SMTP_PASS missing). Completion emails will not be sent.");
  }

  if (process.env.NODE_ENV === "production") {
    const requiredProductionSecrets: { key: string; description: string }[] = [
      {
        key: "PAYPAL_WEBHOOK_ID",
        description: "Required for PayPal webhook signature verification. Without it, all incoming PayPal webhook events are rejected and billing lifecycle updates will not be processed.",
      },
    ];
    let missingCount = 0;
    for (const { key, description } of requiredProductionSecrets) {
      if (!process.env[key]) {
        console.error(`[PRODUCTION-READINESS] MISSING required secret: ${key} — ${description}`);
        missingCount++;
      }
    }
    if (missingCount > 0) {
      console.error(`[PRODUCTION-READINESS] ${missingCount} required production secret(s) are not configured. Refusing to start.`);
      process.exit(1);
    } else {
      console.log("[PRODUCTION-READINESS] All required production secrets are configured.");
    }
  }

  await registerRoutes(httpServer, app);

  // Boot-time admin route inventory parity check — warns for any /api/admin
  // route registered on the Express app but missing from ROUTE_INVENTORY.
  {
    const { auditAdminRouteInventory } = await import("./lib/admin-access-control/route-inventory");
    auditAdminRouteInventory(app);
  }

  // BOOT HYGIENE (task #762):
  // Await all required seeds BEFORE binding the HTTP listener so a request hitting
  // /billing/tiers (or any seed-dependent route) between bind and seed-completion
  // cannot see stale or empty data. If any required seed fails, fail closed:
  // log and exit non-zero so the deploy / restart loop surfaces the error.
  const requiredSeeds: Array<{ name: string; run: () => Promise<unknown> }> = [
    { name: "seedDatabase", run: seedDatabase },
    { name: "seedEfRegistry", run: seedEfRegistry },
    { name: "seedProtocolTiers", run: seedProtocolTiers },
    { name: "seedSubscriptionPlans", run: seedSubscriptionPlans },
    { name: "seedCreditPacks", run: seedCreditPacks },
  ];
  const seedStart = Date.now();
  console.log(`[BOOT] Running ${requiredSeeds.length} required seed(s) before bind...`);
  const seedResults = await Promise.allSettled(requiredSeeds.map(s => s.run()));
  const failures: string[] = [];
  seedResults.forEach((r, i) => {
    const seedName = requiredSeeds[i].name;
    if (r.status === "rejected") {
      const reason = r.reason instanceof Error ? r.reason.message : String(r.reason);
      console.error(`[BOOT] FAIL: ${seedName} — ${reason}`);
      failures.push(`${seedName}: ${reason}`);
    }
  });
  if (failures.length > 0) {
    bootError = `seed_failure: ${failures.join("; ")}`;
    console.error(`[BOOT] FATAL: ${failures.length} required seed(s) failed — refusing to bind. Server is failing closed.`);
    process.exit(1);
  }
  bootReady = true;
  console.log(`[BOOT] All required seeds completed in ${Date.now() - seedStart}ms — awaiting bind.`);

  // Task #1404 — flag-state audit log so every process start produces a
  // verifiable record of which output flags are active. Each flag maps to an
  // env var that must be "1" in both dev and prod (shared environment). This
  // log line is present in every boot trace and is checked by the production
  // verification step.
  {
    const FLAG_NAMES = [
      "SYNTHESIS_NORMALIZATION_V1",
      "DELIVERY_TIERS_V1",
      "MASTER_COHERENCE_V1",
      "RUNTIME_ATTRIBUTION_ENABLED",
    ] as const;
    // Use the same truthy set as feature-flags.ts readBoolEnv to avoid
    // false negatives for other accepted values ("true"/"on"/"yes").
    const TRUTHY_ENV = new Set(["1", "true", "on", "yes"]);
    const flagStates = Object.fromEntries(
      FLAG_NAMES.map((k) => [k, process.env[k] ?? "(unset)"]),
    );
    const allActive = FLAG_NAMES.every((k) =>
      TRUTHY_ENV.has((process.env[k] ?? "").trim().toLowerCase()),
    );
    console.log(
      `[BOOT] Output flags (Task #1404): ${JSON.stringify(flagStates)} — all active: ${allActive}`,
    );
    // AUTHORITATIVE_SYNTHESIS_STATE_V1 uses strict === "true" parsing (not readBoolEnv).
    // Setting it to "1"/"on"/"yes" will NOT activate it — only the exact string "true" does.
    // Logged separately so operators can verify the actual env value at boot time.
    console.log(
      `[BOOT] AUTHORITATIVE_SYNTHESIS_STATE_V1=${process.env.AUTHORITATIVE_SYNTHESIS_STATE_V1 ?? "(unset)"} — active: ${process.env.AUTHORITATIVE_SYNTHESIS_STATE_V1 === "true"} (requires exact "true"; "1"/"on"/"yes" do NOT activate)`,
    );
  }

  // Task #1670 — Boot-time version capture + structured [BOOT] audit entry.
  // Hydrate the migration version from the DB (migrations ran successfully above,
  // so the table is guaranteed to be reachable at this point), then emit a single
  // structured log line that contains all verifiable deploy-identity fields.
  {
    const { hydrateVersionInfo, getVersionInfo } = await import("./lib/boot/version-info");
    await hydrateVersionInfo();
    const versionInfo = getVersionInfo();
    console.log(
      `[BOOT] deploy-identity gitSha=${versionInfo.gitSha} buildTimestamp=${versionInfo.buildTimestamp} migrationVersion=${versionInfo.migrationVersion} terminalOutcomeMode=${versionInfo.terminalOutcomeMode} synthesisFlags=${JSON.stringify(versionInfo.synthesisFlags)}`,
    );
  }

  app.use((err: any, _req: Request, res: Response, next: NextFunction) => {
    const status = err.status || err.statusCode || 500;
    const message = err.message || "Internal Server Error";

    console.error("Internal Server Error:", err);

    if (res.headersSent) {
      return next(err);
    }

    return res.status(status).json({ message });
  });

  // importantly only setup vite in development and after
  // setting up all the other routes so the catch-all route
  // doesn't interfere with the other routes
  if (process.env.NODE_ENV === "production") {
    serveStatic(app);
  } else {
    const { setupVite } = await import("./vite");
    await setupVite(httpServer, app);
  }

  // ALWAYS serve the app on the port specified in the environment variable PORT
  // Other ports are firewalled. Default to 5000 if not specified.
  // this serves both the API and the client.
  // It is the only port that is not firewalled.
  const port = parseInt(process.env.PORT || "5000", 10);

  // Preflight: attempt to kill any stale process holding the port before binding.
  // This covers the common Replit restart-without-clean-shutdown case.
  try {
    const { execSync } = await import("child_process");
    const result = execSync(`fuser ${port}/tcp 2>/dev/null || true`, { encoding: "utf8" }).trim();
    if (result) {
      console.warn(`[STARTUP] Port ${port} held by PID(s) ${result} — sending SIGTERM to clear stale listener`);
      try {
        execSync(`fuser -k -TERM ${port}/tcp 2>/dev/null || true`);
        // Give the old process a moment to release the port
        await new Promise<void>(r => setTimeout(r, 500));
      } catch {
        // Non-fatal: SIGTERM may fail if process already exited; binding will proceed normally
      }
    }
  } catch {
    // fuser not available on all systems — proceed without preflight
  }

  const startServer = (retriesLeft: number) => {
    const onError = (err: NodeJS.ErrnoException) => {
      if (err.code === "EADDRINUSE" && retriesLeft > 0) {
        console.warn(`[STARTUP] Port ${port} in use — retrying in 2s (${retriesLeft} retries left)`);
        httpServer.close(() => {
          setTimeout(() => startServer(retriesLeft - 1), 2000);
        });
      } else {
        console.error(`[STARTUP] Failed to bind port ${port}:`, err.message);
        process.exit(1);
      }
    };
    httpServer.once("error", onError);
    httpServer.listen({ port, host: "0.0.0.0", reusePort: true }, () => {
      httpServer.removeListener("error", onError);
      log(`serving on port ${port}`);
      // Boot hygiene (task #762): release the background-lifecycle gate now that
      // the listener is bound. All deferred IIFEs / setIntervals in routes.ts
      // (orphan cleanup, schema migrations, watchdogs, periodic cleaners) are
      // awaiting `bindGate` and will start running only at this point —
      // clearly marked with `[BOOT-BG]` log lines.
      signalBound();
    });
  };
  startServer(5);

  const { storage } = await import("./storage");

  // Task #751: removed boot-time verification ID backfill. New session inserts
  // assign verificationId atomically in storage.createSession /
  // createSessionWithAuditLogs. Existing null IDs were one-time backfilled by
  // migration 0022_data_integrity_emergency.sql.

  // Task #1052 step 5 (#778): stuck-session recovery — task #762.
  // Was a one-shot post-bind IIFE that fired immediately at boot, which
  // (a) made cold-start logs noisy and (b) meant a session that got
  // stuck mid-day waited until the next process restart to be swept.
  // Now scheduled as a recurring background worker: first run 30 s
  // after bind, then hourly. Behavior of each sweep is unchanged.
  const stuckSessionRecoverySweep = async () => {
    console.log("[BOOT-BG] starting: stuck-session recovery sweep");
    try {
      const stuckSessions = await storage.detectStuckSessions(5);
      if (stuckSessions.length > 0) {
        console.log(`[RECOVERY] Found ${stuckSessions.length} interrupted session(s) from prior run`);
        // V2: route recovery through persistTerminalOutcome instead of atomicFinalizeSession.
        const { isTerminalOutcomeV2Enabled, persistTerminalOutcome, resolveTerminalOutcome } =
          await import("./lib/runtime/terminal-outcome");
        const v2Enabled = isTerminalOutcomeV2Enabled();
        for (const s of stuckSessions) {
          if (s.status === "finalizing") {
            if (v2Enabled) {
              try {
                const userInput =
                  ((s as Record<string, unknown>).userInput as string | undefined) ?? "";
                const outcome = resolveTerminalOutcome({
                  sessionId: s.id,
                  userInput,
                  standardOutput: s.standardOutput || null,
                  synthesizedOutput: s.synthesizedOutput || null,
                  routeFamily: ((s as Record<string, unknown>).routeFamily as string | null) ?? null,
                });
                await persistTerminalOutcome(storage, outcome);
                console.log(`[RECOVERY] Session ${s.id}: V2 chokepoint persisted publicationState='${outcome.publicationState}'`);
                await storage.createAuditLog({
                  sessionId: s.id,
                  action: "session_recovery_finalized",
                  details: { previousStatus: "finalizing", recoveredAt: new Date().toISOString(), via: "persistTerminalOutcome", v2: true, publicationState: outcome.publicationState },
                });
              } catch (v2Err) {
                console.error(`[RECOVERY] Session ${s.id}: V2 finalize failed:`, v2Err instanceof Error ? v2Err.message : String(v2Err));
                await storage.createAuditLog({
                  sessionId: s.id,
                  action: "session_recovery_failed",
                  details: { previousStatus: "finalizing", reason: v2Err instanceof Error ? v2Err.message : String(v2Err), via: "persistTerminalOutcome", v2: true, recoveredAt: new Date().toISOString(), severity: "critical" },
                });
              }
              continue;
            }
            const finalizeResult = await storage.atomicFinalizeSession(s.id, s.currentPhaseIndex, s.phaseRoute ?? undefined);
            if (finalizeResult.success) {
              try {
                const { applyFinalizationGate } = await import("./lib/runtime/finalization-gate");
                await applyFinalizationGate(s.id);
              } catch (fgErr) {
                console.warn(`[RECOVERY] Session ${s.id}: Finalization gate failed during recovery — status may be inaccurate`, fgErr);
              }
              console.log(`[RECOVERY] Session ${s.id}: Was finalizing with synthesizedOutput — atomically marked completed`);
              await storage.createAuditLog({
                sessionId: s.id,
                action: "session_recovery_finalized",
                details: { previousStatus: "finalizing", recoveredAt: new Date().toISOString() },
              });
            } else {
              const recoveryIsSynthMissing = finalizeResult.reason?.includes("synthesizedOutput") || finalizeResult.reason?.includes("NULL or empty");
              if (recoveryIsSynthMissing) {
                console.log(`[RECOVERY] Session ${s.id}: Was finalizing but synthesized output missing (${finalizeResult.reason}) — already marked failed by guard`);
              } else {
                console.log(`[RECOVERY] Session ${s.id}: Was finalizing but atomic finalization returned !success (${finalizeResult.reason}) — benign, session likely already transitioned`);
              }
              await storage.createAuditLog({
                sessionId: s.id,
                action: "session_recovery_failed",
                details: { previousStatus: "finalizing", reason: finalizeResult.reason || "synthesizedOutput was NULL at recovery", recoveredAt: new Date().toISOString(), severity: "critical" },
              });
            }
          } else {
            const phaseExecs = await storage.getPhaseExecutions(s.id);
            const passedCount = phaseExecs.filter(pe => pe.status === "passed").length;
            if (passedCount > 0 || s.currentPhaseIndex > 0) {
              await storage.updateSessionStatus(s.id, "interrupted", s.currentPhaseIndex);
              console.log(`[RECOVERY] Session ${s.id}: Had progress (${passedCount} phases passed, index ${s.currentPhaseIndex}) — marked interrupted`);
              await storage.createAuditLog({
                sessionId: s.id,
                action: "session_recovery_interrupted",
                details: {
                  passedPhases: passedCount,
                  currentPhaseIndex: s.currentPhaseIndex,
                  previousStatus: s.status,
                  recoveredAt: new Date().toISOString(),
                },
              });
            } else {
              console.log(`[RECOVERY] Session ${s.id}: No progress — marking failed`);
              await legacyWriteSessionStatusColumns(s.id, "failed", 0);
              await storage.createAuditLog({
                sessionId: s.id,
                action: "session_recovery_failed",
                details: { previousStatus: s.status, reason: "No phases completed before interruption" },
              });
            }
          }
        }
      }
    } catch (err) {
      console.error("[RECOVERY] Startup session recovery failed:", err);
    }
  };

  // ── Task #834 / Task #1459 (#777): periodic finalization-stall watchdog ──
  // Sessions that crossed into the `finalizing` status but never reached
  // their atomicFinalizeSession boundary (e.g., the finalize pipeline
  // threw before the gated finalize was invoked) would otherwise sit in
  // `finalizing` indefinitely until the next process restart.  This sweep
  // re-runs the same recovery logic as the boot-time pass on a 2-minute
  // cadence so stuck sessions self-heal within the soft window.
  //
  // Task #1459 (#777): converted from a raw IIFE with manual setTimeout /
  // setInterval to registerWorker, giving it overlap protection and
  // shutdown coordination consistent with the other background sweeps.
  const { decideStuckFinalizationAction } = await import("./lib/runtime/output-tail-cleanup");
  const { isSessionActive } = await import("./lib/runtime/session-tracker");
  const finalizationStallSweep = async () => {
    try {
      const candidates = await storage.getSessionsByStatuses(["finalizing"]);
      const now = Date.now();
      for (const s of candidates) {
        const updatedAtMs = s.updatedAt ? new Date(s.updatedAt).getTime() : 0;
        const createdAtMs = s.createdAt ? new Date(s.createdAt).getTime() : 0;
        const lastActivity = Math.max(updatedAtMs, createdAtMs);
        if (lastActivity === 0) continue;

        // Task #1554 — watchdog safety: never kill a session that has an active
        // provider call in flight (tracked by session-tracker refcount). An active
        // session has a known live call — the heartbeat is fresh by definition.
        // Interrupting it here would race with the in-flight call's completion path.
        if (isSessionActive(s.id)) {
          console.log(
            `[watchdog] Session ${s.id}: skipping — isSessionActive=true (active provider call in flight)`,
          );
          continue;
        }

        // Task #1554 — pass env-configurable soft threshold to predicate.
        // WATCHDOG_STUCK_THRESHOLD_MS (default 240 s) is the soft window;
        // hard cutoff is 3× soft to preserve the original ratio heuristic.
        const decision = decideStuckFinalizationAction({
          status: s.status,
          synthesizedOutputPresent: !!(s.synthesizedOutput && s.synthesizedOutput.trim().length > 0),
          msSinceLastActivity: now - lastActivity,
          softThresholdMs: WATCHDOG_STUCK_THRESHOLD_MS,
          hardThresholdMs: WATCHDOG_STUCK_THRESHOLD_MS * 3,
        });
        if (!decision.rescue) continue;
        console.warn(`[FINALIZATION-WATCHDOG] Session ${s.id}: ${decision.action} — ${decision.reason}`);
        const { isTerminalOutcomeV2Enabled: _v2On, persistTerminalOutcome: _v2Persist, resolveTerminalOutcome: _v2Resolve, buildFailureEnvelopeOutcome: _v2Failure } =
          await import("./lib/runtime/terminal-outcome");
        const _watchdogV2 = _v2On();
        if (decision.action === "atomic_finalize") {
          try {
            if (_watchdogV2) {
              const userInput =
                ((s as Record<string, unknown>).userInput as string | undefined) ?? "";
              const outcome = _v2Resolve({
                sessionId: s.id,
                userInput,
                standardOutput: s.standardOutput || null,
                synthesizedOutput: s.synthesizedOutput || null,
              });
              await _v2Persist(storage, outcome);
              await storage.createAuditLog({
                sessionId: s.id,
                action: "session_recovery_finalized",
                details: {
                  previousStatus: "finalizing",
                  trigger: "periodic_watchdog",
                  msSinceLastActivity: now - lastActivity,
                  recoveredAt: new Date().toISOString(),
                  via: "persistTerminalOutcome",
                  v2: true,
                  publicationState: outcome.publicationState,
                },
              }).catch(() => {});
              continue;
            }
            const finalizeResult = await storage.atomicFinalizeSession(
              s.id,
              s.currentPhaseIndex,
              s.phaseRoute ?? undefined,
            );
            if (finalizeResult.success) {
              try {
                const { applyFinalizationGate } = await import("./lib/runtime/finalization-gate");
                await applyFinalizationGate(s.id);
              } catch (fgErr) {
                console.warn(`[FINALIZATION-WATCHDOG] Session ${s.id}: gate failed during rescue:`, fgErr);
              }
              await storage.createAuditLog({
                sessionId: s.id,
                action: "session_recovery_finalized",
                details: {
                  previousStatus: "finalizing",
                  trigger: "periodic_watchdog",
                  msSinceLastActivity: now - lastActivity,
                  recoveredAt: new Date().toISOString(),
                },
              }).catch(() => {});
            } else {
              await storage.createAuditLog({
                sessionId: s.id,
                action: "session_recovery_failed",
                details: {
                  previousStatus: "finalizing",
                  trigger: "periodic_watchdog",
                  reason: finalizeResult.reason || "atomicFinalizeSession returned !success",
                  recoveredAt: new Date().toISOString(),
                },
              }).catch(() => {});
            }
          } catch (rescueErr) {
            console.error(`[FINALIZATION-WATCHDOG] Session ${s.id}: rescue threw:`, rescueErr);
          }
        } else if (decision.action === "force_failed") {
          try {
            if (_watchdogV2) {
              const failureOutcome = _v2Failure({
                sessionId: s.id,
                errorMessage: `finalization_stall: stuck in finalizing for ${Math.round((now - lastActivity) / 1000)}s with no synthesized output`,
                errorClass: "finalization_stall_no_synth",
              });
              await _v2Persist(storage, failureOutcome);
              await storage.createAuditLog({
                sessionId: s.id,
                action: "session_recovery_failed",
                details: {
                  previousStatus: "finalizing",
                  trigger: "periodic_watchdog",
                  reason: "finalization_stall_no_synth",
                  msSinceLastActivity: now - lastActivity,
                  recoveredAt: new Date().toISOString(),
                  severity: "critical",
                  via: "persistTerminalOutcome",
                  v2: true,
                },
              }).catch(() => {});
              continue;
            }
            await legacyWriteSessionStatusColumns(s.id, "failed", s.currentPhaseIndex);
            await storage.updateSessionStandardError(
              s.id,
              `finalization_stall: stuck in finalizing for ${Math.round((now - lastActivity) / 1000)}s with no synthesized output`,
            ).catch(() => {});
            await storage.createAuditLog({
              sessionId: s.id,
              action: "session_recovery_failed",
              details: {
                previousStatus: "finalizing",
                trigger: "periodic_watchdog",
                reason: "finalization_stall_no_synth",
                msSinceLastActivity: now - lastActivity,
                recoveredAt: new Date().toISOString(),
                severity: "critical",
              },
            }).catch(() => {});
          } catch (forceErr) {
            console.error(`[FINALIZATION-WATCHDOG] Session ${s.id}: force-failed threw:`, forceErr);
          }
        }
      }
    } catch (err) {
      console.error("[FINALIZATION-WATCHDOG] sweep failed:", err);
    }
  };

  // Task #1052 step 5 (#778): startup integrity scan — task #762.
  // Same restructure as the stuck-session sweep: was a one-shot post-bind
  // IIFE, now scheduled as a recurring background worker (first run 30 s
  // after bind, then hourly). Verifies progressive state and baseline
  // integrity for active sessions; targets running/finalizing sessions
  // (primary) and recent completed sessions (baseline check).
  // Non-blocking; structured audit log warnings on each detected issue.
  const startupIntegrityScanSweep = async () => {
    console.log("[BOOT-BG] starting: startup integrity scan");
    try {
      // Task #739: aggregate per-session integrity findings into a single summary
      // line per issue type to reduce startup log noise while preserving the full
      // audit trail in structured audit logs.
      const progressiveGapSessions: number[] = [];
      const displayMismatchSessions: number[] = [];
      const rawMissingSessions: number[] = [];

      // Primary: scan running/finalizing sessions for progressive state gaps.
      // routePhaseCount proxy: currentPhaseIndex (number of phases advanced through so far).
      const activeSessions = await storage.getSessionsByStatuses(["running", "in_progress", "finalizing"]);
      for (const s of activeSessions) {
        const ai = (s.adaptiveIntelligence as Record<string, unknown>) || {};
        const isDecisionSession = ai.isDecisionSession === true;
        const trackedPhases = (ai.progressiveStatePhases as string[] | undefined) || [];
        // currentPhaseIndex is the routePhaseCount proxy: it reflects how many phases the session
        // has advanced through. Decision sessions should have progressive state tracked for each.
        const routePhaseCount = s.currentPhaseIndex ?? 0;

        if (isDecisionSession && routePhaseCount > 0 && trackedPhases.length < routePhaseCount) {
          const gap = routePhaseCount - trackedPhases.length;
          progressiveGapSessions.push(s.id);
          await storage.createAuditLog({
            sessionId: s.id,
            action: "startup_integrity_warning",
            details: {
              issue: "progressive_state_phases_below_route_phase_count",
              trackedPhasesCount: trackedPhases.length,
              routePhaseCount,
              gapCount: gap,
              sessionStatus: s.status,
              severity: "warning",
            },
          });
        }
      }

      // Secondary: check recent completed/failed sessions for raw/processed baseline ambiguity
      // and derivative contamination (standardOutput containing synthesis block markers).
      const SYNTHESIS_MARKERS = ["<!-- BLOCK_CORE_READ -->", "<!-- BLOCK_EXECUTIVE_BRIEF -->", "<!-- BLOCK_FULL_ANALYSIS -->"];
      const recentSessions = await storage.getRecentSessions(20);
      for (const s of recentSessions) {
        if (s.status !== "completed" && s.status !== "failed") continue;
        const stdOutput = s.standardOutput ?? "";
        const hasRawBaseline = stdOutput.length > 50;
        const hasFormattedOutput = typeof s.synthesizedOutput === "string" && s.synthesizedOutput.length > 50;

        // Check for derivative contamination: synthesis markers in raw baseline field.
        const contaminatingMarker = SYNTHESIS_MARKERS.find(m => stdOutput.includes(m));
        if (contaminatingMarker) {
          displayMismatchSessions.push(s.id);
          await storage.createAuditLog({
            sessionId: s.id,
            action: "startup_integrity_warning",
            details: {
              issue: "display_source_mismatch",
              detectedMarker: contaminatingMarker,
              sessionStatus: s.status,
              standardOutputLength: stdOutput.length,
              severity: "error",
            },
          });
        }

        if (!hasRawBaseline && hasFormattedOutput) {
          // Task #1547 — Intentional baseline-unavailable states must NOT be
          // flagged as integrity violations. When the baseline runner fails over
          // (or gives up after all providers are exhausted), it persists a
          // non-null baseline_status of "failed", "timed_out", or "unavailable".
          // These are expected machine-readable markers: flagging them as corrupt
          // produces noisy false positives in every startup scan.
          const baselineStatusOk = (s as Record<string, unknown>).baselineStatus;
          const isIntentionalAbsence =
            baselineStatusOk === "failed" ||
            baselineStatusOk === "timed_out" ||
            baselineStatusOk === "unavailable" ||
            baselineStatusOk === "credits_exhausted" ||
            baselineStatusOk === "failed_over";
          if (!isIntentionalAbsence) {
            rawMissingSessions.push(s.id);
            await storage.createAuditLog({
              sessionId: s.id,
              action: "startup_integrity_warning",
              details: {
                issue: "raw_missing_formatted_present",
                sessionStatus: s.status,
                baselineStatus: baselineStatusOk ?? null,
                standardOutputLength: stdOutput.length,
                synthesizedOutputLength: s.synthesizedOutput?.length ?? 0,
                severity: "warning",
              },
            });
          }
        }
      }

      // display_source_mismatch is flagged severity=error and rare → keep console.error per-session.
      if (displayMismatchSessions.length > 0) {
        console.error(`[STARTUP-INTEGRITY] display_source_mismatch in ${displayMismatchSessions.length} session(s): ${displayMismatchSessions.join(", ")} (standardOutput contains synthesis block markers — see audit_logs for details)`);
      }
      // progressive_state_phase gaps and raw_missing_formatted_present are warnings that
      // repeat every restart for the same backlog of completed sessions; fold into summary.
      if (progressiveGapSessions.length > 0) {
        console.warn(`[STARTUP-INTEGRITY] progressive_state_gap in ${progressiveGapSessions.length} active session(s): ${progressiveGapSessions.join(", ")} (see audit_logs for per-session details)`);
      }
      if (rawMissingSessions.length > 0) {
        console.warn(`[STARTUP-INTEGRITY] raw_missing_formatted_present in ${rawMissingSessions.length} recent session(s): ${rawMissingSessions.join(", ")} (see audit_logs for per-session details)`);
      }
    } catch (err) {
      console.warn("[STARTUP-INTEGRITY] Scan failed (non-critical):", err instanceof Error ? err.message : String(err));
    }
  };

  // Background-recurring (post-bind, [BOOT-BG]): rate-limit cleaner — tasks #762 + #758.
  // Managed via registerWorker for overlap protection and shutdown coordination,
  // started after bindGate so the HTTP listener is up first.
  const { registerWorker, stopAllWorkers } = await import("./lib/background");
  bindGate.then(() => {
    console.log("[BOOT-BG] starting: rate-limit cleaner (5min interval)");
    registerWorker({
      name: "rate-limit-cleanup",
      intervalMs: 5 * 60_000,
      task: async () => {
        try {
          const cleaned = await storage.cleanupExpiredRateLimits();
          if (cleaned > 0) {
            log(`Cleaned ${cleaned} expired rate limit entries`, "rate-limiter");
          }
        } catch (err) {
          console.error("[rate-limiter] Cleanup error:", err);
        }
      },
    });

    // Task #1052 step 5 (#778): boot-time integrity sweeps as scheduled
    // workers. Wait 30 s after bind so cold-start logs stay quiet, then
    // run the first sweep and repeat hourly via registerWorker (which
    // gives us overlap protection and shutdown coordination for free).
    // Task #1459 (#777) / Task #1554: finalization-stall watchdog — converted
    // from raw IIFE to registerWorker. Interval is now env-configurable via
    // WATCHDOG_INTERVAL_MS (default 60 s, down from 120 s). Stuck threshold
    // is env-configurable via WATCHDOG_STUCK_THRESHOLD_MS (default 240 s).
    console.log(
      `[watchdog] configured interval=${WATCHDOG_INTERVAL_MS}ms stuck_threshold=${WATCHDOG_STUCK_THRESHOLD_MS}ms`,
    );
    registerWorker({
      name: "finalization-stall-watchdog",
      intervalMs: WATCHDOG_INTERVAL_MS,
      runOnStart: true,
      timeoutMs: 60_000,
      task: finalizationStallSweep,
    });

    setTimeout(() => {
      registerWorker({
        name: "stuck-session-recovery",
        intervalMs: 60 * 60_000,
        runOnStart: true,
        timeoutMs: 120_000,
        task: stuckSessionRecoverySweep,
      });
      registerWorker({
        name: "startup-integrity-scan",
        intervalMs: 60 * 60_000,
        runOnStart: true,
        timeoutMs: 60_000,
        task: startupIntegrityScanSweep,
      });

      // Task #1610 / Task #1611 — Post-V2 null-publication-state scanner + repair.
      // Detects sessions with status=terminal but publication_state=null created
      // after the V2 cutover. Task #1611 adds a status-aware repair pass so these
      // rows are not permanently stuck in a null-publication state.
      //
      // Repair mapping (deterministic, reversible):
      //   completed             → certified
      //   completed_with_errors → advisory
      //   failed                → failed
      //   hardlocked            → withheld
      //   hardlocked_reviewable → withheld
      //   knowledge_gap         → withheld
      registerWorker({
        name: "post-v2-null-publication-scanner",
        intervalMs: 60 * 60_000,
        runOnStart: true,
        timeoutMs: 60_000,
        task: async () => {
          try {
            const { and: _and, inArray: _inArray, isNull: _isNull, gte: _gte } = await import("drizzle-orm");
            const { db: _db } = await import("./db");
            const { sessions: _sessions } = await import("@shared/schema");
            const cutoverIso =
              process.env.V2_PUBLICATION_CUTOVER_ISO ?? "2024-11-01T00:00:00.000Z";
            const cutoverDate = new Date(cutoverIso);
            if (isNaN(cutoverDate.getTime())) {
              console.warn("[POST-V2-SCANNER] Invalid V2_PUBLICATION_CUTOVER_ISO — skipping scan");
              return;
            }
            // Source of truth: server/lib/runtime/status-taxonomy.ts — Tasks #1639, #1645.
            const TERMINAL_STATUSES_FOR_SCAN = Array.from(REPAIR_TERMINAL_STATUS_SET);
            // Task #1611: deterministic status → publication_state repair mapping.
            const STATUS_TO_PUBLICATION_STATE: Record<string, string> = TAXONOMY_STATUS_TO_PUBLICATION_STATE;
            const rows = await _db
              .select({ id: _sessions.id, status: _sessions.status, createdAt: _sessions.createdAt })
              .from(_sessions)
              .where(
                _and(
                  _inArray(_sessions.status, TERMINAL_STATUSES_FOR_SCAN as unknown as string[]),
                  _isNull(_sessions.publicationState),
                  _gte(_sessions.createdAt, cutoverDate),
                ),
              )
              // Task #1630: raised from 50 to 200 so all null-zombie rows
              // (including the 24 post-fix watchdog-terminated sessions) are
              // repaired in a single scanner pass rather than requiring 3+
              // hourly runs.
              .limit(200);
            if (rows.length === 0) {
              console.log("[POST-V2-SCANNER] No post-V2 sessions with null publication_state detected.");
              return;
            }
            const sessionIds = rows.map(r => r.id);
            console.error(
              `[POST-V2-SCANNER][POST_V2_TERMINAL_NULL_PUBLICATION_STATE] ` +
                `count=${rows.length} sessionIds=${sessionIds.join(",")} ` +
                `cutover=${cutoverIso} — initiating status-aware repair`,
            );
            // Task #1611: repair each null-publication session via the storage
            // method (which lives inside ALLOWED_PREFIXES and guards with
            // publication_state IS NULL to prevent overwriting canonical writes).
            const repairPayload = rows.map(row => ({
              id: row.id,
              targetPublicationState: STATUS_TO_PUBLICATION_STATE[row.status ?? ""] ?? "failed",
            }));
            const repairedCount = await storage.repairNullPublicationStates(repairPayload);
            if (repairedCount > 0) {
              console.log(`[POST-V2-SCANNER] Repaired ${repairedCount}/${rows.length} null-publication sessions.`);
            }
            for (const row of rows.slice(0, 10)) {
              await storage.createAuditLog({
                sessionId: row.id,
                action: "TERMINAL_PUBLICATION_STATE_REPAIRED",
                details: {
                  sessionStatus: row.status,
                  repairedPublicationState: STATUS_TO_PUBLICATION_STATE[row.status ?? ""] ?? "failed",
                  repairedAt: new Date().toISOString(),
                  source: "post-v2-null-publication-scanner",
                },
              }).catch(() => {});
            }
          } catch (scanErr) {
            console.warn("[POST-V2-SCANNER] Scan failed (non-critical):", scanErr instanceof Error ? scanErr.message : String(scanErr));
          }
        },
      });
    }, 30_000).unref?.();

    // Task #1547 — Periodic provider health reprobe (every 10 minutes).
    // Runs after the startup probe has completed (60s delay) so the first
    // reprobe doesn't race with the startup probe. When a reprobe detects
    // that a previously-exhausted provider has been topped up (e.g. Anthropic
    // credits refilled), clearProviderCreditExhausted() removes it from the
    // runtime exclusion set so subsequent calls can reach it again.
    // Never throws — a failing reprobe must not crash the server.
    setTimeout(() => {
      registerWorker({
        name: "provider-health-reprobe",
        intervalMs: 10 * 60_000,
        runOnStart: false, // startup probe already ran
        task: async () => {
          try {
            const { runProviderHealthChecks, getProviderHealth } = await import("./lib/provider-health");
            const { clearProviderCreditExhausted, getExhaustedProviders } = await import("./lib/runtime/providers/index");
            const before = getProviderHealth();
            await runProviderHealthChecks();
            const after = getProviderHealth();
            // Clear runtime credit-exhaustion markers for providers that probed OK.
            const recovered: string[] = [];
            const exhaustedBefore = getExhaustedProviders();
            for (const provider of exhaustedBefore) {
              const afterStatus = (after as unknown as Record<string, { status: string }>)[provider]?.status;
              if (afterStatus === "ok") {
                clearProviderCreditExhausted(provider);
                recovered.push(provider);
              }
            }
            if (recovered.length > 0) {
              console.log(`[provider-reprobe] Recovered from credit_exhausted: ${recovered.join(", ")} — re-added to failover chain`);
            }
            // Log status changes for operator visibility.
            for (const provider of ["openai", "anthropic", "gemini"]) {
              const prev = (before as unknown as Record<string, { status: string }>)[provider]?.status;
              const curr = (after as unknown as Record<string, { status: string }>)[provider]?.status;
              if (prev !== curr) {
                console.log(`[provider-reprobe] ${provider}: ${prev} → ${curr}`);
              }
            }
          } catch (reprobeErr) {
            console.warn("[provider-reprobe] Periodic reprobe failed (non-critical):", reprobeErr instanceof Error ? reprobeErr.message : String(reprobeErr));
          }
        },
      });
    }, 60_000).unref?.();
  });

  // Background-recurring (post-bind, [BOOT-BG]): Gemini receipt-body archive — task #868.
  // Runs `archiveOldGeminiReceiptBodies` on a configurable interval (default 24h)
  // so the audit_logs table doesn't re-grow on its own. Disabled cleanly when
  // PROVIDER_RECEIPT_BODY_ARCHIVE_AGE_DAYS <= 0.
  bindGate.then(async () => {
    const { startReceiptArchiveScheduler } = await import("./lib/runtime/receipt-archive-scheduler");
    console.log("[BOOT-BG] starting: gemini receipt-body archive scheduler");
    startReceiptArchiveScheduler();
  });

  // Task #1519: Load persisted resolver counters from DB and start periodic flush.
  bindGate.then(async () => {
    const { loadResolverCounters, startResolverCounterFlusher } = await import("./lib/runtime/final-answer-resolver");
    await loadResolverCounters();
    startResolverCounterFlusher();
  });

  let isShuttingDown = false;
  const shutdown = async (signal: string) => {
    if (isShuttingDown) return;
    isShuttingDown = true;
    console.log(`[SHUTDOWN] Received ${signal} at ${new Date().toISOString()}`);

    // Hard-exit timer starts IMMEDIATELY on signal receipt.
    // Replit workflow manager sends SIGKILL after ~30s; we must exit before that
    // to allow clean port release. 22s gives us 8s of margin.
    const HARD_EXIT_MS = signal === "SIGINT" ? 5000 : 22000;
    const hardTimer = setTimeout(() => {
      console.log(`[SHUTDOWN] Hard exit after ${HARD_EXIT_MS / 1000}s — destroying connections and exiting.`);
      destroyActiveConnections();
      process.exit(0);
    }, HARD_EXIT_MS);
    hardTimer.unref();

    // Task #1519: Flush resolver counters to DB before draining sessions.
    try {
      const { flushResolverCounters, stopResolverCounterFlusher } = await import("./lib/runtime/final-answer-resolver");
      stopResolverCounterFlusher();
      await flushResolverCounters();
    } catch (flushErr) {
      console.error("[SHUTDOWN] Resolver counter flush failed (non-fatal):", flushErr);
    }

    // Task #758: stop background workers first so they don't queue work mid-drain.
    stopAllWorkers();

    // Stop db.ts pool intervals — they are not registered with the worker system.
    try {
      const { stopPoolHealthCheck, stopPoolMetricsLogging } = await import("./db");
      stopPoolHealthCheck();
      stopPoolMetricsLogging();
    } catch (dbStopErr) {
      console.error("[SHUTDOWN] Failed to stop DB pool intervals (non-fatal):", dbStopErr);
    }

    const { waitForActiveSessions, getActiveSessionCount, setDrainingMode } = await import("./lib/runtime/session-tracker");
    setDrainingMode();
    console.log(`[SHUTDOWN] Draining mode activated. No new sessions will be accepted.`);

    const activeCount = getActiveSessionCount();
    // Drain timeout is 15s so the remaining cleanup steps still fit inside HARD_EXIT_MS.
    const DRAIN_TIMEOUT_MS = 15000;
    if (activeCount > 0) {
      console.log(`[SHUTDOWN] ${activeCount} active session(s) detected. Waiting up to ${DRAIN_TIMEOUT_MS / 1000}s for completion...`);
      const drained = await waitForActiveSessions(DRAIN_TIMEOUT_MS);
      if (drained) {
        console.log(`[SHUTDOWN] All sessions completed gracefully.`);
      } else {
        console.log(`[SHUTDOWN] Drain timeout reached. ${getActiveSessionCount()} session(s) will be interrupted and recovered on next startup.`);
      }
    } else {
      console.log(`[SHUTDOWN] No active sessions. Clean shutdown.`);
    }

    // Destroy all active connections so httpServer.close() completes immediately.
    destroyActiveConnections();

    clearTimeout(hardTimer);
    httpServer.close(() => {
      console.log(`[SHUTDOWN] HTTP server closed. Exiting.`);
      process.exit(0);
    });
    // Secondary failsafe: if httpServer.close() callback never fires, exit after 3s.
    setTimeout(() => {
      console.log(`[SHUTDOWN] httpServer.close() timeout — forcing exit.`);
      process.exit(0);
    }, 3000).unref();
  };
  process.on("SIGTERM", () => shutdown("SIGTERM"));
  process.on("SIGINT", () => shutdown("SIGINT"));
})();

process.on("unhandledRejection", (reason, promise) => {
  console.error("[FATAL] Unhandled promise rejection at:", promise, "reason:", reason);
  // Do not re-throw — unhandled rejections are logged but do not crash the server.
});

process.on("uncaughtException", (err) => {
  console.error("[FATAL] Uncaught exception — server may be in an inconsistent state:", err);
  // Give the process a moment to flush logs, then exit.
  // Active sessions will be recovered on next startup via orphan sweep.
  setTimeout(() => process.exit(1), 500).unref();
});
