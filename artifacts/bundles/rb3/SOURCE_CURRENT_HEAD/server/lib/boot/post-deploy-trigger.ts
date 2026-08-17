/**
 * Post-deploy benchmark trigger — called once at server boot when the process
 * is running in a Replit production deployment (REPLIT_DEPLOYMENT is set).
 *
 * Flow:
 *   1. Checks REPLIT_DEPLOYMENT env var — only runs in production.
 *   2. Reads the current commit SHA from versionInfo.
 *   3. POSTs to the local deploy-hook endpoint with DEPLOY_WEBHOOK_SECRET.
 *   4. The endpoint handles idempotency (same SHA + already passed = skip).
 *
 * Fire-and-forget: the calling site must NOT await this (the server should
 * start serving before the benchmark runs).
 */

import { getVersionInfo } from "./version-info";
import { logRoute } from "../logging/route-logger";

const BOOT_DELAY_MS = 15_000; // Wait 15s after bind before firing the hook

export async function triggerPostDeployBenchmark(port: number): Promise<void> {
  // Only run in Replit production deployments
  if (!process.env.REPLIT_DEPLOYMENT) {
    return;
  }

  const secret = process.env.DEPLOY_WEBHOOK_SECRET ?? "";
  if (!secret) {
    logRoute("warn", "[POST-DEPLOY] DEPLOY_WEBHOOK_SECRET not set — skipping automatic post-deploy benchmark");
    return;
  }

  // Short delay so the server is fully ready before we start firing sessions
  await new Promise(r => setTimeout(r, BOOT_DELAY_MS));

  const versionInfo = getVersionInfo();
  const commitSha = versionInfo.gitSha ?? "unknown";
  const targetUrl = `http://localhost:${port}`;

  logRoute("info", `[POST-DEPLOY] Triggering post-deploy benchmark — commitSha=${commitSha}`);

  try {
    const res = await fetch(`${targetUrl}/api/admin/deploy-hook`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Deploy-Secret": secret,
      },
      body: JSON.stringify({ commitSha, targetUrl }),
    });

    if (res.ok) {
      const body = await res.json() as Record<string, unknown>;
      if (body.skipped) {
        logRoute("info", `[POST-DEPLOY] Benchmark skipped — reason=${body.reason} existingRunId=${body.existingRunId}`);
      } else {
        logRoute("info", `[POST-DEPLOY] Benchmark queued — runId=${body.runId}`);
      }
    } else {
      logRoute("warn", `[POST-DEPLOY] Deploy hook returned HTTP ${res.status}`);
    }
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    logRoute("error", `[POST-DEPLOY] Failed to call deploy hook: ${msg}`);
  }
}
