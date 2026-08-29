import { drizzle } from "drizzle-orm/node-postgres";
import pg from "pg";
import * as schema from "@shared/schema";
import { normalizeLoopBound } from "./lib/util/normalize-loop-bound";

const { Pool } = pg;

if (!process.env.DATABASE_URL) {
  throw new Error(
    "DATABASE_URL must be set. Did you forget to provision a database?",
  );
}

// Task #1554 — pool sizing and idle timeout are now runtime-configurable.
// Parsing, clamping, and fallback logic lives in server/lib/config/infra-timeouts.ts
// (exported for unit testing). Import the resolved values here.
import { POOL_CONFIG } from "./lib/config/infra-timeouts";
const PG_POOL_MAX = POOL_CONFIG.max;
const PG_POOL_IDLE_TIMEOUT_MS = POOL_CONFIG.idleTimeoutMs;

export const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  max: PG_POOL_MAX,
  min: 2,
  idleTimeoutMillis: PG_POOL_IDLE_TIMEOUT_MS,
  connectionTimeoutMillis: 15000,
  keepAlive: true,
  keepAliveInitialDelayMillis: 10000,
  statement_timeout: 30000,
});

console.log(
  `[db-pool] configured max=${PG_POOL_MAX} idleTimeoutMillis=${PG_POOL_IDLE_TIMEOUT_MS} (total=${pool.totalCount} idle=${pool.idleCount} waiting=${pool.waitingCount})`,
);

pool.on("error", (err: Error) => {
  console.error("[db-pool] Unexpected pool error (connection will be removed):", err.message);
  // Emit pool saturation warning when waiting clients spike.
  if (pool.waitingCount > 0) {
    console.warn(`[db-pool] Pool saturation warning: waiting=${pool.waitingCount} total=${pool.totalCount} idle=${pool.idleCount}`);
  }
});

export const db = drizzle(pool, { schema });

const TRANSIENT_ERROR_PATTERNS = [
  "ECONNRESET",
  "ECONNREFUSED",
  "ETIMEDOUT",
  "Connection terminated unexpectedly",
  "Connection terminated",
  "connection lost",
  "Authentication timed out",
  "connect ENOENT",
  "57P01",
  "57P03",
  "08006",
  "08001",
  "08003",
  "timeout exceeded when trying to connect",
  "TimeoutError",
];

const POOL_EXHAUSTION_PATTERNS = [
  "timeout exceeded when trying to connect",
  "TimeoutError",
];

function isTransientError(err: unknown): boolean {
  const message = err instanceof Error ? err.message : String(err);
  const code = typeof err === "object" && err !== null && "code" in err
    ? String((err as Record<string, unknown>).code)
    : undefined;
  return TRANSIENT_ERROR_PATTERNS.some(
    (pattern) => message.includes(pattern) || code === pattern
  );
}

function isPoolExhaustionError(err: unknown): boolean {
  const message = err instanceof Error ? err.message : String(err);
  return POOL_EXHAUSTION_PATTERNS.some((pattern) => message.includes(pattern));
}

export async function retryQuery<T>(
  fn: () => Promise<T>,
  maxRetries: number = 3,
  label: string = "query"
): Promise<T> {
  // Task #1073 — guard against undefined / NaN / negative bounds slipping
  // past the loop guard. Without this, `for (i=0; i < 0; i++)` exits before
  // the first attempt and the function throws "exhausted all 0 retries"
  // having never invoked `fn`. We require at least one attempt.
  const bound = normalizeLoopBound(maxRetries, { safeMin: 1 });
  if (bound.wasNormalized) {
    console.warn(
      `[DB-RETRY-NORMALIZED] ${label}: invalid maxRetries (type=${bound.originalType} value=${bound.originalSerialized}); using safe minimum ${bound.normalized}`,
    );
  }
  const effectiveMaxRetries = bound.normalized;
  for (let attempt = 0; attempt < effectiveMaxRetries; attempt++) {
    try {
      return await fn();
    } catch (err) {
      if (isTransientError(err) && attempt < effectiveMaxRetries - 1) {
        const isPoolError = isPoolExhaustionError(err);
        const delay = isPoolError
          ? Math.min(1000 * Math.pow(2, attempt), 10000)
          : Math.min(500 * Math.pow(2, attempt), 4000);
        const errType = isPoolError ? "pool exhaustion" : "transient error";
        console.warn(
          `[DB-RETRY] ${label} attempt ${attempt + 1}/${effectiveMaxRetries} failed with ${errType}, retrying in ${delay}ms:`,
          err instanceof Error ? err.message : String(err)
        );
        await new Promise((resolve) => setTimeout(resolve, delay));
      } else {
        throw err;
      }
    }
  }
  throw new Error(`[DB-RETRY] ${label} exhausted all ${effectiveMaxRetries} retries`);
}

let healthCheckInterval: ReturnType<typeof setInterval> | null = null;
let healthCheckInFlight = false;

export function startPoolHealthCheck(intervalMs: number = 60000): void {
  if (healthCheckInterval) return;
  healthCheckInterval = setInterval(async () => {
    if (healthCheckInFlight) return;
    healthCheckInFlight = true;
    try {
      const client = await pool.connect();
      try {
        await client.query("SELECT 1");
      } finally {
        client.release();
      }
    } catch (err) {
      console.error(
        "[DB-HEALTH] Connection check failed:",
        err instanceof Error ? err.message : String(err)
      );
    } finally {
      healthCheckInFlight = false;
    }
  }, intervalMs);
  if (healthCheckInterval.unref) {
    healthCheckInterval.unref();
  }
}

let metricsInterval: ReturnType<typeof setInterval> | null = null;

export function startPoolMetricsLogging(intervalMs: number = 5 * 60 * 1000): void {
  if (metricsInterval) return;
  metricsInterval = setInterval(() => {
    console.log(`[DB-POOL-METRICS] total=${pool.totalCount} idle=${pool.idleCount} waiting=${pool.waitingCount}`);
  }, intervalMs);
  if (metricsInterval.unref) {
    metricsInterval.unref();
  }
}

export function stopPoolHealthCheck(): void {
  if (healthCheckInterval) {
    clearInterval(healthCheckInterval);
    healthCheckInterval = null;
  }
}

export function stopPoolMetricsLogging(): void {
  if (metricsInterval) {
    clearInterval(metricsInterval);
    metricsInterval = null;
  }
}
