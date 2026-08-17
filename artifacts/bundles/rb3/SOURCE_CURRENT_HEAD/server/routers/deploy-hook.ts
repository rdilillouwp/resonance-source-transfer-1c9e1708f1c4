/**
 * Deploy hook router — receives a POST from the production server on startup
 * when REPLIT_DEPLOYMENT is set, queues the 15-fixture post-deploy smoke test,
 * stores results tagged by commit SHA, and enforces idempotency so the same
 * commit is never benchmarked twice.
 *
 * Auth: static shared-secret in DEPLOY_WEBHOOK_SECRET env var.
 *       Checked via `X-Deploy-Secret` request header.
 *       Returns 404 (intentionally opaque) when the secret is wrong or missing.
 *
 * POST /api/admin/deploy-hook
 *   body: { commitSha: string, targetUrl?: string }
 *
 * GET  /api/admin/deploy-hook/latest
 *   returns the most recent post-deploy benchmark run (admin auth).
 *
 * GET  /api/admin/deploy-hook/runs
 *   returns the last 20 post-deploy benchmark runs (admin auth).
 */

import { Router } from "express";
import type { Request, Response } from "express";
import { logRoute } from "../lib/logging/route-logger";
import { requireAdminToken } from "../lib/http/helpers";
import { storage } from "../storage";
import type { PostDeployFixtureResult } from "@shared/schema";

const router = Router();

// ── Shared-secret auth guard ─────────────────────────────────────────────────

function checkDeploySecret(req: Request): boolean {
  const expected = process.env.DEPLOY_WEBHOOK_SECRET;
  if (!expected || expected.trim() === "") return false;
  const provided = req.headers["x-deploy-secret"];
  if (typeof provided !== "string") return false;
  return provided === expected;
}

// ── 15 smoke-test fixtures ───────────────────────────────────────────────────
// Simple, factual prompts designed to complete quickly and reliably yield a
// certified or advisory publication state. Kept deliberately short so the
// protocol can work efficiently.

const SMOKE_FIXTURES: string[] = [
  "What is the capital city of France?",
  "What is 2 plus 2?",
  "In what year did World War II end?",
  "What is the boiling point of water at sea level in Celsius?",
  "Who wrote the play Hamlet?",
  "What is the chemical symbol for gold?",
  "What is the largest planet in our solar system?",
  "What continent is Brazil located on?",
  "What is the square root of 144?",
  "What language is primarily spoken in Brazil?",
  "Who painted the Mona Lisa?",
  "What is photosynthesis?",
  "What is the speed of light approximately equal to?",
  "How many continents are there on Earth?",
  "What is the primary function of red blood cells?",
];

const TERMINAL_STATUSES = new Set([
  "completed",
  "completed_with_errors",
  "failed",
  "hardlocked",
  "hardlocked_reviewable",
  "knowledge_gap",
]);

const CANNED_LEAD_PHRASES = [
  "the system encountered an initialization issue",
  "i can't release a reliable answer",
  "i cannot release a reliable answer",
];

function isCannedEnvelope(text: string): boolean {
  const t = text.trim().toLowerCase();
  return CANNED_LEAD_PHRASES.some((lead) => t.startsWith(lead));
}

// ── Single-fixture runner ────────────────────────────────────────────────────

async function runSingleFixture(
  fixtureId: number,
  prompt: string,
  targetUrl: string,
  cookies: string,
  timeoutMs: number,
): Promise<PostDeployFixtureResult> {
  const start = Date.now();

  let sessionId: number | null = null;
  try {
    // Create session
    const createRes = await fetch(`${targetUrl}/api/public/run`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: cookies },
      body: JSON.stringify({ userInput: prompt }),
    });

    if (!createRes.ok) {
      const errText = await createRes.text().catch(() => "");
      return {
        fixtureId, prompt, sessionId: null, status: "error",
        publicationState: null, releaseStatus: null,
        durationMs: Date.now() - start,
        errorMessage: `Session create failed: HTTP ${createRes.status} — ${errText.slice(0, 200)}`,
      };
    }

    const createBody = await createRes.json() as Record<string, unknown>;
    sessionId = (typeof createBody.sessionId === "number" ? createBody.sessionId : null);
    if (!sessionId) {
      return {
        fixtureId, prompt, sessionId: null, status: "error",
        publicationState: null, releaseStatus: null,
        durationMs: Date.now() - start,
        errorMessage: "Session create returned no sessionId",
      };
    }

    // Poll for terminal state
    const deadline = Date.now() + timeoutMs;
    let lastStatus: string | null = null;
    let publicationState: string | null = null;
    let releaseStatus: string | null = null;
    let protocolOutput: string | null = null;

    while (Date.now() < deadline) {
      await new Promise(r => setTimeout(r, 12_000));

      const viewRes = await fetch(`${targetUrl}/api/public/session/${sessionId}/view`, {
        headers: { Cookie: cookies },
      });

      if (viewRes.status === 403) {
        const b = await viewRes.json().catch(() => ({})) as Record<string, unknown>;
        if (b?.publicationState === "withheld") {
          publicationState = "withheld";
          releaseStatus = "withheld";
          break;
        }
        continue;
      }

      if (!viewRes.ok) continue;

      const b = await viewRes.json() as Record<string, unknown>;
      lastStatus = b.status as string | null ?? null;
      const rs = (b.reportState as Record<string, unknown> | undefined);
      releaseStatus = (rs?.releaseStatus as string | null) ?? null;
      publicationState = (b.publicationState as string | null) ?? null;
      protocolOutput = (b.protocolOutput as string | null) ?? null;

      if (lastStatus && TERMINAL_STATUSES.has(lastStatus)) break;
    }

    if (!lastStatus || !TERMINAL_STATUSES.has(lastStatus)) {
      return {
        fixtureId, prompt, sessionId, status: "fail",
        publicationState, releaseStatus,
        durationMs: Date.now() - start,
        errorMessage: `Timed out — last status=${lastStatus}`,
      };
    }

    const isPublished = releaseStatus === "released" || releaseStatus === "advisory_only";
    const answerText = (protocolOutput ?? "").trim();
    const isShort = answerText.length < 50;
    const isCanned = isCannedEnvelope(answerText);

    if (!isPublished || isShort || isCanned) {
      const reason = !isPublished ? `releaseStatus=${releaseStatus}` : isShort ? "output too short" : "canned envelope";
      return {
        fixtureId, prompt, sessionId, status: "fail",
        publicationState, releaseStatus,
        durationMs: Date.now() - start,
        errorMessage: reason,
      };
    }

    return {
      fixtureId, prompt, sessionId, status: "pass",
      publicationState, releaseStatus,
      durationMs: Date.now() - start,
    };
  } catch (err: unknown) {
    return {
      fixtureId, prompt, sessionId, status: "error",
      publicationState: null, releaseStatus: null,
      durationMs: Date.now() - start,
      errorMessage: err instanceof Error ? err.message : String(err),
    };
  }
}

// ── Post-deploy benchmark runner (background) ────────────────────────────────

async function runPostDeployBenchmark(runId: number, targetUrl: string): Promise<void> {
  // Authenticate as admin against the target URL using env-configured credentials.
  const email    = process.env.SMOKE_ADMIN_EMAIL ?? "";
  const password = process.env.SMOKE_ADMIN_PASSWORD ?? "";

  if (!email || !password) {
    await storage.updatePostDeployBenchmarkRun(runId, {
      status: "errored",
      completedAt: new Date(),
      errorMessage: "SMOKE_ADMIN_EMAIL / SMOKE_ADMIN_PASSWORD not configured — cannot authenticate",
    });
    logRoute("warn", "[DEPLOY-HOOK] Post-deploy benchmark skipped — SMOKE_ADMIN_EMAIL or SMOKE_ADMIN_PASSWORD not set");
    return;
  }

  let cookies = "";
  try {
    const loginRes = await fetch(`${targetUrl}/api/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email, password }),
    });
    if (!loginRes.ok) {
      throw new Error(`Login failed: HTTP ${loginRes.status}`);
    }
    const loginBody = await loginRes.json() as Record<string, unknown>;
    if (loginBody?.requires2FA) {
      throw new Error("Admin account has 2FA enabled — smoke benchmark requires a non-2FA admin");
    }
    const setCookie = loginRes.headers.get("set-cookie") ?? "";
    cookies = setCookie.split(",").map(c => c.split(";")[0]).join("; ");
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    await storage.updatePostDeployBenchmarkRun(runId, {
      status: "errored",
      completedAt: new Date(),
      errorMessage: `Auth failed: ${msg}`,
    });
    logRoute("error", `[DEPLOY-HOOK] Post-deploy benchmark auth error: ${msg}`);
    return;
  }

  const FIXTURE_TIMEOUT_MS = 8 * 60 * 1000; // 8 min per fixture
  const fixtureResults: PostDeployFixtureResult[] = [];
  let passed = 0;
  let failed = 0;

  logRoute("info", `[DEPLOY-HOOK] Running ${SMOKE_FIXTURES.length} smoke fixtures against ${targetUrl}`);

  for (let i = 0; i < SMOKE_FIXTURES.length; i++) {
    const result = await runSingleFixture(i + 1, SMOKE_FIXTURES[i], targetUrl, cookies, FIXTURE_TIMEOUT_MS);
    fixtureResults.push(result);
    if (result.status === "pass") passed++;
    else failed++;
    logRoute("info", `[DEPLOY-HOOK] Fixture ${i + 1}/${SMOKE_FIXTURES.length}: ${result.status} (${result.durationMs}ms)`);
  }

  const certRate = SMOKE_FIXTURES.length > 0
    ? String(((passed / SMOKE_FIXTURES.length) * 100).toFixed(2))
    : "0.00";

  await storage.updatePostDeployBenchmarkRun(runId, {
    status: failed === 0 ? "passed" : "failed",
    completedAt: new Date(),
    totalFixtures: SMOKE_FIXTURES.length,
    passedFixtures: passed,
    failedFixtures: failed,
    certificationRate: certRate as unknown as import("@shared/schema").PostDeployBenchmarkRun["certificationRate"],
    fixtureResults,
  });

  logRoute("info", `[DEPLOY-HOOK] Post-deploy benchmark complete: ${passed}/${SMOKE_FIXTURES.length} passed (${certRate}%)`);
}

// ── POST /api/admin/deploy-hook ──────────────────────────────────────────────

router.post("/api/admin/deploy-hook", async (req: Request, res: Response) => {
  if (!checkDeploySecret(req)) {
    return res.status(404).end();
  }

  const body = req.body as Record<string, unknown> | null ?? {};
  const commitSha = typeof body.commitSha === "string" && body.commitSha.trim()
    ? body.commitSha.trim()
    : "unknown";

  const port = process.env.PORT ?? "5000";
  const targetUrl = typeof body.targetUrl === "string" && body.targetUrl.trim()
    ? body.targetUrl.trim()
    : `http://localhost:${port}`;

  logRoute("info", `[DEPLOY-HOOK] Received deploy hook — commitSha=${commitSha} targetUrl=${targetUrl}`);

  // ── Idempotency guard ──────────────────────────────────────────────────────
  // If this exact commit already has a passing run, skip.
  if (commitSha !== "unknown") {
    const existing = await storage.getPostDeployBenchmarkRunByCommitSha(commitSha);
    if (existing && existing.status === "passed") {
      logRoute("info", `[DEPLOY-HOOK] Skipping — commit ${commitSha} already has a passing run (id=${existing.id})`);
      return res.status(200).json({ skipped: true, reason: "already_passed", existingRunId: existing.id });
    }
    // Also skip if there's already a running benchmark for this SHA
    if (existing && existing.status === "running") {
      logRoute("info", `[DEPLOY-HOOK] Skipping — commit ${commitSha} benchmark already in progress (id=${existing.id})`);
      return res.status(200).json({ skipped: true, reason: "already_running", existingRunId: existing.id });
    }
  }

  // ── Create run record ──────────────────────────────────────────────────────
  let run: import("@shared/schema").PostDeployBenchmarkRun;
  try {
    run = await storage.createPostDeployBenchmarkRun({
      commitSha,
      targetUrl,
      status: "running",
      totalFixtures: SMOKE_FIXTURES.length,
      passedFixtures: 0,
      failedFixtures: 0,
    });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    logRoute("error", `[DEPLOY-HOOK] Failed to create run record: ${msg}`);
    return res.status(500).json({ error: "Failed to create benchmark run record" });
  }

  // ── Respond immediately, run in background ─────────────────────────────────
  res.status(202).json({ accepted: true, runId: run.id, commitSha, targetUrl });

  // Fire-and-forget — errors are caught inside runPostDeployBenchmark
  runPostDeployBenchmark(run.id, targetUrl).catch((err: unknown) => {
    const msg = err instanceof Error ? err.message : String(err);
    logRoute("error", `[DEPLOY-HOOK] Unhandled error in benchmark runner: ${msg}`);
    storage.updatePostDeployBenchmarkRun(run.id, {
      status: "errored",
      completedAt: new Date(),
      errorMessage: `Unhandled: ${msg}`,
    }).catch(() => {});
  });
});

// ── GET /api/admin/deploy-hook/latest ────────────────────────────────────────

router.get("/api/admin/deploy-hook/latest", async (req: Request, res: Response) => {
  try {
    if (!(await requireAdminToken(req, res))) return;
    const run = await storage.getLatestPostDeployBenchmarkRun();
    return res.json(run ?? null);
  } catch (err: unknown) {
    logRoute("error", "[DEPLOY-HOOK] GET /latest error: " + (err instanceof Error ? err.message : String(err)));
    return res.status(500).json({ message: "Internal server error." });
  }
});

// ── GET /api/admin/deploy-hook/runs ──────────────────────────────────────────

router.get("/api/admin/deploy-hook/runs", async (req: Request, res: Response) => {
  try {
    if (!(await requireAdminToken(req, res))) return;
    const limit = Math.min(Number(req.query.limit ?? 20), 100);
    const runs = await storage.listPostDeployBenchmarkRuns(limit);
    return res.json(runs);
  } catch (err: unknown) {
    logRoute("error", "[DEPLOY-HOOK] GET /runs error: " + (err instanceof Error ? err.message : String(err)));
    return res.status(500).json({ message: "Internal server error." });
  }
});

export default router;
export { SMOKE_FIXTURES };
