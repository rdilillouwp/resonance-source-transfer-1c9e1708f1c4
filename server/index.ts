import express, { type Request, Response, NextFunction } from "express";
import compression from "compression";
import { registerRoutes, seedDatabase, autoResumeInterruptedSessions } from "./routes";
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
import { featureFlags } from "./lib/runtime/feature-flags";
import { validateProductionReadiness } from "./lib/runtime/production-readiness";
import fs from "fs";
import { resolveDeployedCommit } from "./lib/build-identity";
import type { AdaptiveIntelligenceShape } from "@shared/adaptive-intelligence-shape";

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

app.get("/resonance-readiness-evidence.zip", (req, res) => {
  const filePath = process.cwd() + "/RESONANCE_READINESS_EVIDENCE_20260810T050838Z_full.zip";
  if (!fs.existsSync(filePath)) {
    res.status(404).send("Evidence package not found");
    return;
  }
  const stat = fs.statSync(filePath);
  const fileSize = stat.size;
  const range = req.headers.range;
  res.setHeader("Accept-Ranges", "bytes");
  res.setHeader("Content-Disposition", 'attachment; filename="RESONANCE_READINESS_EVIDENCE_20260810T050838Z_full.zip"');
  res.setHeader("Content-Type", "application/zip");
  if (range) {
    const [startStr, endStr] = range.replace(/bytes=/, "").split("-");
    const start = parseInt(startStr, 10);
    const end = endStr ? parseInt(endStr, 10) : fileSize - 1;
    res.setHeader("Content-Range", `bytes ${start}-${end}/${fileSize}`);
    res.setHeader("Content-Length", end - start + 1);
    res.status(206);
    fs.createReadStream(filePath, { start, end }).pipe(res);
  } else {
    res.setHeader("Content-Length", fileSize);
    res.status(200);
    fs.createReadStream(filePath).pipe(res);
  }
});

app.get("/resonance-export.zip", (req, res) => {
  const filePath = process.cwd() + "/export-package/resonance-complete.zip";
  const stat = fs.statSync(filePath);
  const fileSize = stat.size;
  const range = req.headers.range;
  res.setHeader("Accept-Ranges", "bytes");
  res.setHeader("Content-Disposition", 'attachment; filename="resonance-export.zip"');
  res.setHeader("Content-Type", "application/zip");
  if (range) {
    const [startStr, endStr] = range.replace(/bytes=/, "").split("-");
    const start = parseInt(startStr, 10);
    const end = endStr ? parseInt(endStr, 10) : fileSize - 1;
    res.setHeader("Content-Range", `bytes ${start}-${end}/${fileSize}`);
    res.setHeader("Content-Length", end - start + 1);
    res.status(206);
    fs.createReadStream(filePath, { start, end }).pipe(res);
  } else {
    res.setHeader("Content-Length", fileSize);
    res.status(200);
    fs.createReadStream(filePath).pipe(res);
  }
});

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
      : "script-src 'self'",
    // unsafe-inline required for Google Fonts inline style injection;
    // nonce-based alternative tracked as future work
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
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
  res.setHeader("Permissions-Policy", "camera=(), microphone=(), geolocation=(), payment=()");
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

// Resolve deployed commit SHA at startup — used by /api/health and /healthz.
// Uses the shared four-source ladder: build-info.json → COMMIT_SHA env → git → "unknown".
const DEPLOYED_COMMIT: string = resolveDeployedCommit();

// Live runtime flag snapshot — reported verbatim so benchmarks can verify
// what was actually active (not rely on source-code defaults).
// Derived from validateProductionReadiness() so this always reflects the full
// 38-flag manifest (required-on, required-off, optional) via the canonical
// featureFlags getters. No probe is initiated here — this is a live query path.
function _runtimeFlags(): Record<string, boolean> {
  const manifest = validateProductionReadiness({ initiateHealthProbe: false });
  const flags: Record<string, boolean> = {};
  for (const entry of manifest.entries) {
    flags[entry.flag] = entry.actualState;
  }
  return flags;
}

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
      deployedCommit: DEPLOYED_COMMIT,
      flags: _runtimeFlags(),
    });
  } catch (err) {
    return res.status(503).json({
      status: "not_ready",
      reason: "db_unreachable",
      error: err instanceof Error ? err.message : String(err),
    });
  }
}

// /api/health — JSON endpoint used by benchmark collectors for CSRF bootstrap
// and commit/flag verification. Returns the same readiness payload as /healthz.
app.get("/api/health", handleReadinessCheck);

app.get("/healthz/ready", handleReadinessCheck);

// Task #1459 (#778): `/healthz` returns the same readiness payload directly
// (not a redirect) so health probes that do not follow 3xx still receive a
// proper 503/200 based on boot + bind + DB state.
app.get("/healthz", handleReadinessCheck);

// Sensitive field names that must never appear in server logs.
// Matched case-insensitively against every key at every depth of a response body.
const SENSITIVE_FIELD_NAMES = new Set([
  // Auth / session bearer material
  "resonance_session", "sessiontoken", "session_token", "token", "accesstoken",
  "access_token", "refreshtoken", "refresh_token", "apikey", "api_key",
  "apisecret", "api_secret",
  // TOTP / MFA secrets
  "secret", "totpsecret", "totp_secret", "seed", "provisioninguri",
  "provisioning_uri", "provisioningurl", "provisioning_url",
  "uri", "otpauth", "otpauth_uri", "otpauthuri",
  "qrcode", "qr_code", "qrcodedataurl", "qr_code_data_url",
  // Recovery / backup codes
  "recoverycodes", "recovery_codes", "backupcodes", "backup_codes",
  // Password material
  "password", "passwordhash", "password_hash",
  // Private session / report content
  "output", "protocoloutput", "protocol_output", "synthesizedoutput",
  "synthesized_output", "rawoutput", "raw_output",
  "bundle", "outputbundle", "output_bundle",
  "proof", "proofobject", "proof_object", "proofchain", "proof_chain",
  "exportpayload", "export_payload",
  "userprompt", "user_prompt", "userinput", "user_input", "prompt",
  "phases", "phaseresults", "phase_results",
  "content",
]);

// Maximum serialized length of the response snippet appended to a log line.
const LOG_RESPONSE_MAX_BYTES = 512;

/**
 * Deep-walks `value` and returns a sanitized copy safe to emit in server logs.
 * Any key whose lowercased form appears in SENSITIVE_FIELD_NAMES has its value
 * replaced with the literal string "[REDACTED]". Arrays are walked element-wise.
 * Primitives are returned as-is.
 */
function redactResponseForLogging(value: unknown): unknown {
  if (value === null || typeof value !== "object") return value;
  if (Array.isArray(value)) return value.map(redactResponseForLogging);
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    out[k] = SENSITIVE_FIELD_NAMES.has(k.toLowerCase()) ? "[REDACTED]" : redactResponseForLogging(v);
  }
  return out;
}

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
        const redacted = redactResponseForLogging(capturedJsonResponse);
        const serialized = JSON.stringify(redacted);
        const snippet = serialized.length > LOG_RESPONSE_MAX_BYTES
          ? serialized.slice(0, LOG_RESPONSE_MAX_BYTES) + "…[truncated]"
          : serialized;
        logLine += ` :: ${snippet}`;
      }

      log(logLine);
    }
  });

  next();
});

(async () => {
  async function withStartupRetry<T>(
    label: string,
    fn: () => Promise<T>,
    maxAttempts = 3,
    delayMs = 2000,
  ): Promise<T> {
    let lastErr: unknown;
    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      try {
        return await fn();
      } catch (err) {
        lastErr = err;
        const msg = err instanceof Error ? err.message : String(err);
        if (attempt < maxAttempts) {
          console.warn(`[BOOT] ${label} failed (attempt ${attempt}/${maxAttempts}) — retrying in ${delayMs}ms: ${msg}`);
          await new Promise<void>(r => setTimeout(r, delayMs));
        } else {
          console.error(`[BOOT] ${label} failed after ${maxAttempts} attempts — refusing to start: ${msg}`);
        }
      }
    }
    throw lastErr;
  }

  // Task #1461: Run pending migrations before anything else so the DB schema
  // is up-to-date before schema-health checks, seeds, or route registration.
  // drizzle-orm's migrate() is idempotent — it reads drizzle.__drizzle_migrations
  // and only applies entries not yet recorded. Safe to run on every boot.
  const { runMigrations } = await import("./lib/boot/run-migrations");
  const migStart = Date.now();
  // runMigrations() catches its own errors and returns { applied: false, error } instead
  // of throwing. Wrap it so withStartupRetry can actually retry transient DB failures.
  await withStartupRetry("runMigrations", async () => {
    const result = await runMigrations();
    if (!result.applied) {
      throw new Error(result.error ?? "unknown migration failure");
    }
  }).catch((err) => {
    console.error(`[MIGRATIONS] Failed to apply migrations after retries: ${err instanceof Error ? err.message : String(err)}`);
    process.exit(1);
  });
  console.log(`[MIGRATIONS] Migration check completed in ${Date.now() - migStart}ms`);

  const { checkSchemaHealth } = await import("./lib/schema-health");
  const health = await withStartupRetry("checkSchemaHealth", checkSchemaHealth).catch((err) => {
    console.error(`[SCHEMA-HEALTH] Schema health check failed after retries — refusing to start: ${err instanceof Error ? err.message : String(err)}`);
    process.exit(1);
    return null as never;
  });
  if (!health.valid) {
    console.error("[SCHEMA-HEALTH] Schema validation FAILED — refusing to start.");
    if (health.missingTables.length > 0) {
      console.error(`[SCHEMA-HEALTH] Missing tables: ${health.missingTables.join(", ")}`);
    }
    if (health.missingColumns.length > 0) {
      console.error(`[SCHEMA-HEALTH] Missing columns: ${health.missingColumns.map((c: { table: string; column: string }) => `${c.table}.${c.column}`).join(", ")}`);
      const missingFinalizationCols = health.missingColumns.filter(
        (c: { table: string; column: string }) =>
          c.column === "finalization_claimed_at" || c.column === "finalization_claimed_by",
      );
      if (missingFinalizationCols.length > 0) {
        console.error(
          `[SCHEMA-HEALTH][CRITICAL] Missing finalization claim columns (migration 0076 not applied): ` +
          `${missingFinalizationCols.map((c: { table: string; column: string }) => `${c.table}.${c.column}`).join(", ")}. ` +
          `Cross-process finalization safety is NOT guaranteed — the DB-level duplicate-finalization guard is disabled. ` +
          `Run in single-process mode only until migration 0076 is applied.`,
        );
      }
    }
    process.exit(1);
  }
  console.log(`[SCHEMA-HEALTH] Schema validation passed at ${health.checkedAt}`);

  await withStartupRetry("[SECURITY] clear legacy admin sessions", async () => {
    const { db } = await import("./db");
    const { sql } = await import("drizzle-orm");
    await db.execute(sql`UPDATE user_sessions SET is_admin = false WHERE is_admin = true`);
  }, 3, 2000).catch((err) => {
    console.error("[SECURITY] FATAL: Could not clear legacy admin sessions after 3 attempts — refusing to start:", err);
    process.exit(1);
  });

  // TOTP encryption key — required in all environments, not just production.
  // If unset, the server cannot safely read or write 2FA secrets and must refuse to start.
  try {
    const { assertTotpEncryptionKeyConfigured } = await import("./lib/crypto/totp-encryption");
    assertTotpEncryptionKeyConfigured();
    console.log("[SECURITY] TOTP_ENCRYPTION_KEY is configured — TOTP secrets will be encrypted at rest.");
  } catch (err) {
    console.error(`[SECURITY] FATAL: ${err instanceof Error ? err.message : String(err)}`);
    process.exit(1);
  }

  if (isEmailConfigured()) {
    console.log("[EMAIL] SMTP is configured — completion emails will be sent.");
  } else {
    console.warn("[EMAIL] WARNING: SMTP is NOT configured (SMTP_HOST, SMTP_USER, or SMTP_PASS missing). Completion emails will not be sent.");
  }

  if (!process.env.PROOF_HMAC_SECRET) {
    console.error("[FATAL] PROOF_HMAC_SECRET environment variable is required but not set. Set this secret before starting the server.");
    process.exit(1);
  }
  if (process.env.PROOF_HMAC_SECRET === process.env.API_KEY_HMAC_SECRET) {
    console.error("[FATAL] PROOF_HMAC_SECRET must be distinct from API_KEY_HMAC_SECRET. Using the same key for both domains compromises both on any single key exposure.");
    process.exit(1);
  }

  if (process.env.NODE_ENV === "production") {
    const requiredProductionSecrets: { key: string; description: string }[] = [
      {
        key: "PAYPAL_WEBHOOK_ID",
        description: "Required for PayPal webhook signature verification. Without it, all incoming PayPal webhook events are rejected and billing lifecycle updates will not be processed.",
      },
      {
        key: "PROOF_HMAC_SECRET",
        description: "Required for HMAC signing of proof chain objects. Must be distinct from API_KEY_HMAC_SECRET. Compromise allows proof forgery.",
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
  // verifiable record of which output flags are active. Task #2235 flipped
  // these four flags to default ON, so "active" is decided by the canonical
  // featureFlags getters (env can still kill-switch with =0) rather than by
  // requiring the env var to be explicitly set. Raw env values are still
  // logged so operators can see whether a value was set or defaulted.
  {
    const { featureFlags: bootFlags } = await import("./lib/runtime/feature-flags");
    const FLAG_STATES: Array<[envName: string, active: boolean]> = [
      ["SYNTHESIS_NORMALIZATION_V1", bootFlags.synthesisNormalizationV1],
      ["DELIVERY_TIERS_V1", bootFlags.deliveryTiersV1],
      ["MASTER_COHERENCE_V1", bootFlags.masterCoherenceV1],
      ["RUNTIME_ATTRIBUTION_ENABLED", bootFlags.runtimeAttributionEnabled],
    ];
    const flagStates = Object.fromEntries(
      FLAG_STATES.map(([k, active]) => [
        k,
        `${process.env[k] ?? "(unset)"} → ${active ? "active" : "INACTIVE"}`,
      ]),
    );
    const allActive = FLAG_STATES.every(([, active]) => active);
    console.log(
      `[BOOT] Output flags (Task #1404): ${JSON.stringify(flagStates)} — all active: ${allActive}`,
    );
    // Task #2235 normalized its parser: it now accepts "1"/"true"/"on"/"yes"
    // like every other flag (the old strict === "true" comparison is gone).
    // Task #2266 — default flipped to ON (benchmark-validated); explicit
    // falsy value remains a kill switch back to the legacy synthesis path.
    console.log(
      `[BOOT] AUTHORITATIVE_SYNTHESIS_STATE_V1=${process.env.AUTHORITATIVE_SYNTHESIS_STATE_V1 ?? "(unset)"} — active: ${bootFlags.authoritativeSynthesisStateV1} (default ON; accepts 1/true/on/yes; explicit falsy = kill switch)`,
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

  // Task #2474 — Production feature-state validator.
  // Runs after all seeds + version hydration so the flag state is stable.
  // Passes { initiateHealthProbe: true } so a non-blocking lightweight
  // provider reachability probe is kicked off before the manifest is captured.
  // In production: exits with code 1 if any required flag is misconfigured.
  // In non-production: logs warnings without blocking startup.
  {
    const { validateProductionReadiness } = await import("./lib/runtime/production-readiness");
    const manifest = validateProductionReadiness({ initiateHealthProbe: true });
    if (manifest.pass) {
      console.log(
        `[PRODUCTION-READINESS] All ${manifest.entries.length} feature flags in correct state. ` +
        `manifest=${JSON.stringify(manifest.entries.map(e => ({ flag: e.flag, classification: e.classification })))} ` +
        `providerProbeInitiated=${manifest.providerHealth.probeInitiated}`,
      );
    } else {
      const failureSummary = manifest.failures.map(f => `${f.flag}(${f.category})`).join(", ");
      if (process.env.NODE_ENV === "production") {
        console.error(
          `[PRODUCTION-READINESS] FATAL: ${manifest.failureCount} feature flag(s) are misconfigured — refusing to start.`,
        );
        for (const failure of manifest.failures) {
          console.error(`[PRODUCTION-READINESS]   FAILURE: ${failure.reason}`);
        }
        console.error(`[PRODUCTION-READINESS] Full manifest: ${JSON.stringify(manifest)}`);
        process.exit(1);
      } else {
        console.warn(
          `[PRODUCTION-READINESS] WARNING: ${manifest.failureCount} feature flag(s) are misconfigured ` +
          `(non-production — not exiting): ${failureSummary}`,
        );
        for (const failure of manifest.failures) {
          console.warn(`[PRODUCTION-READINESS]   WARNING: ${failure.reason}`);
        }
      }
    }
  }

  app.use((err: any, _req: Request, res: Response, next: NextFunction) => {
    if (res.headersSent) {
      return next(err);
    }

    if (err && err.name === "InputTooLargeError") {
      return res.status(413).json({
        error: "input_too_large",
        message: `Your input is too large (${(err.byteLength / 1024).toFixed(1)} KB). The maximum allowed size is 64 KB. Please shorten your input and try again.`,
        channel: err.channel,
        byteLength: err.byteLength,
        limit: err.limit,
      });
    }

    const status = err.status || err.statusCode || 500;
    const message = err.message || "Internal Server Error";

    console.error("Internal Server Error:", err);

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

  // Preflight: kill any stale process holding the port.
  // Strategy: SIGTERM → active poll (up to 3s) → SIGKILL → active poll (up to 2s).
  // Two kill tools tried in order so this works regardless of container image.
  async function killPortHolder(p: number): Promise<void> {
    const { execSync } = await import("child_process");
    const net = await import("net");

    function isPortFree(): Promise<boolean> {
      return new Promise(resolve => {
        const tester = net.createConnection({ port: p, host: "127.0.0.1" });
        tester.once("connect", () => { tester.destroy(); resolve(false); });
        tester.once("error", () => resolve(true));
      });
    }

    async function pollUntilFree(maxMs: number): Promise<boolean> {
      const deadline = Date.now() + maxMs;
      while (Date.now() < deadline) {
        if (await isPortFree()) return true;
        await new Promise<void>(r => setTimeout(r, 200));
      }
      return false;
    }

    function findPidsHoldingPort(targetPort: number): number[] {
      // Pure /proc approach — works when fuser/lsof are absent (Replit containers).
      // 1. Read /proc/net/tcp (IPv4) and /proc/net/tcp6 (IPv6) to find the inode
      //    for the listening socket on targetPort.
      // 2. Walk /proc/<pid>/fd to find which process owns that inode.
      const hexPort = targetPort.toString(16).toUpperCase().padStart(4, "0");
      const inodes = new Set<string>();

      for (const netFile of ["/proc/net/tcp", "/proc/net/tcp6"]) {
        try {
          const lines = fs.readFileSync(netFile, "utf8").split("\n").slice(1);
          for (const line of lines) {
            const cols = line.trim().split(/\s+/);
            if (!cols[1] || !cols[9]) continue;
            const localPort = cols[1].split(":")[1]?.toUpperCase();
            const state = cols[3];
            // state 0A = TCP_LISTEN
            if (state === "0A" && localPort === hexPort) {
              inodes.add(cols[9]);
            }
          }
        } catch (err: unknown) { console.warn('[SERVER] file read failed (non-fatal):', err instanceof Error ? err.message : String(err)); }
      }

      if (inodes.size === 0) return [];

      const pids: number[] = [];
      try {
        for (const pidDir of fs.readdirSync("/proc")) {
          const pid = parseInt(pidDir, 10);
          if (isNaN(pid)) continue;
          try {
            const fdDir = `/proc/${pid}/fd`;
            for (const fd of fs.readdirSync(fdDir)) {
              try {
                const link = fs.readlinkSync(`${fdDir}/${fd}`);
                const m = link.match(/socket:\[(\d+)\]/);
                if (m && inodes.has(m[1])) { pids.push(pid); break; }
              } catch (err: unknown) { console.warn('[SERVER] fd read failed (non-fatal):', err instanceof Error ? err.message : String(err)); }
            }
          } catch (err: unknown) { console.warn('[SERVER] process kill failed (non-fatal):', err instanceof Error ? err.message : String(err)); }
        }
      } catch (err: unknown) { console.warn('[SERVER] /proc read failed (non-fatal):', err instanceof Error ? err.message : String(err)); }
      return pids;
    }

    function trySendSignal(sig: "TERM" | "KILL"): void {
      const pids = findPidsHoldingPort(p);
      if (pids.length === 0) return;
      const sigName = sig === "TERM" ? "SIGTERM" : "SIGKILL";
      for (const pid of pids) {
        try { process.kill(pid, sigName); } catch (err: unknown) { console.warn('[SERVER] process.kill failed (non-fatal):', err instanceof Error ? err.message : String(err)); }
      }
    }

    if (await isPortFree()) return;
    console.warn(`[STARTUP] Port ${p} occupied — sending SIGTERM`);
    trySendSignal("TERM");
    if (await pollUntilFree(3000)) {
      console.log(`[STARTUP] Port ${p} released after SIGTERM`);
      return;
    }
    console.warn(`[STARTUP] Port ${p} still occupied after SIGTERM — escalating to SIGKILL`);
    trySendSignal("KILL");
    if (await pollUntilFree(2000)) {
      console.log(`[STARTUP] Port ${p} released after SIGKILL`);
      return;
    }
    console.error(`[STARTUP] Port ${p} could not be cleared — binding anyway (reusePort)`);
  }

  await killPortHolder(port);

  const startServer = (retriesLeft: number) => {
    const onError = async (err: NodeJS.ErrnoException) => {
      if (err.code === "EADDRINUSE" && retriesLeft > 0) {
        console.warn(`[STARTUP] Port ${port} still in use after preflight — SIGKILL retry ${6 - retriesLeft}/5`);
        httpServer.close(async () => {
          await killPortHolder(port);
          setTimeout(() => startServer(retriesLeft - 1), 500);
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
      // Post-deploy benchmark: fire-and-forget, only runs when REPLIT_DEPLOYMENT is set.
      import("./lib/boot/post-deploy-trigger").then(({ triggerPostDeployBenchmark }) => {
        triggerPostDeployBenchmark(port).catch(() => {});
      }).catch(() => {});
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
  // Now scheduled as a recurring background worker: first run 5 s
  // after bind, then hourly. Behavior of each sweep is unchanged.
  const stuckSessionRecoverySweep = async (): Promise<number[]> => {
    console.log("[BOOT-BG] starting: stuck-session recovery sweep");
    const transitionedToInterruptedIds: number[] = [];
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
            if (featureFlags.canonicalPublicationAuthorityV1) {
              try {
                const { runCanonicalPublicationForSession } =
                  await import("./lib/runtime/terminal-outcome/canonical-publication-decision");
                const userInput =
                  ((s as Record<string, unknown>).userInput as string | undefined) ?? "";
                const { decision, persisted } = await runCanonicalPublicationForSession(storage, s.id, {
                  userInput,
                });
                console.log(`[RECOVERY] Session ${s.id}: CPA-V1 chokepoint persisted publicationState='${decision.publicationState}'`);
                await storage.createAuditLog({
                  sessionId: s.id,
                  action: "session_recovery_finalized",
                  details: {
                    previousStatus: "finalizing",
                    recoveredAt: new Date().toISOString(),
                    via: "canonical_publication_authority_v1",
                    publicationState: decision.publicationState,
                    publicationClass: decision.publicationClass,
                    canonicalPublicationDecisionId: persisted.canonicalPublicationDecisionId,
                  },
                });
              } catch (cpaErr) {
                console.error(`[RECOVERY] Session ${s.id}: CPA-V1 finalize failed:`, cpaErr instanceof Error ? cpaErr.message : String(cpaErr));
                await storage.createAuditLog({
                  sessionId: s.id,
                  action: "session_recovery_failed",
                  details: {
                    previousStatus: "finalizing",
                    reason: cpaErr instanceof Error ? cpaErr.message : String(cpaErr),
                    via: "canonical_publication_authority_v1",
                    recoveredAt: new Date().toISOString(),
                    severity: "critical",
                  },
                });
              }
              continue;
            }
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
            const passedCount = phaseExecs.filter(pe => pe.status === "passed" || pe.status === "degraded").length;
            if (passedCount > 0 || s.currentPhaseIndex > 0) {
              // Task #2257 — reviewed exception to the writeCanonicalTerminalStatus
              // chokepoint (server/lib/runtime/four-layer-contract.ts). "interrupted"
              // is NOT a terminal status (see status-taxonomy.ts TERMINAL_STATUSES) —
              // it is a recoverable boot-time state that can transition back to
              // in_progress on resume. Writing it directly via updateSessionStatus is
              // intentional and was never in the chokepoint's scope; do not route
              // non-terminal recovery bookkeeping through the terminal-outcome writer.
              await storage.updateSessionStatus(s.id, "interrupted", s.currentPhaseIndex);
              transitionedToInterruptedIds.push(s.id);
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
    return transitionedToInterruptedIds;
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
  // Tracks consecutive failed/skipped watchdog recovery attempts per session.
  // After WATCHDOG_MAX_RETRIES the session is force-terminated with a
  // failed/withheld outcome so it never stays stuck in `finalizing` indefinitely.
  const _watchdogRetryCount = new Map<number, number>();
  const WATCHDOG_MAX_RETRIES = 5;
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
        const { reclaimStaleSessionFinalization: _reclaimStale } =
          await import("./lib/runtime/terminal-outcome/finalization-watchdog");
        const _watchdogV2 = _v2On();
        if (decision.action === "atomic_finalize") {
          try {
            if (_watchdogV2) {
              // Clear any stale finalization claim (e.g. from a killed/crashed
              // process) before attempting to persist. reclaimStaleSessionFinalization
              // is a no-op when the claim is fresh (held by a live writer), so this
              // is safe to call unconditionally every tick.
              await _reclaimStale(s.id, storage);
              if (featureFlags.canonicalPublicationAuthorityV1) {
                const { runCanonicalPublicationForSession } =
                  await import("./lib/runtime/terminal-outcome/canonical-publication-decision");
                const userInput =
                  ((s as Record<string, unknown>).userInput as string | undefined) ?? "";
                const { decision, persisted } = await runCanonicalPublicationForSession(storage, s.id, {
                  userInput,
                });
                _watchdogRetryCount.delete(s.id);
                await storage.createAuditLog({
                  sessionId: s.id,
                  action: "session_recovery_finalized",
                  details: {
                    previousStatus: "finalizing",
                    trigger: "periodic_watchdog",
                    msSinceLastActivity: now - lastActivity,
                    recoveredAt: new Date().toISOString(),
                    via: "canonical_publication_authority_v1",
                    publicationState: decision.publicationState,
                    publicationClass: decision.publicationClass,
                    canonicalPublicationDecisionId: persisted.canonicalPublicationDecisionId,
                  },
                }).catch((err: unknown) => console.warn('[SERVER] audit log write failed (non-fatal):', err instanceof Error ? err.message : String(err)));
                continue;
              }
              const userInput =
                ((s as Record<string, unknown>).userInput as string | undefined) ?? "";
              const outcome = _v2Resolve({
                sessionId: s.id,
                userInput,
                standardOutput: s.standardOutput || null,
                synthesizedOutput: s.synthesizedOutput || null,
              });
              const _watchdogPersistResult = await _v2Persist(storage, outcome);
              if (_watchdogPersistResult.skipped === true) {
                // Claim denied: another writer holds the finalization claim or the
                // session is already terminal. Track this as a watchdog miss;
                // do NOT emit session_recovery_finalized — the session was not
                // actually recovered by this sweep tick.
                console.warn(
                  `[FINALIZATION-WATCHDOG] Session ${s.id}: persistTerminalOutcome skipped (claim denied) — ` +
                  `no session_recovery_finalized audit log written (watchdog retry ${(_watchdogRetryCount.get(s.id) ?? 0) + 1})`,
                );
                _watchdogRetryCount.set(s.id, (_watchdogRetryCount.get(s.id) ?? 0) + 1);
                if ((_watchdogRetryCount.get(s.id) ?? 0) >= WATCHDOG_MAX_RETRIES) {
                  console.error(
                    `[FINALIZATION-WATCHDOG] Session ${s.id}: reached max retries (${WATCHDOG_MAX_RETRIES}). ` +
                    `Forcing safe terminal state (failed/withheld) to prevent indefinite finalizing.`,
                  );
                  const _forcedOutcome = _v2Failure({
                    sessionId: s.id,
                    errorMessage: `watchdog_forced_terminalization: exceeded ${WATCHDOG_MAX_RETRIES} recovery attempts`,
                    errorClass: "watchdog_forced_terminalization",
                  });
                  await _v2Persist(storage, _forcedOutcome).catch((e: unknown) => console.error(
                    `[FINALIZATION-WATCHDOG] forced terminalization failed for session ${s.id}:`, e,
                  ));
                  await storage.createAuditLog({
                    sessionId: s.id,
                    action: "watchdog_forced_terminalization",
                    details: {
                      retries: _watchdogRetryCount.get(s.id) ?? 0,
                      reason: "exceeded_max_recovery_attempts",
                      recoveredAt: new Date().toISOString(),
                    },
                  }).catch((err: unknown) => console.warn('[SERVER] audit log write failed (non-fatal):', err instanceof Error ? err.message : String(err)));
                  _watchdogRetryCount.delete(s.id);
                }
                continue;
              }
              _watchdogRetryCount.delete(s.id);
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
              }).catch((err: unknown) => console.warn('[SERVER] audit log write failed (non-fatal):', err instanceof Error ? err.message : String(err)));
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
              }).catch((err: unknown) => console.warn('[SERVER] audit log write failed (non-fatal):', err instanceof Error ? err.message : String(err)));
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
              }).catch((err: unknown) => console.warn('[SERVER] audit log write failed (non-fatal):', err instanceof Error ? err.message : String(err)));
            }
          } catch (rescueErr) {
            console.error(`[FINALIZATION-WATCHDOG] Session ${s.id}: rescue threw:`, rescueErr);
          }
        } else if (decision.action === "force_failed") {
          try {
            if (_watchdogV2) {
              if (featureFlags.canonicalPublicationAuthorityV1) {
                // Task #2505 — clear any stale finalization claim before the canonical
                // publication path runs.  Without this, a stale persistTerminalOutcome
                // claim from a previous failed _v2Persist attempt blocks
                // persistTerminalTruthAtomic even when canonicalPublicationDecisionId is
                // supplied (because the claim system is separate from CPA authority).
                try {
                  await _reclaimStale(s.id, storage);
                } catch (reclaimErrFf) {
                  console.warn(
                    `[FINALIZATION-WATCHDOG][BUG-006] Stale-claim reclaim failed for session ${s.id} (force_failed branch):`,
                    reclaimErrFf instanceof Error ? reclaimErrFf.message : String(reclaimErrFf),
                  );
                }
                const { runCanonicalPublicationForSession } =
                  await import("./lib/runtime/terminal-outcome/canonical-publication-decision");
                const userInput =
                  ((s as Record<string, unknown>).userInput as string | undefined) ?? "";
                try {
                  const { decision, persisted } = await runCanonicalPublicationForSession(storage, s.id, {
                    userInput,
                  });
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
                      via: "canonical_publication_authority_v1",
                      publicationState: decision.publicationState,
                      publicationClass: decision.publicationClass,
                      canonicalPublicationDecisionId: persisted.canonicalPublicationDecisionId,
                    },
                  }).catch((err: unknown) => console.warn('[SERVER] audit log write failed (non-fatal):', err instanceof Error ? err.message : String(err)));
                  continue;
                } catch (rcpErr) {
                  // runCanonicalPublicationForSession threw — may be
                  // terminalization_evidence_incomplete (eligibility check failed) or any
                  // other unexpected error. Under CPA-V1 the _v2Persist fallback is
                  // permanently blocked (no canonicalPublicationDecisionId), so falling
                  // through to it would loop forever. Instead, attempt a direct emergency
                  // canonical write that bypasses the eligibility check and persists a
                  // runtime_failure decision.
                  const _rcpErrMsg = rcpErr instanceof Error ? rcpErr.message : String(rcpErr);
                  console.warn(
                    `[FINALIZATION-WATCHDOG] Session ${s.id}: runCanonicalPublicationForSession failed ` +
                    `(${_rcpErrMsg}) — attempting emergency canonical write`,
                  );
                  const { forceCanonicalRuntimeFailureForSession } =
                    await import("./lib/runtime/terminal-outcome/canonical-publication-decision");
                  const _emergencyResult = await forceCanonicalRuntimeFailureForSession(storage, s.id, {
                    userInput,
                    reasonCode: "EMERGENCY_CANONICAL_FAILURE_WATCHDOG_FORCE_FAILED",
                  });
                  await storage.createAuditLog({
                    sessionId: s.id,
                    action: "force_terminate_watchdog_fallback_blocked",
                    details: {
                      previousStatus: "finalizing",
                      trigger: "periodic_watchdog",
                      msSinceLastActivity: now - lastActivity,
                      errorMessage: _rcpErrMsg,
                      site: "finalizationStallSweep:force_failed:canonical_path_threw",
                      emergencyWritePersisted: _emergencyResult.persisted,
                      ...(_emergencyResult.persisted
                        ? { emergencyDecisionId: _emergencyResult.decisionId }
                        : { emergencyWriteError: _emergencyResult.error }),
                    },
                  }).catch(() => {});
                  if (_emergencyResult.persisted) {
                    continue;
                  }
                  // Emergency write also failed — fall through. Under CPA-V1 _v2Persist
                  // will be blocked; the session will be retried on the next watchdog tick.
                  console.error(
                    `[FINALIZATION-WATCHDOG][CRITICAL] Session ${s.id}: emergency canonical write ` +
                    `also failed (${_emergencyResult.error}); falling through to legacy path`,
                  );
                }
              }
              if (!featureFlags.canonicalPublicationAuthorityV1) {
                // CPA-V1 is OFF — legacy path is safe (no canonicalPublicationDecisionId
                // required by persistTerminalTruthAtomic in this mode).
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
                }).catch((err: unknown) => console.warn('[SERVER] audit log write failed (non-fatal):', err instanceof Error ? err.message : String(err)));
                continue;
              }
              // CPA-V1 is ON and both canonical paths failed — log and skip.
              // The session will be retried on the next watchdog tick once the
              // underlying issue resolves. Must `continue` here so execution does
              // NOT fall through to legacyWriteSessionStatusColumns below.
              console.error(
                `[FINALIZATION-WATCHDOG][CRITICAL] Session ${s.id}: all canonical close paths ` +
                `failed under CPA-V1; skipping this tick — will retry on next watchdog cycle`,
              );
              continue;
            }
            await legacyWriteSessionStatusColumns(s.id, "failed", s.currentPhaseIndex);
            await storage.updateSessionStandardError(
              s.id,
              `finalization_stall: stuck in finalizing for ${Math.round((now - lastActivity) / 1000)}s with no synthesized output`,
            ).catch((err: unknown) => console.warn('[SERVER] audit log write failed (non-fatal):', err instanceof Error ? err.message : String(err)));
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
            }).catch((err: unknown) => console.warn('[SERVER] audit log write failed (non-fatal):', err instanceof Error ? err.message : String(err)));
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
  // IIFE, now scheduled as a recurring background worker (first run 5 s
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
        const ai = (s.adaptiveIntelligence as AdaptiveIntelligenceShape) || {};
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
    // workers. Wait 5 s after bind, then run the first sweep and repeat
    // hourly via registerWorker (which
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

    setTimeout(async () => {
      // Task #1730 (NW-4): Run the stuck-session sweep manually first (awaited) so that
      // the exact set of IDs it transitions to `interrupted` can be passed to auto-resume.
      // This eliminates the race where auto-resume would run concurrently with the sweep.
      let _sweepTransitionedIds: number[] = [];
      try {
        _sweepTransitionedIds = await stuckSessionRecoverySweep();
      } catch (_sweepErr) {
        console.error("[BOOT-BG] stuckSessionRecoverySweep threw during startup run (non-fatal):", _sweepErr);
      }

      // Register for future hourly intervals — runOnStart: false because we just ran it.
      // Wrap to discard the number[] return value; task type requires () => void | Promise<void>.
      registerWorker({
        name: "stuck-session-recovery",
        intervalMs: 60 * 60_000,
        runOnStart: false,
        timeoutMs: 120_000,
        task: async () => { await stuckSessionRecoverySweep(); },
      });
      registerWorker({
        name: "startup-integrity-scan",
        intervalMs: 60 * 60_000,
        runOnStart: true,
        timeoutMs: 60_000,
        task: startupIntegrityScanSweep,
      });

      // Task #1730 (Item 4): One-shot startup auto-resume for interrupted sessions.
      // Runs after the sweep completes, consuming the exact IDs it just transitioned.
      // Gated by AUTO_RESUME_INTERRUPTED_SESSIONS_ON_STARTUP env var (default false).
      autoResumeInterruptedSessions(_sweepTransitionedIds).catch(err => {
        console.error("[AUTO-RESUME] Startup auto-resume failed (non-fatal):", err);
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
              }).catch((err: unknown) => console.warn('[SERVER] audit log write failed (non-fatal):', err instanceof Error ? err.message : String(err)));
            }
          } catch (scanErr) {
            console.warn("[POST-V2-SCANNER] Scan failed (non-critical):", scanErr instanceof Error ? scanErr.message : String(scanErr));
          }
        },
      });
    }, 5_000).unref?.();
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

  // Task #2468: Replay-safe PayPal capture — bounded retry worker.
  // Fires every 5 minutes (post-bind) to process failed_retryable rows whose
  // next_retry_at is in the past, with exponential backoff capped at 5 attempts.
  bindGate.then(async () => {
    const { processPaypalRetries } = await import("./lib/paypal-retry-worker");
    const PAYPAL_RETRY_INTERVAL_MS = 5 * 60_000;
    console.log("[BOOT-BG] starting: PayPal capture retry worker (interval=5min)");
    const timer = setInterval(async () => {
      try {
        await processPaypalRetries();
      } catch (err) {
        console.error("[PAYPAL-RETRY] Unhandled error in retry worker tick:", err);
      }
    }, PAYPAL_RETRY_INTERVAL_MS);
    timer.unref();
  });

  let isShuttingDown = false;
  const shutdown = async (signal: string) => {
    if (isShuttingDown) return;
    isShuttingDown = true;
    console.log(`[SHUTDOWN] Received ${signal} at ${new Date().toISOString()}`);

    // Destroy connections FIRST — releases the port immediately so the next
    // process can bind even if SIGKILL arrives during the rest of shutdown.
    destroyActiveConnections();

    // Hard-exit failsafe. 8s for SIGTERM (Replit's actual window is shorter
    // than the previously assumed 30s). 5s for SIGINT.
    const HARD_EXIT_MS = signal === "SIGINT" ? 5000 : 8000;
    const hardTimer = setTimeout(() => {
      console.log(`[SHUTDOWN] Hard exit after ${HARD_EXIT_MS / 1000}s`);
      process.exit(0);
    }, HARD_EXIT_MS);
    hardTimer.unref();

    try {
      const { flushResolverCounters, stopResolverCounterFlusher } = await import("./lib/runtime/final-answer-resolver");
      stopResolverCounterFlusher();
      await flushResolverCounters();
    } catch (flushErr) {
      console.error("[SHUTDOWN] Resolver counter flush failed (non-fatal):", flushErr);
    }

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
    const DRAIN_TIMEOUT_MS = 4000;
    if (activeCount > 0) {
      console.log(`[SHUTDOWN] ${activeCount} active session(s) — waiting up to ${DRAIN_TIMEOUT_MS / 1000}s`);
      const drained = await waitForActiveSessions(DRAIN_TIMEOUT_MS);
      if (!drained) {
        console.log(`[SHUTDOWN] Drain timeout. ${getActiveSessionCount()} session(s) interrupted — will recover on next start.`);
      }
    } else {
      console.log(`[SHUTDOWN] No active sessions. Clean shutdown.`);
    }

    clearTimeout(hardTimer);
    httpServer.close(() => {
      console.log(`[SHUTDOWN] HTTP server closed. Exiting.`);
      process.exit(0);
    });
    setTimeout(() => {
      console.log(`[SHUTDOWN] httpServer.close() timeout — forcing exit.`);
      process.exit(0);
    }, 2000).unref();
  };
  process.on("SIGTERM", () => shutdown("SIGTERM"));
  process.on("SIGINT", () => shutdown("SIGINT"));
})();

process.on("unhandledRejection", (reason, promise) => {
  const err = reason instanceof Error ? reason : new Error(String(reason));
  console.error("[FATAL] Unhandled promise rejection", {
    event: "unhandled_rejection",
    message: err.message,
    stack: err.stack,
    promise: String(promise),
  });
  // Do not crash the server on unhandled rejections — log for investigation.
  // Critical infrastructure failures (DB pool, retry manager) should surface
  // here and be visible in structured logs before operator intervention.
});

process.on("uncaughtException", (err) => {
  console.error("[FATAL] Uncaught exception — server may be in an inconsistent state:", err);
  // Give the process a moment to flush logs, then exit.
  // Active sessions will be recovered on next startup via orphan sweep.
  setTimeout(() => process.exit(1), 500).unref();
});
