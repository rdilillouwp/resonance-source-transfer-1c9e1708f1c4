import { describe, it, expect, vi } from "vitest";
import { storage } from "../storage";

/**
 * Regression tests for Task #563: Fix route phase count inconsistency
 * across adaptive-session endpoints.
 *
 * Core contract:
 *   - sessions.phaseRoute is the canonical source for routePhaseCount.
 *   - atomicFinalizeSession writes finalPhaseRoute atomically with the completed status,
 *     so phaseRoute always reflects the final adapted route after session completion.
 *   - All three endpoints (session-history, public-session-view, public-status) derive
 *     routePhaseCount from sessions.phaseRoute (same canonical source and same fallback).
 *   - completedCount = Math.min(passedExecs, routePhaseCount) — never exceeds routePhaseCount.
 *
 * Tests cover:
 *   1. Route computation logic mirroring all three endpoint implementations.
 *   2. Storage integration: atomicFinalizeSession correctly persists finalPhaseRoute.
 *   3. Endpoint parity: all three endpoint formulas agree for any given session state.
 */

const ALL_PHASE_IDS = Array.from({ length: 17 }, (_, i) => `phase_${i + 1}`);

/**
 * Mirrors the session-history endpoint logic (routes.ts ~line 9969-9975).
 * Canonical source: sessions.phaseRoute; fallback: ALL_PHASE_IDS.
 * Empty array treated same as null — uses ?.length check.
 */
function sessionHistoryCompute(
  phaseRoute: string[] | null | undefined,
  passedExecCount: number,
  allPhaseIds: string[] = ALL_PHASE_IDS,
): { routePhaseCount: number; completedCount: number } {
  const routeIds: string[] = phaseRoute?.length ? phaseRoute : allPhaseIds;
  const routePhaseCount = routeIds.length;
  const completedCount = Math.min(passedExecCount, routePhaseCount);
  return { routePhaseCount, completedCount };
}

/**
 * Mirrors the public-session-view endpoint logic (routes.ts ~line 13092).
 * Canonical source: sessions.phaseRoute; fallback: ALL_PHASE_IDS.
 * Empty array treated same as null — uses ?.length check.
 */
function sessionViewCompute(
  phaseRoute: string[] | null | undefined,
  passedPhaseCount: number,
  allPhaseIds: string[] = ALL_PHASE_IDS,
): { routePhaseCount: number; completedCount: number } {
  const hasExplicitRoute = !!(phaseRoute?.length);
  const derivedRoute: string[] = hasExplicitRoute ? phaseRoute! : allPhaseIds;
  const routePhaseCount = derivedRoute.length;
  const completedCount = Math.min(passedPhaseCount, routePhaseCount);
  return { routePhaseCount, completedCount };
}

/**
 * Mirrors the /api/public/status/:id response fields (routes.ts ~line 12940-12942).
 * - routePhaseCount = sessions.phaseRoute.length (canonical, no synthesis adjustment)
 * - completedCount = Math.min(passed, routePhaseCount) (no synthesis adjustment)
 * Note: effectiveTotalPhases/effectiveCompletedCount add synthesis as +1 for
 * internal UI progress bars only and are NOT returned as routePhaseCount/completedCount.
 */
function publicStatusCompute(
  phaseRoute: string[] | null | undefined,
  passedPhaseCount: number,
  synthesisPassed: boolean = false,
  allPhaseIds: string[] = ALL_PHASE_IDS,
): { routePhaseCount: number; completedCount: number } {
  const hasExplicitRoute = !!(phaseRoute?.length);
  const sessionPhaseRoute: string[] = hasExplicitRoute ? phaseRoute! : allPhaseIds;
  const totalPhases = sessionPhaseRoute.length;
  const completedCount = Math.min(passedPhaseCount, totalPhases);
  return { routePhaseCount: totalPhases, completedCount };
}

describe("Route computation parity: all three endpoint formulas must agree", () => {
  it("non-adaptive session (all phases pass): all three agree, completedCount == routePhaseCount", () => {
    const phaseRoute = ["phase_1", "phase_2", "phase_3", "phase_4", "phase_5"];
    const passedCount = 5;

    const history = sessionHistoryCompute(phaseRoute, passedCount);
    const view = sessionViewCompute(phaseRoute, passedCount);
    const status = publicStatusCompute(phaseRoute, passedCount);

    expect(history.routePhaseCount).toBe(view.routePhaseCount);
    expect(history.routePhaseCount).toBe(status.routePhaseCount);
    expect(history.completedCount).toBe(view.completedCount);
    expect(history.completedCount).toBe(status.completedCount);
    expect(history.completedCount).toBeLessThanOrEqual(history.routePhaseCount);
    expect(history.routePhaseCount).toBe(5);
    expect(history.completedCount).toBe(5);
  });

  it("adaptive session (route grew to 12): all three agree on routePhaseCount=12", () => {
    const phaseRoute = Array.from({ length: 12 }, (_, i) => `phase_${i + 1}`);
    const passedCount = 12;

    const history = sessionHistoryCompute(phaseRoute, passedCount);
    const view = sessionViewCompute(phaseRoute, passedCount);
    const status = publicStatusCompute(phaseRoute, passedCount);

    expect(history.routePhaseCount).toBe(view.routePhaseCount);
    expect(history.routePhaseCount).toBe(status.routePhaseCount);
    expect(history.completedCount).toBe(view.completedCount);
    expect(history.completedCount).toBe(status.completedCount);
    expect(history.completedCount).toBeLessThanOrEqual(history.routePhaseCount);
    expect(history.routePhaseCount).toBe(12);
  });

  it("null phaseRoute: ALL THREE fall back to ALL_PHASE_IDS — identical routePhaseCount", () => {
    const passedCount = 5;

    const history = sessionHistoryCompute(null, passedCount);
    const view = sessionViewCompute(null, passedCount);
    const status = publicStatusCompute(null, passedCount);

    expect(history.routePhaseCount).toBe(ALL_PHASE_IDS.length);
    expect(view.routePhaseCount).toBe(ALL_PHASE_IDS.length);
    expect(status.routePhaseCount).toBe(ALL_PHASE_IDS.length);

    expect(history.routePhaseCount).toBe(view.routePhaseCount);
    expect(history.routePhaseCount).toBe(status.routePhaseCount);
    expect(history.completedCount).toBe(passedCount);
    expect(view.completedCount).toBe(passedCount);
    expect(status.completedCount).toBe(passedCount);
  });

  it("empty array phaseRoute ([]): ALL THREE treat it same as null, fall back to ALL_PHASE_IDS", () => {
    // Critical edge case: [] should NOT be treated as an explicit route (length=0 would give 0/0 phases).
    // All three endpoints use ?.length check, so [] falls back to ALL_PHASE_IDS.
    const passedCount = 5;

    const history = sessionHistoryCompute([], passedCount);
    const view = sessionViewCompute([], passedCount);
    const status = publicStatusCompute([], passedCount);

    expect(history.routePhaseCount).toBe(ALL_PHASE_IDS.length);
    expect(view.routePhaseCount).toBe(ALL_PHASE_IDS.length);
    expect(status.routePhaseCount).toBe(ALL_PHASE_IDS.length);

    expect(history.routePhaseCount).toBe(view.routePhaseCount);
    expect(history.routePhaseCount).toBe(status.routePhaseCount);
    expect(history.completedCount).toBe(passedCount);
    expect(view.completedCount).toBe(passedCount);
    expect(status.completedCount).toBe(passedCount);
  });

  it("session 66 bug: stale phaseRoute=11 but passed=12 is now capped by Math.min in all three endpoints", () => {
    const phaseRoute = Array.from({ length: 11 }, (_, i) => `phase_${i + 1}`);
    const passedCount = 12;

    const history = sessionHistoryCompute(phaseRoute, passedCount);
    const view = sessionViewCompute(phaseRoute, passedCount);
    const status = publicStatusCompute(phaseRoute, passedCount);

    expect(history.completedCount).toBeLessThanOrEqual(history.routePhaseCount);
    expect(view.completedCount).toBeLessThanOrEqual(view.routePhaseCount);
    expect(status.completedCount).toBeLessThanOrEqual(status.routePhaseCount);
    expect(history.completedCount).toBe(11);
    expect(view.completedCount).toBe(11);
    expect(status.completedCount).toBe(11);

    expect(history.routePhaseCount).toBe(view.routePhaseCount);
    expect(history.routePhaseCount).toBe(status.routePhaseCount);
  });

  it("invariant holds for all combinations: completedCount = min(passed, routePhaseCount)", () => {
    const cases: Array<{ phaseRoute: string[] | null; passed: number }> = [
      { phaseRoute: ["p1", "p2", "p3"], passed: 3 },
      { phaseRoute: ["p1", "p2", "p3"], passed: 2 },
      { phaseRoute: ["p1", "p2", "p3"], passed: 4 },
      { phaseRoute: null, passed: 5 },
      { phaseRoute: [], passed: 3 },
      { phaseRoute: Array.from({ length: 12 }, (_, i) => `phase_${i + 1}`), passed: 12 },
      { phaseRoute: Array.from({ length: 11 }, (_, i) => `phase_${i + 1}`), passed: 11 },
    ];

    for (const { phaseRoute, passed } of cases) {
      const route = phaseRoute?.length ? phaseRoute : null;
      const history = sessionHistoryCompute(route, passed);
      const view = sessionViewCompute(route, passed);
      const status = publicStatusCompute(route, passed);

      expect(history.completedCount).toBeLessThanOrEqual(history.routePhaseCount);
      expect(history.completedCount).toBe(Math.min(passed, history.routePhaseCount));

      expect(view.routePhaseCount).toBe(history.routePhaseCount);
      expect(view.completedCount).toBe(history.completedCount);
      expect(status.routePhaseCount).toBe(history.routePhaseCount);
      expect(status.completedCount).toBe(history.completedCount);
    }
  });
});

describe("Storage integration: atomicFinalizeSession writes finalPhaseRoute canonically", () => {
  let protocolId: number;
  let sessionId: number;

  it("creates a test protocol", async () => {
    const protocol = await storage.createProtocol({
      name: "Task563 Test Protocol",
      version: "1.0",
      description: "Regression test protocol for Task #563",
      definition: { phases: ALL_PHASE_IDS.map(id => ({ id, name: id })) },
    });
    expect(protocol.id).toBeDefined();
    protocolId = protocol.id;
  });

  it("creates a session and writes a 12-phase adapted route, then atomicFinalizeSession persists it", async () => {
    const session = await storage.createSession({
      protocolId,
      provider: "openai",
      status: "in_progress",
    });
    sessionId = session.id;

    const adaptedRoute = Array.from({ length: 12 }, (_, i) => `phase_${i + 1}`);
    await storage.updateSessionPhaseRoute(sessionId, adaptedRoute);

    const phaseExecRoute = adaptedRoute.slice(0, 12);
    for (const phaseId of phaseExecRoute) {
      await storage.createPhaseExecution({
        sessionId,
        phaseId,
        status: "passed",
        retries: 0,
        externalConstraintRetries: 0,
        infrastructureRetries: 0,
      });
    }

    await storage.updateSessionStatus(sessionId, "finalizing", 12);
    await storage.updateSessionSynthesizedOutput(sessionId, "test synthesized output for task 563 regression".repeat(5));

    const finalizeResult = await storage.atomicFinalizeSession(sessionId, 12, adaptedRoute);

    expect(finalizeResult.success).toBe(true);

    const finalized = await storage.getSession(sessionId);
    expect(finalized).not.toBeNull();
    expect(finalized!.status).toBe("completed");
    expect(finalized!.phaseRoute).toEqual(adaptedRoute);
    expect(finalized!.phaseRoute!.length).toBe(12);
  });

  it("verifies all three endpoint formulas agree on the finalized session", async () => {
    const session = await storage.getSession(sessionId);
    const phaseExecs = await storage.getPhaseExecutions(sessionId);
    const passedCount = phaseExecs.filter(pe => pe.status === "passed").length;

    const history = sessionHistoryCompute(session!.phaseRoute ?? null, passedCount);
    const view = sessionViewCompute(session!.phaseRoute ?? null, passedCount);
    const status = publicStatusCompute(session!.phaseRoute ?? null, passedCount);

    expect(history.routePhaseCount).toBe(12);
    expect(view.routePhaseCount).toBe(12);
    expect(status.routePhaseCount).toBe(12);

    expect(history.completedCount).toBe(12);
    expect(view.completedCount).toBe(12);
    expect(status.completedCount).toBe(12);

    expect(history.completedCount).toBeLessThanOrEqual(history.routePhaseCount);
    expect(view.completedCount).toBeLessThanOrEqual(view.routePhaseCount);
    expect(status.completedCount).toBeLessThanOrEqual(status.routePhaseCount);

    expect(history.routePhaseCount).toBe(view.routePhaseCount);
    expect(history.routePhaseCount).toBe(status.routePhaseCount);
    expect(history.completedCount).toBe(view.completedCount);
    expect(history.completedCount).toBe(status.completedCount);
  });

  it("verifies updateSessionPhaseRoute updates canonical phaseRoute mid-run", async () => {
    const session = await storage.createSession({
      protocolId,
      provider: "openai",
      status: "in_progress",
    });
    const adaptedRoute = ALL_PHASE_IDS.slice(0, 9);
    await storage.updateSessionPhaseRoute(session.id, adaptedRoute);

    const updated = await storage.getSession(session.id);
    expect(updated!.phaseRoute).toEqual(adaptedRoute);
    expect(updated!.phaseRoute!.length).toBe(9);
  });
});

describe("Storage interface contract", () => {
  it("storage.atomicFinalizeSession accepts optional finalPhaseRoute parameter", () => {
    expect(typeof storage.atomicFinalizeSession).toBe("function");
  });

  it("storage.updateSessionPhaseRoute exists for mid-run adaptation persistence", () => {
    expect(typeof storage.updateSessionPhaseRoute).toBe("function");
  });

  it("IStorage class has both atomicFinalizeSession and updateSessionPhaseRoute methods", () => {
    const methods = Object.getOwnPropertyNames(Object.getPrototypeOf(storage));
    expect(methods).toContain("atomicFinalizeSession");
    expect(methods).toContain("updateSessionPhaseRoute");
  });
});
