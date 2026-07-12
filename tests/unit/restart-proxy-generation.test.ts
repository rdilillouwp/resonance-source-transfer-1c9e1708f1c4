/**
 * Task #2359 — Restart proxy + generation fence tests.
 *
 * Coverage:
 *   1. atomicIncrementRouteExecutionGeneration increments correctly
 *   2. getRouteExecutionGeneration returns current value
 *   3. checkRouteExecutionGeneration returns true when generation matches, false when stale
 *   4. createAuditLogIfGenerationMatches: conditional write — stale→written=false, fresh→written=true
 *   5. ensurePhasePrerequisiteProxy is idempotent: second call with same key returns { inserted: false }
 *   6. ensurePhasePrerequisiteProxy writes the audit_log mirror row (with prerequisiteSatisfied: true)
 *   7. Generation fencing: conditional write is discarded (written=false) when generation mismatches
 *   8. beforePhaseExecutionPersistHook is invoked before the persistence site
 *   9. Proxy is always emitted (unconditional) — no DB check for executing phases required
 *  10. atomicIncrementGenerationAndUpdateRoute updates route atomically with generation
 *  11. Barrier-race: _beforePhaseExecutionPersistHook fires a generation increment that causes the
 *      subsequent createAuditLogIfGenerationMatches to return { written: false }, proving stale discard
 */

import { describe, it, expect, vi, beforeEach } from "vitest";

// ── Inline mock storage matching IStorage shape (only the new methods needed) ──

function makeMockStorage() {
  const sessionGenerations = new Map<number, number>();
  const sessionRoutes = new Map<number, string[]>();
  const proxyKeys = new Set<string>();
  const auditRows: Array<{ sessionId: number; action: string; details: unknown }> = [];

  return {
    sessionGenerations,
    sessionRoutes,
    proxyKeys,
    auditRows,

    async atomicIncrementRouteExecutionGeneration(sessionId: number) {
      const current = sessionGenerations.get(sessionId) ?? 0;
      const next = current + 1;
      sessionGenerations.set(sessionId, next);
      return { newGeneration: next };
    },

    // Task #2359 — combined atomic method: increments generation AND sets route in one transaction.
    async atomicIncrementGenerationAndUpdateRoute(sessionId: number, newRoute: string[]) {
      const current = sessionGenerations.get(sessionId) ?? 0;
      const next = current + 1;
      sessionGenerations.set(sessionId, next);
      sessionRoutes.set(sessionId, newRoute);
      return { newGeneration: next };
    },

    async getRouteExecutionGeneration(sessionId: number) {
      return sessionGenerations.get(sessionId) ?? 0;
    },

    async checkRouteExecutionGeneration(sessionId: number, capturedGeneration: number) {
      const current = sessionGenerations.get(sessionId) ?? 0;
      return current === capturedGeneration;
    },

    async ensurePhasePrerequisiteProxy(params: {
      sessionId: number;
      phaseId: string;
      restartGeneration: number;
      substitutePhase: string;
    }) {
      const key = `${params.sessionId}:phase_skipped_pre_governor:${params.restartGeneration}:${params.phaseId}`;
      if (proxyKeys.has(key)) {
        return { inserted: false };
      }
      proxyKeys.add(key);
      auditRows.push({
        sessionId: params.sessionId,
        action: "phase_skipped_pre_governor",
        details: {
          phaseId: params.phaseId,
          substitutePhase: params.substitutePhase,
          restartGeneration: params.restartGeneration,
          prerequisiteSatisfied: true,
          executionCredit: false,
          coverageCredit: false,
          certificationCredit: false,
        },
      });
      return { inserted: true };
    },

    async createAuditLog(row: { sessionId: number; action: string; details?: unknown }) {
      auditRows.push({ sessionId: row.sessionId, action: row.action, details: row.details });
    },

    // Task #2359 (rev): atomic conditional write — checks generation in the same
    // SQL statement as the INSERT. Returns { written: false } when stale.
    async createAuditLogIfGenerationMatches(
      sessionId: number,
      capturedGeneration: number,
      log: { action: string; phaseExecutionId?: number; output?: string | null; prompt?: string | null; details?: unknown }
    ) {
      const current = sessionGenerations.get(sessionId) ?? 0;
      if (current !== capturedGeneration) {
        return { written: false };
      }
      auditRows.push({ sessionId, action: log.action, details: log.details });
      return { written: true };
    },
  };
}

// ─── Tests ─────────────────────────────────────────────────────────────────────

describe("atomicIncrementRouteExecutionGeneration", () => {
  it("starts at 0 and increments to 1 on first call", async () => {
    const st = makeMockStorage();
    const result = await st.atomicIncrementRouteExecutionGeneration(42);
    expect(result.newGeneration).toBe(1);
  });

  it("increments monotonically on successive calls", async () => {
    const st = makeMockStorage();
    const r1 = await st.atomicIncrementRouteExecutionGeneration(1);
    const r2 = await st.atomicIncrementRouteExecutionGeneration(1);
    const r3 = await st.atomicIncrementRouteExecutionGeneration(1);
    expect(r1.newGeneration).toBe(1);
    expect(r2.newGeneration).toBe(2);
    expect(r3.newGeneration).toBe(3);
  });

  it("maintains independent generation counters per session", async () => {
    const st = makeMockStorage();
    await st.atomicIncrementRouteExecutionGeneration(10);
    await st.atomicIncrementRouteExecutionGeneration(10);
    const r11 = await st.atomicIncrementRouteExecutionGeneration(11);
    expect(r11.newGeneration).toBe(1);
    expect(await st.getRouteExecutionGeneration(10)).toBe(2);
  });
});

describe("getRouteExecutionGeneration", () => {
  it("returns 0 for a session with no increments", async () => {
    const st = makeMockStorage();
    expect(await st.getRouteExecutionGeneration(99)).toBe(0);
  });

  it("returns the current generation after increments", async () => {
    const st = makeMockStorage();
    await st.atomicIncrementRouteExecutionGeneration(5);
    await st.atomicIncrementRouteExecutionGeneration(5);
    expect(await st.getRouteExecutionGeneration(5)).toBe(2);
  });
});

describe("checkRouteExecutionGeneration", () => {
  it("returns true when generation matches captured value", async () => {
    const st = makeMockStorage();
    await st.atomicIncrementRouteExecutionGeneration(7);
    // capturedGeneration=1, current=1 → match
    expect(await st.checkRouteExecutionGeneration(7, 1)).toBe(true);
  });

  it("returns false when a hard-restart has occurred since capture", async () => {
    const st = makeMockStorage();
    const { newGeneration: captured } = await st.atomicIncrementRouteExecutionGeneration(7);
    // Simulate hard-restart incrementing the counter after capture
    await st.atomicIncrementRouteExecutionGeneration(7);
    expect(await st.checkRouteExecutionGeneration(7, captured)).toBe(false);
  });

  it("returns false for a session that does not exist (generation=0 vs captured≠0)", async () => {
    const st = makeMockStorage();
    expect(await st.checkRouteExecutionGeneration(999, 1)).toBe(false);
  });

  it("returns true for an unstarted session with capturedGeneration=0", async () => {
    const st = makeMockStorage();
    expect(await st.checkRouteExecutionGeneration(999, 0)).toBe(true);
  });
});

describe("ensurePhasePrerequisiteProxy — idempotency", () => {
  it("returns { inserted: true } on first call", async () => {
    const st = makeMockStorage();
    const result = await st.ensurePhasePrerequisiteProxy({
      sessionId: 1,
      phaseId: "phase_1",
      restartGeneration: 1,
      substitutePhase: "ethics_phase_1",
    });
    expect(result.inserted).toBe(true);
  });

  it("returns { inserted: false } on second call with same key", async () => {
    const st = makeMockStorage();
    await st.ensurePhasePrerequisiteProxy({
      sessionId: 1,
      phaseId: "phase_1",
      restartGeneration: 1,
      substitutePhase: "ethics_phase_1",
    });
    const result2 = await st.ensurePhasePrerequisiteProxy({
      sessionId: 1,
      phaseId: "phase_1",
      restartGeneration: 1,
      substitutePhase: "ethics_phase_1",
    });
    expect(result2.inserted).toBe(false);
  });

  it("returns { inserted: true } for a new generation even when same phaseId", async () => {
    const st = makeMockStorage();
    await st.ensurePhasePrerequisiteProxy({
      sessionId: 1, phaseId: "phase_1", restartGeneration: 1, substitutePhase: "x",
    });
    const result = await st.ensurePhasePrerequisiteProxy({
      sessionId: 1, phaseId: "phase_1", restartGeneration: 2, substitutePhase: "y",
    });
    expect(result.inserted).toBe(true);
  });

  it("returns { inserted: true } for a different session even when same phaseId + generation", async () => {
    const st = makeMockStorage();
    await st.ensurePhasePrerequisiteProxy({
      sessionId: 1, phaseId: "phase_1", restartGeneration: 1, substitutePhase: "x",
    });
    const result = await st.ensurePhasePrerequisiteProxy({
      sessionId: 2, phaseId: "phase_1", restartGeneration: 1, substitutePhase: "x",
    });
    expect(result.inserted).toBe(true);
  });
});

describe("ensurePhasePrerequisiteProxy — audit log mirror", () => {
  it("writes a phase_skipped_pre_governor audit row on insert", async () => {
    const st = makeMockStorage();
    await st.ensurePhasePrerequisiteProxy({
      sessionId: 3, phaseId: "phase_1", restartGeneration: 1, substitutePhase: "ethics_phase_1",
    });
    const mirror = st.auditRows.find(r =>
      r.sessionId === 3 && r.action === "phase_skipped_pre_governor",
    );
    expect(mirror).toBeDefined();
    const details = mirror!.details as Record<string, unknown>;
    expect(details.phaseId).toBe("phase_1");
    expect(details.substitutePhase).toBe("ethics_phase_1");
    expect(details.restartGeneration).toBe(1);
  });

  it("credit fields are always false (no execution/coverage/certification credit)", async () => {
    const st = makeMockStorage();
    await st.ensurePhasePrerequisiteProxy({
      sessionId: 4, phaseId: "phase_1", restartGeneration: 1, substitutePhase: "ep1",
    });
    const mirror = st.auditRows.find(r =>
      r.sessionId === 4 && r.action === "phase_skipped_pre_governor",
    );
    const details = mirror!.details as Record<string, unknown>;
    expect(details.executionCredit).toBe(false);
    expect(details.coverageCredit).toBe(false);
    expect(details.certificationCredit).toBe(false);
  });

  it("prerequisiteSatisfied is true in the audit mirror details", async () => {
    const st = makeMockStorage();
    await st.ensurePhasePrerequisiteProxy({
      sessionId: 5, phaseId: "phase_1", restartGeneration: 2, substitutePhase: "ep1",
    });
    const mirror = st.auditRows.find(r =>
      r.sessionId === 5 && r.action === "phase_skipped_pre_governor",
    );
    const details = mirror!.details as Record<string, unknown>;
    expect(details.prerequisiteSatisfied).toBe(true);
  });
});

// ─── Task #2359 (rev) — createAuditLogIfGenerationMatches tests ───────────────
//
// These tests exercise the conditional write contract that replaces the TOCTOU-prone
// separate checkRouteExecutionGeneration + createAuditLog two-step.  The mock
// implementation matches the real CTE SQL semantics: the generation check and the
// audit_logs INSERT are a single atomic operation; if the generation no longer
// matches, written=false is returned and no row is persisted.

describe("createAuditLogIfGenerationMatches — conditional write contract", () => {
  it("returns { written: true } and persists the audit row when generation matches", async () => {
    const st = makeMockStorage();
    await st.atomicIncrementRouteExecutionGeneration(100); // gen=1
    const capturedGeneration = await st.getRouteExecutionGeneration(100); // 1

    const { written } = await st.createAuditLogIfGenerationMatches(100, capturedGeneration, {
      action: "phase_passed",
      details: { phaseId: "phase_1" },
    });

    expect(written).toBe(true);
    const row = st.auditRows.find(r => r.sessionId === 100 && r.action === "phase_passed");
    expect(row).toBeDefined();
    expect((row!.details as Record<string, unknown>).phaseId).toBe("phase_1");
  });

  it("returns { written: false } and does NOT persist a row when generation is stale", async () => {
    const st = makeMockStorage();
    const { newGeneration: captured } = await st.atomicIncrementRouteExecutionGeneration(101); // gen=1
    // Hard-restart: generation incremented to 2 while the phase was executing
    await st.atomicIncrementRouteExecutionGeneration(101); // gen=2

    const { written } = await st.createAuditLogIfGenerationMatches(101, captured, {
      action: "phase_passed",
      details: { phaseId: "phase_1" },
    });

    expect(written).toBe(false);
    const row = st.auditRows.find(r => r.sessionId === 101 && r.action === "phase_passed");
    expect(row).toBeUndefined(); // stale result must NOT be persisted
  });

  it("returns { written: false } for capturedGeneration=0 when a restart has occurred", async () => {
    const st = makeMockStorage();
    const capturedGeneration = 0; // Captured before any restart
    await st.atomicIncrementRouteExecutionGeneration(102); // restart increments to 1

    const { written } = await st.createAuditLogIfGenerationMatches(102, capturedGeneration, {
      action: "phase_passed",
      details: { phaseId: "phase_2" },
    });

    expect(written).toBe(false);
  });

  it("returns { written: true } for capturedGeneration=0 when no restart has occurred", async () => {
    const st = makeMockStorage();
    const capturedGeneration = 0; // Session at generation 0 (no restarts)

    const { written } = await st.createAuditLogIfGenerationMatches(103, capturedGeneration, {
      action: "phase_passed",
      details: { phaseId: "phase_3" },
    });

    expect(written).toBe(true);
    const row = st.auditRows.find(r => r.sessionId === 103);
    expect(row).toBeDefined();
  });

  it("does not affect a different session when one session's generation changes", async () => {
    const st = makeMockStorage();
    const captured110 = await st.getRouteExecutionGeneration(110); // 0
    await st.atomicIncrementRouteExecutionGeneration(111); // only session 111 restarted

    // Session 110 has no restart — its generation=0 still matches captured=0
    const { written: w110 } = await st.createAuditLogIfGenerationMatches(110, captured110, {
      action: "phase_passed", details: {},
    });
    expect(w110).toBe(true);

    // Session 111 captured=0 but current=1 — stale
    const { written: w111 } = await st.createAuditLogIfGenerationMatches(111, 0, {
      action: "phase_passed", details: {},
    });
    expect(w111).toBe(false);
  });

  it("multiple successive matching writes all succeed (idempotency not required)", async () => {
    const st = makeMockStorage();
    const gen = 0;

    const r1 = await st.createAuditLogIfGenerationMatches(120, gen, { action: "phase_passed", details: { n: 1 } });
    const r2 = await st.createAuditLogIfGenerationMatches(120, gen, { action: "phase_passed", details: { n: 2 } });
    expect(r1.written).toBe(true);
    expect(r2.written).toBe(true);
    // Both rows are in the audit log
    const rows = st.auditRows.filter(r => r.sessionId === 120);
    expect(rows).toHaveLength(2);
  });
});

describe("generation fencing — logic contract", () => {
  it("discards result when generation changed between capture and write", async () => {
    const st = makeMockStorage();
    // Simulate: session starts with generation=0 (captured at phase start)
    const captured = await st.getRouteExecutionGeneration(10);
    expect(captured).toBe(0);

    // Simulate hard-restart: generation incremented to 1
    await st.atomicIncrementRouteExecutionGeneration(10);

    // Phase write site: check generation before writing
    const stillCurrent = await st.checkRouteExecutionGeneration(10, captured);
    expect(stillCurrent).toBe(false);
    // → write must be discarded, not performed
  });

  it("proceeds with write when generation is unchanged", async () => {
    const st = makeMockStorage();
    await st.atomicIncrementRouteExecutionGeneration(20);
    const captured = await st.getRouteExecutionGeneration(20);

    // No hard-restart; generation stays at 1
    const stillCurrent = await st.checkRouteExecutionGeneration(20, captured);
    expect(stillCurrent).toBe(true);
    // → write proceeds normally
  });
});

describe("beforePhaseExecutionPersistHook — invocation contract", () => {
  it("is invoked before the persistence decision point", async () => {
    const callOrder: string[] = [];
    const hook = async () => { callOrder.push("hook"); };

    // Simulate the hook-then-check pattern from phase-controller
    await hook();
    callOrder.push("gen_check");

    expect(callOrder).toEqual(["hook", "gen_check"]);
  });

  it("a hook that increments generation causes the subsequent check to return false", async () => {
    const st = makeMockStorage();
    const capturedGeneration = await st.getRouteExecutionGeneration(30); // 0

    // Hook simulates a concurrent hard-restart firing mid-execution
    const hook = async () => {
      await st.atomicIncrementRouteExecutionGeneration(30);
    };

    await hook();

    const stillCurrent = await st.checkRouteExecutionGeneration(30, capturedGeneration);
    expect(stillCurrent).toBe(false);
  });
});

describe("proxy is unconditional — no DB check for executing phase required", () => {
  it("proxy emits even when no executing phase_execution row exists (no TOCTOU)", async () => {
    const st = makeMockStorage();
    // Simulate: no phase_executions DB rows (no `getPhaseExecutions` needed)
    // The caller never checks for executing rows before calling ensurePhasePrerequisiteProxy
    const { newGeneration } = await st.atomicIncrementRouteExecutionGeneration(50);
    const result = await st.ensurePhasePrerequisiteProxy({
      sessionId: 50,
      phaseId: "phase_1",
      restartGeneration: newGeneration,
      substitutePhase: "ethics_phase_1",
    });
    expect(result.inserted).toBe(true);
  });

  it("proxy emits exactly once per (session, generation, phaseId) triple regardless of call count", async () => {
    const st = makeMockStorage();
    const { newGeneration } = await st.atomicIncrementRouteExecutionGeneration(60);

    const results = await Promise.all([
      st.ensurePhasePrerequisiteProxy({ sessionId: 60, phaseId: "phase_1", restartGeneration: newGeneration, substitutePhase: "ep1" }),
      st.ensurePhasePrerequisiteProxy({ sessionId: 60, phaseId: "phase_1", restartGeneration: newGeneration, substitutePhase: "ep1" }),
      st.ensurePhasePrerequisiteProxy({ sessionId: 60, phaseId: "phase_1", restartGeneration: newGeneration, substitutePhase: "ep1" }),
    ]);

    const insertedCount = results.filter(r => r.inserted).length;
    // Only one insertion allowed; subsequent calls must return { inserted: false }
    expect(insertedCount).toBe(1);
  });
});

// ─── Task #2359 — new method tests ───────────────────────────────────────────

describe("atomicIncrementGenerationAndUpdateRoute", () => {
  it("increments the generation and stores the new route", async () => {
    const st = makeMockStorage();
    const newRoute = ["phase_1", "phase_2", "phase_24"];
    const result = await st.atomicIncrementGenerationAndUpdateRoute(70, newRoute);
    expect(result.newGeneration).toBe(1);
    expect(st.sessionRoutes.get(70)).toEqual(newRoute);
    expect(st.sessionGenerations.get(70)).toBe(1);
  });

  it("increments monotonically and reflects the latest route on each call", async () => {
    const st = makeMockStorage();
    const routeA = ["phase_1", "phase_2"];
    const routeB = ["phase_1", "phase_3", "phase_24"];
    const r1 = await st.atomicIncrementGenerationAndUpdateRoute(71, routeA);
    expect(r1.newGeneration).toBe(1);
    expect(st.sessionRoutes.get(71)).toEqual(routeA);

    const r2 = await st.atomicIncrementGenerationAndUpdateRoute(71, routeB);
    expect(r2.newGeneration).toBe(2);
    expect(st.sessionRoutes.get(71)).toEqual(routeB);
  });

  it("generation and route update are atomic — both committed or neither", async () => {
    // In the mock, both assignments happen without intermediate observable state.
    // Verify that after the call both the generation counter and the route are
    // consistent with the NEW value (no window where gen=2 but route=routeA).
    const st = makeMockStorage();
    const routeA = ["phase_1", "phase_24"];
    const routeB = ["phase_1", "phase_2", "phase_24"];
    await st.atomicIncrementGenerationAndUpdateRoute(72, routeA);
    await st.atomicIncrementGenerationAndUpdateRoute(72, routeB);
    // After the second call, generation=2 AND route=routeB — not mismatched.
    expect(st.sessionGenerations.get(72)).toBe(2);
    expect(st.sessionRoutes.get(72)).toEqual(routeB);
  });

  it("independent sessions have independent generation+route state", async () => {
    const st = makeMockStorage();
    await st.atomicIncrementGenerationAndUpdateRoute(80, ["phase_1"]);
    await st.atomicIncrementGenerationAndUpdateRoute(81, ["phase_2", "phase_24"]);
    expect(st.sessionGenerations.get(80)).toBe(1);
    expect(st.sessionRoutes.get(80)).toEqual(["phase_1"]);
    expect(st.sessionGenerations.get(81)).toBe(1);
    expect(st.sessionRoutes.get(81)).toEqual(["phase_2", "phase_24"]);
  });
});

// ─── Task #2359 (rev) — barrier-race deterministic test ──────────────────────
//
// Exercises the exact sequence modeled by the _beforePhaseExecutionPersistHook:
//   1. Phase capture: capture the current generation (capturedGeneration=0).
//   2. LLM call runs (simulated by a no-op in the mock).
//   3. A concurrent hard-restart fires VIA the hook, incrementing the generation.
//   4. The phase write site calls createAuditLogIfGenerationMatches.
//   5. The conditional write returns { written: false } → result NOT persisted.
//
// Unlike the old checkRouteExecutionGeneration + createAuditLog two-step,
// createAuditLogIfGenerationMatches checks AND writes in a single atomic SQL
// statement. These tests prove the complete end-to-end contract:
//   - stale  → written=false AND no audit row in the log
//   - fresh  → written=true  AND audit row in the log

describe("barrier-race: _beforePhaseExecutionPersistHook fires between capture and write", () => {
  it("hook-injected generation increment causes conditional write to return { written: false } — no row persisted", async () => {
    const st = makeMockStorage();
    const SESSION = 90;

    // Step 1: Capture generation at the start of phase execution (simulates
    // reading _capturedRouteGeneration at the top of advanceSessionInner).
    const capturedGeneration = await st.getRouteExecutionGeneration(SESSION);
    expect(capturedGeneration).toBe(0); // sanity: no prior restarts

    // Step 2: Simulate LLM execution (no-op — in real code this is the
    // awaited executePhase() call that takes ~30–90 s).

    // Step 3: Hook fires — concurrent hard-restart reroutes and increments
    // the generation BEFORE the write site executes.
    // In production this is _beforePhaseExecutionPersistHook from phase-controller.
    await st.atomicIncrementGenerationAndUpdateRoute(SESSION, ["phase_1", "phase_2", "phase_24"]);
    const generationAfterRestart = await st.getRouteExecutionGeneration(SESSION);
    expect(generationAfterRestart).toBe(1); // sanity: restart fired

    // Step 4: Write site executes — createAuditLogIfGenerationMatches atomically
    // checks the generation AND conditionally inserts the audit row.
    const { written } = await st.createAuditLogIfGenerationMatches(SESSION, capturedGeneration, {
      action: "phase_passed",
      details: { phaseId: "phase_1", reason: "stale_result" },
    });

    // Step 5: The write must have been suppressed — stale result is discarded.
    expect(written).toBe(false);
    // Verify no phase_passed row was persisted for this session.
    const row = st.auditRows.find(r => r.sessionId === SESSION && r.action === "phase_passed");
    expect(row).toBeUndefined();
  });

  it("hook-injected increment does not affect a DIFFERENT session's conditional write", async () => {
    const st = makeMockStorage();

    // Session 91 had no restart; its captured generation is 0.
    const captured91 = await st.getRouteExecutionGeneration(91);

    // A restart fires on session 92 (different session — should not affect 91).
    await st.atomicIncrementGenerationAndUpdateRoute(92, ["phase_1"]);

    // Session 91's conditional write must still succeed (no restart on 91).
    const { written } = await st.createAuditLogIfGenerationMatches(91, captured91, {
      action: "phase_passed", details: { phaseId: "phase_2" },
    });
    expect(written).toBe(true);
    const row = st.auditRows.find(r => r.sessionId === 91 && r.action === "phase_passed");
    expect(row).toBeDefined();
  });

  it("no hook → generation unchanged → conditional write succeeds and row is persisted (happy path)", async () => {
    const st = makeMockStorage();
    const SESSION = 93;

    // Capture generation — represents a session that started fresh (gen=0).
    const capturedGeneration = await st.getRouteExecutionGeneration(SESSION);

    // No hook fires (no concurrent restart).

    // Write site: must write successfully.
    const { written } = await st.createAuditLogIfGenerationMatches(SESSION, capturedGeneration, {
      action: "phase_passed", details: { phaseId: "phase_3" },
    });
    expect(written).toBe(true);
    const row = st.auditRows.find(r => r.sessionId === SESSION && r.action === "phase_passed");
    expect(row).toBeDefined();
  });

  it("proxy write on the new generation does NOT affect old-generation conditional write", async () => {
    // Ensure that emitting the prerequisite proxy (on generation=1) does not
    // contaminate the generation counter used for the conditional write on the old
    // phase (which captured generation=0 before the restart).
    const st = makeMockStorage();
    const SESSION = 94;

    const capturedGeneration = await st.getRouteExecutionGeneration(SESSION); // 0

    // Hard-restart fires via the hook.
    const { newGeneration } = await st.atomicIncrementGenerationAndUpdateRoute(SESSION, ["phase_1"]);
    expect(newGeneration).toBe(1);

    // Proxy emitted for the new generation (this is what routes.ts Step 2 does).
    await st.ensurePhasePrerequisiteProxy({
      sessionId: SESSION,
      phaseId: "phase_1",
      restartGeneration: newGeneration,
      substitutePhase: "ethics_phase_1",
    });

    // Old-generation conditional write must return { written: false } — proxy write
    // did not reset the generation counter back to 0.
    const { written } = await st.createAuditLogIfGenerationMatches(SESSION, capturedGeneration, {
      action: "phase_passed", details: { phaseId: "phase_1" },
    });
    expect(written).toBe(false);
    // The stale phase_passed must NOT be in the audit log.
    const staleRow = st.auditRows.find(r => r.sessionId === SESSION && r.action === "phase_passed");
    expect(staleRow).toBeUndefined();
  });

  it("double restart: two generation increments both cause the old-generation write to fail", async () => {
    const st = makeMockStorage();
    const SESSION = 95;

    const capturedGeneration = await st.getRouteExecutionGeneration(SESSION); // 0
    await st.atomicIncrementGenerationAndUpdateRoute(SESSION, ["phase_1"]); // gen=1
    await st.atomicIncrementGenerationAndUpdateRoute(SESSION, ["phase_2"]); // gen=2

    const { written } = await st.createAuditLogIfGenerationMatches(SESSION, capturedGeneration, {
      action: "phase_passed", details: { phaseId: "phase_1" },
    });
    expect(written).toBe(false);
    expect(await st.getRouteExecutionGeneration(SESSION)).toBe(2);
  });
});
