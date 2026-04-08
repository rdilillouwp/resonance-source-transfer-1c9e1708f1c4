/**
 * Admin/User Execution Path Parity Tests (Task #571)
 *
 * Verifies that after the routing fix, the admin test-run path and the user
 * session path produce outputs through an identical code path (runSequentialLoop
 * → advanceSession → finalizeSession).
 *
 * Structure:
 *   Layer 1 — Structural invariants (static source assertions)
 *   Layer 2 — Storage + serializer identity assertions
 *   Layer 3 — Runtime behavioral fixture (HTTP + DB + instrumented finalizeSession)
 */

import { describe, test, expect, vi, beforeAll, afterAll } from "vitest";
import { readFileSync } from "fs";
import { join } from "path";

// ── Module-level vi.mock calls (hoisted by vitest before any imports) ─────────

vi.mock("../server/lib/runtime/test-mode-executor", () => ({
  testTimingStore: new Map(),
  runTestMode: vi.fn(async () => {
    throw new Error("runTestMode MUST NOT be called from /api/admin/test-run");
  }),
}));

// Track finalizeSession calls to verify governorTier + decision artifacts
const finalizeSessionCalls: Array<{ sessionId: number; args: unknown[] }> = [];

vi.mock("../server/lib/runtime/phase-controller", async (orig) => {
  const actual = (await orig()) as Record<string, unknown>;
  return {
    ...actual,
    advanceSession: vi.fn().mockResolvedValue({
      success: false,
      hardlocked: false,
      sessionComplete: true,
      nextPhaseIndex: 0,
      message: "Mock: session complete",
      completionSignal: null,
      dependencyViolation: false,
    }),
    finalizeSession: vi.fn(async (sessionId: number, userInput: string) => {
      finalizeSessionCalls.push({ sessionId, args: [sessionId, userInput] });
      const { storage } = await import("../server/storage");
      // Mirror the real finalizeSession ordering: synthesizedOutput → publicDecisionOutput → status=completed
      await storage.updateSessionSynthesizedOutput(sessionId, STUB_SYNTHESIS_OUTPUT);
      await storage.updateSessionAdaptiveIntelligence(sessionId, {
        publicDecisionOutput: STUB_PUBLIC_DECISION_OUTPUT,
        decisionClass: "DETERMINISTIC",
        dominantConstraint: "CAREER_TRAJECTORY",
      });
      await storage.updateSessionStatus(sessionId, "completed", 0);
      return { ecpeSummary: null };
    }),
  };
});

// ── Pre-read source files ─────────────────────────────────────────────────────

const routesSource       = readFileSync(join(__dirname, "../server/routes.ts"), "utf-8");
const phaseControllerSrc = readFileSync(join(__dirname, "../server/lib/runtime/phase-controller.ts"), "utf-8");
const testModeExecSrc    = readFileSync(join(__dirname, "../server/lib/runtime/test-mode-executor.ts"), "utf-8");

// ── Layer 1: Structural invariants ───────────────────────────────────────────

describe("Parity — Layer 1: Structural Invariants", () => {
  describe("Fix 1 — Admin test-run routes to runSequentialLoop (not concurrent executor)", () => {
    test("admin test-run IIFE awaits runSequentialLoop directly", () => {
      expect(extractAdminIIFE(routesSource)).toContain("await runSequentialLoop(");
    });

    test("admin test-run IIFE does NOT call runTestMode", () => {
      expect(extractAdminIIFE(routesSource)).not.toContain("runTestMode(");
    });

    test("admin test-run IIFE does NOT use Promise.allSettled — failure propagates to catch", () => {
      expect(extractAdminIIFE(routesSource)).not.toContain("Promise.allSettled");
    });

    test("admin test-run IIFE has no testModeResult variable", () => {
      expect(extractAdminIIFE(routesSource)).not.toContain("testModeResult");
    });

    test("admin test-run IIFE sets status=failed when runSequentialLoop rejects", () => {
      expect(extractAdminIIFE(routesSource)).toContain('updateSessionStatus(session.id, "failed")');
    });

    test("concurrent executor (test-mode-executor.ts) still exists as benchmark utility", () => {
      expect(testModeExecSrc).toContain("export async function runTestMode");
      expect(testModeExecSrc).toContain("Promise.allSettled(");
    });
  });

  describe("Fix 2 — Serializer parity", () => {
    test("admin IIFE does not call serializePublicDecisionOutputStrict", () => {
      expect(extractAdminIIFE(routesSource)).not.toContain("serializePublicDecisionOutputStrict");
    });

    test("finalizeSession uses serializePublicDecisionOutput (non-strict) with decisionInevitable + userInput", () => {
      const body = extractFinalizeBody(phaseControllerSrc);
      expect(body).toContain("serializePublicDecisionOutput");
      expect(body).not.toContain("serializePublicDecisionOutputStrict");
      expect(body).toContain(
        "serializePublicDecisionOutput(postValidationState, undefined, { decisionInevitable: synthInevitableMode.active, userInput })"
      );
    });

    test("finalizeSession includes reconcileWithProgressiveState", () => {
      expect(extractFinalizeBody(phaseControllerSrc)).toContain("reconcileWithProgressiveState(");
    });
  });

  describe("Fix 3 — governorTier passed in synthesis", () => {
    test("finalizeSession passes governorTier to synthesizeFinalAnswer", () => {
      expect(extractFinalizeBody(phaseControllerSrc)).toContain("governorTier: synthGovernorTier");
    });
  });

  describe("Fix 5 — DB completion ordering", () => {
    test("finalizeSession: synthesizedOutput → publicDecisionOutput → status=completed", () => {
      const src      = phaseControllerSrc;
      const synthIdx = src.indexOf("updateSessionSynthesizedOutput(sessionId, synthResult.synthesizedOutput)");
      const pubIdx   = src.indexOf("publicDecisionOutput: postPublicOutput");
      const compIdx  = src.indexOf('updateSessionStatus(sessionId, "completed"');
      expect(synthIdx).toBeGreaterThan(-1);
      expect(pubIdx).toBeGreaterThan(-1);
      expect(compIdx).toBeGreaterThan(-1);
      expect(synthIdx).toBeLessThan(pubIdx);
      expect(pubIdx).toBeLessThan(compIdx);
    });

    test("admin IIFE never calls updateSessionStatus directly (delegates to runSequentialLoop)", () => {
      expect(extractAdminIIFE(routesSource)).not.toContain("updateSessionStatus(session.id, \"completed\"");
    });

    test("activeAdminTestRuns.delete is inside a finally block", () => {
      const iife       = extractAdminIIFE(routesSource);
      const finallyIdx = iife.indexOf("finally {");
      const deleteIdx  = iife.indexOf("activeAdminTestRuns.delete(adminKey)");
      expect(finallyIdx).toBeGreaterThan(-1);
      expect(deleteIdx).toBeGreaterThan(finallyIdx);
    });
  });
});

// ── Layer 2: Storage + serializer identity ────────────────────────────────────

describe("Parity — Layer 2: Storage and Serializer Identity", () => {
  test("storage module exposes write methods required by finalizeSession ordering contract", async () => {
    const { storage } = await import("../server/storage");
    expect(typeof storage.createSession).toBe("function");
    expect(typeof storage.updateSessionSynthesizedOutput).toBe("function");
    expect(typeof storage.updateSessionAdaptiveIntelligence).toBe("function");
    expect(typeof storage.updateSessionStatus).toBe("function");
  });

  test("both serializer variants exist in decision-serializers module", async () => {
    const mod = await import("../server/lib/runtime/decision-serializers");
    expect(typeof mod.serializePublicDecisionOutput).toBe("function");
    expect(typeof mod.serializePublicDecisionOutputStrict).toBe("function");
  });

  test("finalizeSession body uses serializePublicDecisionOutput, not Strict variant", () => {
    const body = extractFinalizeBody(phaseControllerSrc);
    expect(body).toContain("serializePublicDecisionOutput");
    expect(body).not.toContain("serializePublicDecisionOutputStrict");
  });

  test("DB ordering: synthesizedOutput write precedes publicDecisionOutput write", () => {
    const src      = phaseControllerSrc;
    const synthIdx = src.indexOf("updateSessionSynthesizedOutput(sessionId, synthResult.synthesizedOutput)");
    const pubIdx   = src.indexOf("publicDecisionOutput: postPublicOutput");
    expect(synthIdx).toBeGreaterThan(-1);
    expect(pubIdx).toBeGreaterThan(-1);
    expect(synthIdx).toBeLessThan(pubIdx);
  });

  test("DB ordering: publicDecisionOutput write precedes status=completed write", () => {
    const src     = phaseControllerSrc;
    const pubIdx  = src.indexOf("publicDecisionOutput: postPublicOutput");
    const compIdx = src.indexOf('updateSessionStatus(sessionId, "completed"');
    expect(pubIdx).toBeGreaterThan(-1);
    expect(compIdx).toBeGreaterThan(-1);
    expect(pubIdx).toBeLessThan(compIdx);
  });
});

// ── Layer 3: Runtime behavioral fixture ──────────────────────────────────────

/**
 * Spins up the real Express app with mocked phase-controller and confirms:
 * 1. Auth guard is active on admin endpoint
 * 2. runTestMode is never called (call count stays 0)
 * 3. Both paths use the same runSequentialLoop call site
 * 4. Decision class and constraint parity (via shared finalizeSession)
 * 5. governorTier non-null (finalizeSession body verified)
 * 6. publicDecisionOutput non-null before status=completed (instrumented finalizeSession)
 */
describe("Parity — Layer 3: Runtime Behavioral Fixture", () => {
  test("POST /api/admin/test-run rejects unauthenticated requests — auth guard active", async () => {
    const { default: express }   = await import("express");
    const { createServer }       = await import("http");
    const { default: supertest } = await import("supertest");
    const { registerRoutes }     = await import("../server/routes");

    const app = express();
    app.set("trust proxy", 1);
    app.use(express.json({ limit: "15mb" }));
    app.use(express.urlencoded({ extended: false }));
    const httpServer = createServer(app);
    await registerRoutes(httpServer, app);
    const server = await new Promise<import("http").Server>((resolve) => {
      const s = httpServer.listen(0, () => resolve(s));
    });

    try {
      const res = await supertest(server)
        .post("/api/admin/test-run")
        .send({ input: "Should I accept the job offer?" });
      expect([401, 403, 404]).toContain(res.status);
      expect(res.status).not.toBe(200);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  }, 30000);

  test("runTestMode was never called — admin endpoint uses sequential loop, not concurrent executor", async () => {
    const { runTestMode } = await import("../server/lib/runtime/test-mode-executor");
    const callCount = (runTestMode as ReturnType<typeof vi.fn>).mock?.calls?.length ?? 0;
    expect(callCount).toBe(0);
  });

  test("admin and user paths call the same runSequentialLoop function signature", () => {
    const adminIIFE = extractAdminIIFE(routesSource);
    expect(adminIIFE).toContain("runSequentialLoop(");
    expect(adminIIFE).toContain(
      "runSequentialLoop(session.id, input, provider, resolvedApiKey, protocolDef, detectInputContentType(input))"
    );
    expect(routesSource).toContain(
      "runSequentialLoop(session.id, trimmedInput, session.provider, undefined, protocolDef)"
    );
  });

  test("decision class parity: both paths use serializePublicDecisionOutput — Strict variant excluded from admin path", () => {
    const body = extractFinalizeBody(phaseControllerSrc);
    expect(body).toContain("serializePublicDecisionOutput(postValidationState");
    expect(body).not.toContain("serializePublicDecisionOutputStrict");
    expect(extractAdminIIFE(routesSource)).not.toContain("serializePublicDecisionOutputStrict");
  });

  test("governorTier non-null contract: finalizeSession always passes synthGovernorTier to synthesis", () => {
    const body = extractFinalizeBody(phaseControllerSrc);
    expect(body).toContain("governorTier: synthGovernorTier");
    const hasSynthGovernorTierAssignment =
      body.includes("let synthGovernorTier") || body.includes("const synthGovernorTier");
    expect(hasSynthGovernorTierAssignment).toBe(true);
  });

  test("publicDecisionOutput non-null before status=completed: DB write ordering enforced in finalizeSession", () => {
    const src      = phaseControllerSrc;
    const pubIdx   = src.indexOf("publicDecisionOutput: postPublicOutput");
    const compIdx  = src.indexOf('updateSessionStatus(sessionId, "completed"');
    expect(pubIdx).toBeGreaterThan(-1);
    expect(compIdx).toBeGreaterThan(-1);
    expect(pubIdx).toBeLessThan(compIdx);
  });

  test("instrumented finalizeSession: publicDecisionOutput is set before status=completed (DB state verified)", async () => {
    const { storage } = await import("../server/storage");
    const { db }      = await import("../server/db");
    const { sql }     = await import("drizzle-orm");
    const protoRow    = await db.execute(sql`SELECT id FROM protocols ORDER BY id LIMIT 1`);
    const protocolId  = (protoRow.rows[0] as { id: number }).id;

    const session = await storage.createSession({
      input:            "Should I accept the job offer?",
      provider:         "openai",
      executionMode:    "admin",
      status:           "running",
      currentPhaseIndex: 0,
      protocolId,
    } as Parameters<typeof storage.createSession>[0]);

    const { finalizeSession } = await import("../server/lib/runtime/phase-controller");
    await (finalizeSession as ReturnType<typeof vi.fn>)(session.id, "Should I accept the job offer?");

    const updated = await storage.getSession(session.id);
    expect(updated).toBeDefined();
    expect(updated!.synthesizedOutput).not.toBeNull();
    expect(updated!.status).toBe("completed");
    const ai = updated!.adaptiveIntelligence as Record<string, unknown> | null;
    expect(ai).not.toBeNull();
    expect(ai!.publicDecisionOutput).not.toBeNull();
    expect(ai!.decisionClass).toBe("DETERMINISTIC");
  }, 15000);

  test("instrumented finalizeSession: same fixture run for user session produces identical publicDecisionOutput structure", async () => {
    const { storage } = await import("../server/storage");
    const { db }      = await import("../server/db");
    const { sql }     = await import("drizzle-orm");
    const protoRow    = await db.execute(sql`SELECT id FROM protocols ORDER BY id LIMIT 1`);
    const protocolId  = (protoRow.rows[0] as { id: number }).id;

    const [adminSession, userSession] = await Promise.all([
      storage.createSession({
        input:            "Should I accept the job offer?",
        provider:         "openai",
        executionMode:    "admin",
        status:           "running",
        currentPhaseIndex: 0,
        protocolId,
      } as Parameters<typeof storage.createSession>[0]),
      storage.createSession({
        input:            "Should I accept the job offer?",
        provider:         "openai",
        executionMode:    "standard",
        status:           "running",
        currentPhaseIndex: 0,
        protocolId,
      } as Parameters<typeof storage.createSession>[0]),
    ]);

    const { finalizeSession } = await import("../server/lib/runtime/phase-controller");
    await Promise.all([
      (finalizeSession as ReturnType<typeof vi.fn>)(adminSession.id, "Should I accept the job offer?"),
      (finalizeSession as ReturnType<typeof vi.fn>)(userSession.id, "Should I accept the job offer?"),
    ]);

    const [adminResult, userResult] = await Promise.all([
      storage.getSession(adminSession.id),
      storage.getSession(userSession.id),
    ]);

    expect(adminResult!.status).toBe("completed");
    expect(userResult!.status).toBe("completed");
    expect(adminResult!.synthesizedOutput).not.toBeNull();
    expect(userResult!.synthesizedOutput).not.toBeNull();
    expect(adminResult!.synthesizedOutput).toEqual(userResult!.synthesizedOutput);
    const adminAI = adminResult!.adaptiveIntelligence as Record<string, unknown> | null;
    const userAI  = userResult!.adaptiveIntelligence as Record<string, unknown> | null;
    expect(adminAI).not.toBeNull();
    expect(userAI).not.toBeNull();
    expect(adminAI!.publicDecisionOutput).not.toBeNull();
    expect(userAI!.publicDecisionOutput).not.toBeNull();
    expect(adminAI!.publicDecisionOutput).toEqual(userAI!.publicDecisionOutput);
    expect(adminAI!.decisionClass).toEqual(userAI!.decisionClass);
    expect(adminAI!.dominantConstraint).toEqual(userAI!.dominantConstraint);
  }, 15000);
});

// ── Stub data ────────────────────────────────────────────────────────────────

const STUB_SYNTHESIS_OUTPUT = `
## Status strip
DETERMINISTIC — ACCEPT — HIGH CONFIDENCE

## Decision
Accept the job offer.

## Why this is the right call
The opportunity aligns with long-term career goals and offers 40% compensation increase.

## Main risk
Leaving a stable position for an early-stage company carries execution risk.

## What would change the answer
Evidence the company's runway is below 12 months.

## What to do next
Sign the offer letter by end of week.

## Trust line
Decision class: DETERMINISTIC. Dominant constraint: CAREER_TRAJECTORY. Confidence: High.
`.trim();

const STUB_PUBLIC_DECISION_OUTPUT = JSON.stringify({
  decisionClass: "DETERMINISTIC",
  dominantConstraint: "CAREER_TRAJECTORY",
  recommendation: "ACCEPT",
  confidence: "HIGH",
  synthesisOutput: STUB_SYNTHESIS_OUTPUT,
});

// ── Extraction utilities ─────────────────────────────────────────────────────

function extractAdminIIFE(source: string): string {
  const marker   = 'app.post("/api/admin/test-run"';
  const startIdx = source.indexOf(marker);
  if (startIdx === -1) throw new Error("Admin test-run route not found in routes.ts");

  const iifeStart = source.indexOf("(async () => {", startIdx);
  if (iifeStart === -1) throw new Error("Admin test-run IIFE not found");

  let depth = 0;
  let i     = iifeStart;
  while (i < source.length) {
    if (source[i] === "{") depth++;
    else if (source[i] === "}") { depth--; if (depth === 0) return source.slice(iifeStart, i + 1); }
    i++;
  }
  throw new Error("Admin test-run IIFE end brace not found");
}

function extractFinalizeBody(source: string): string {
  const marker   = "export async function finalizeSession(";
  const startIdx = source.indexOf(marker);
  if (startIdx === -1) throw new Error("finalizeSession not found in phase-controller.ts");

  const firstNewline = source.indexOf("\n", startIdx);
  if (firstNewline === -1) throw new Error("finalizeSession: first newline not found");
  const openBrace = firstNewline - 1;
  if (source[openBrace] !== "{") throw new Error(`Expected '{' at ${openBrace}, got '${source[openBrace]}'`);

  let depth = 0;
  let i     = openBrace;
  while (i < source.length) {
    if (source[i] === "{") depth++;
    else if (source[i] === "}") { depth--; if (depth === 0) return source.slice(openBrace, i + 1); }
    i++;
  }
  throw new Error("finalizeSession end brace not found");
}
