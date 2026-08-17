// ═══════════════════════════════════════════════════════════════════════════
// ORPHAN RECOVERY CAS — Task #2361 unit tests
//
// Eleven deterministic cases covering the CAS-protected orphan recovery
// sweep introduced by Task #2361.
//
// Test taxonomy:
//   ORC-01  Baseline recovery: eligible session → recovered via V1 path
//   ORC-02  Non-null publicationState → V2 resolver excludes session
//   ORC-03  Non-null terminalTruthSnapshot → V2 resolver excludes session
//   ORC-04  ai.terminalStateLocked = true → V2 resolver excludes session
//   ORC-05  ai.terminalOutcome.publicationState set → V2 resolver excludes
//   ORC-06  Active phase_executions row → sweep excludes session
//   ORC-07  updatedAt changes between scan and V1 write → CAS rejects, 0 writes
//   ORC-08  Two concurrent V1 sweepers → at most one terminal write per session
//   ORC-09  Canonical writer commits certified during V2 sweep → CAS rejects,
//            certified survives (casClaimV2Session returns false)
//   ORC-10  Batch active-work detection: single query for ≥2 candidates (no N+1)
//   ORC-11  markSessionFailedWithRetry ordering: session claim precedes
//            phase-execution write in source so a failed claim cannot produce
//            spurious phase failures
// ═══════════════════════════════════════════════════════════════════════════

import { describe, it, expect, vi } from "vitest";
import { readFileSync } from "fs";
import { resolve } from "path";
import {
  hasEstablishedTerminalAuthority,
  runOrphanRecoverySweep,
  type OrphanCandidate,
  type OrphanSweepDeps,
} from "../../server/lib/runtime/terminal-outcome/orphan-recovery-sweep";

// ─── Fixture helpers ──────────────────────────────────────────────────────────

function makeCandidate(overrides: Partial<OrphanCandidate> = {}): OrphanCandidate {
  return {
    id: 1,
    updatedAt: new Date("2026-01-01T00:00:00Z"),
    publicationState: null,
    terminalTruthSnapshot: null,
    adaptiveIntelligence: null,
    ...overrides,
  };
}

function makeNoOpDeps(overrides: Partial<OrphanSweepDeps> = {}): OrphanSweepDeps {
  return {
    queryActivePhaseExecutions: async () => [],
    casClaimV2Session: async () => true,
    persistV2Outcome: async () => ({ skipped: false }),
    persistV1Outcome: async () => [{ id: 1 }],
    isV2Enabled: () => false,
    ...overrides,
  };
}

// ─── ORC-01 — Baseline recovery ───────────────────────────────────────────────

describe("ORC-01 — Baseline recovery: eligible V1 session is recovered", () => {
  it("session with null publicationState + null terminalTruthSnapshot + no active phases → recovered", async () => {
    const candidate = makeCandidate({ id: 101 });

    let v1CallArgs: [number, string, Date] | null = null;
    const deps = makeNoOpDeps({
      isV2Enabled: () => false,
      persistV1Outcome: async (id, reason, observedUpdatedAt) => {
        v1CallArgs = [id, reason, observedUpdatedAt];
        return [{ id }];
      },
    });

    const result = await runOrphanRecoverySweep([candidate], deps);

    expect(result.recovered).toBe(1);
    expect(result.casRejected).toBe(0);
    expect(result.activeWorkExcluded).toBe(0);
    expect(result.v2ResolverExcluded).toBe(0);
    expect(result.errored).toBe(0);
    expect(v1CallArgs).not.toBeNull();
    const [calledId, , calledDate] = v1CallArgs!;
    expect(calledId).toBe(101);
    expect(calledDate).toEqual(candidate.updatedAt);
  });
});

// ─── ORC-02 — Non-null publicationState excluded ──────────────────────────────

describe("ORC-02 — V2 resolver: non-null publicationState excludes session", () => {
  it("publicationState='certified' → hasEstablishedTerminalAuthority returns true", () => {
    expect(hasEstablishedTerminalAuthority(makeCandidate({ publicationState: "certified" }))).toBe(true);
  });

  it("publicationState='advisory' → excluded", () => {
    expect(hasEstablishedTerminalAuthority(makeCandidate({ publicationState: "advisory" }))).toBe(true);
  });

  it("publicationState='withheld' → excluded (required case #4)", () => {
    expect(hasEstablishedTerminalAuthority(makeCandidate({ publicationState: "withheld" }))).toBe(true);
  });

  it("publicationState='failed' → excluded (already terminal)", () => {
    expect(hasEstablishedTerminalAuthority(makeCandidate({ publicationState: "failed" }))).toBe(true);
  });

  it("sweep counts session as v2ResolverExcluded and does not attempt recovery", async () => {
    const candidate = makeCandidate({ id: 200, publicationState: "certified" });
    const persistV1 = vi.fn(async () => [{ id: 200 }]);

    const result = await runOrphanRecoverySweep(
      [candidate],
      makeNoOpDeps({ persistV1Outcome: persistV1 }),
    );

    expect(result.v2ResolverExcluded).toBe(1);
    expect(result.recovered).toBe(0);
    expect(persistV1).not.toHaveBeenCalled();
  });
});

// ─── ORC-03 — Non-null terminalTruthSnapshot excluded ────────────────────────

describe("ORC-03 — V2 resolver: non-null terminalTruthSnapshot excludes session", () => {
  it("non-null snapshot → hasEstablishedTerminalAuthority returns true", () => {
    expect(hasEstablishedTerminalAuthority(
      makeCandidate({ terminalTruthSnapshot: { publicationState: "certified" } }),
    )).toBe(true);
  });

  it("non-null snapshot (empty object) → excluded", () => {
    expect(hasEstablishedTerminalAuthority(makeCandidate({ terminalTruthSnapshot: {} }))).toBe(true);
  });

  it("null snapshot with null publicationState → NOT excluded (eligible)", () => {
    expect(hasEstablishedTerminalAuthority(makeCandidate())).toBe(false);
  });
});

// ─── ORC-04 — ai.terminalStateLocked = true excluded ────────────────────────

describe("ORC-04 — V2 resolver: ai.terminalStateLocked=true excludes session", () => {
  it("terminalStateLocked=true in AI envelope → excluded", () => {
    expect(hasEstablishedTerminalAuthority(
      makeCandidate({ adaptiveIntelligence: { terminalStateLocked: true } }),
    )).toBe(true);
  });

  it("terminalStateLocked=false → NOT excluded", () => {
    expect(hasEstablishedTerminalAuthority(
      makeCandidate({ adaptiveIntelligence: { terminalStateLocked: false } }),
    )).toBe(false);
  });

  it("terminalStateLocked absent → NOT excluded", () => {
    expect(hasEstablishedTerminalAuthority(
      makeCandidate({ adaptiveIntelligence: { someOtherKey: "value" } }),
    )).toBe(false);
  });
});

// ─── ORC-05 — ai.terminalOutcome.publicationState set excluded ───────────────

describe("ORC-05 — V2 resolver: ai.terminalOutcome.publicationState set excludes session", () => {
  it("terminalOutcome.publicationState='certified' → excluded", () => {
    expect(hasEstablishedTerminalAuthority(
      makeCandidate({
        adaptiveIntelligence: {
          terminalOutcome: { publicationState: "certified" },
        },
      }),
    )).toBe(true);
  });

  it("terminalOutcome.publicationState='' (empty string) → NOT excluded", () => {
    expect(hasEstablishedTerminalAuthority(
      makeCandidate({
        adaptiveIntelligence: {
          terminalOutcome: { publicationState: "" },
        },
      }),
    )).toBe(false);
  });

  it("terminalOutcome present but publicationState absent → NOT excluded", () => {
    expect(hasEstablishedTerminalAuthority(
      makeCandidate({
        adaptiveIntelligence: {
          terminalOutcome: { someOtherField: "value" },
        },
      }),
    )).toBe(false);
  });
});

// ─── ORC-06 — Active phase_executions exclusion ──────────────────────────────

describe("ORC-06 — Active phase_executions row excludes session from recovery", () => {
  it("queryActivePhaseExecutions returns the candidate's id → excluded", async () => {
    const candidate = makeCandidate({ id: 300 });
    const persistV1 = vi.fn(async () => [{ id: 300 }]);

    const result = await runOrphanRecoverySweep([candidate], makeNoOpDeps({
      queryActivePhaseExecutions: async () => [{ sessionId: 300 }],
      persistV1Outcome: persistV1,
    }));

    expect(result.activeWorkExcluded).toBe(1);
    expect(result.recovered).toBe(0);
    expect(persistV1).not.toHaveBeenCalled();
  });

  it("different session's active phase does not exclude the candidate", async () => {
    const candidate = makeCandidate({ id: 301 });

    const result = await runOrphanRecoverySweep([candidate], makeNoOpDeps({
      queryActivePhaseExecutions: async () => [{ sessionId: 999 }],
      persistV1Outcome: async () => [{ id: 301 }],
    }));

    expect(result.activeWorkExcluded).toBe(0);
    expect(result.recovered).toBe(1);
  });
});

// ─── ORC-07 — CAS rejection on V1 path ──────────────────────────────────────

describe("ORC-07 — updatedAt changes between scan and write: CAS rejects, no terminal write", () => {
  it("persistV1Outcome returns empty array (0 rows affected) → casRejected, not recovered", async () => {
    const candidate = makeCandidate({ id: 400 });
    const persistV1 = vi.fn(async () => [] as Array<{ id: number }>);

    const result = await runOrphanRecoverySweep([candidate], makeNoOpDeps({
      isV2Enabled: () => false,
      persistV1Outcome: persistV1,
    }));

    expect(result.casRejected).toBe(1);
    expect(result.recovered).toBe(0);
    expect(persistV1).toHaveBeenCalledOnce();
    const [, , passedDate] = persistV1.mock.calls[0];
    expect(passedDate).toEqual(candidate.updatedAt);
  });

  it("observedUpdatedAt is always passed to V1 persistV1Outcome for CAS", async () => {
    const at = new Date("2026-06-01T12:00:00Z");
    const candidate = makeCandidate({ id: 401, updatedAt: at });
    const persistV1 = vi.fn(async () => [] as Array<{ id: number }>);

    await runOrphanRecoverySweep([candidate], makeNoOpDeps({
      isV2Enabled: () => false,
      persistV1Outcome: persistV1,
    }));

    expect(persistV1.mock.calls[0][2]).toBe(at);
  });
});

// ─── ORC-08 — Two concurrent V1 sweepers ────────────────────────────────────

describe("ORC-08 — Two concurrent sweepers: at most one terminal write per session", () => {
  it("first sweeper claims row (returns [id]), second returns [] → only 1 recovered total", async () => {
    const candidate = makeCandidate({ id: 500 });

    let callCount = 0;
    const racingPersistV1 = vi.fn(async (): Promise<Array<{ id: number }>> => {
      callCount++;
      if (callCount === 1) return [{ id: 500 }];
      return [];
    });

    const firstResult = await runOrphanRecoverySweep([candidate], makeNoOpDeps({
      isV2Enabled: () => false,
      persistV1Outcome: racingPersistV1,
    }));

    const secondResult = await runOrphanRecoverySweep([candidate], makeNoOpDeps({
      isV2Enabled: () => false,
      persistV1Outcome: racingPersistV1,
    }));

    expect(firstResult.recovered).toBe(1);
    expect(secondResult.recovered).toBe(0);
    expect(secondResult.casRejected).toBe(1);
    expect(racingPersistV1).toHaveBeenCalledTimes(2);
  });
});

// ─── ORC-09 — Canonical writer commits certified during V2 sweep ─────────────

describe("ORC-09 — Canonical writer commits certified mid-sweep: CAS fails, certified survives", () => {
  it("casClaimV2Session returns false (publication_state set between scan and write) → casRejected", async () => {
    const candidate = makeCandidate({ id: 600 });
    const persistV2 = vi.fn(async () => ({ skipped: false }));

    const result = await runOrphanRecoverySweep([candidate], makeNoOpDeps({
      isV2Enabled: () => true,
      casClaimV2Session: async () => false,
      persistV2Outcome: persistV2,
    }));

    expect(result.casRejected).toBe(1);
    expect(result.recovered).toBe(0);
    expect(persistV2).not.toHaveBeenCalled();
  });

  it("casClaimV2Session returns true but persistV2Outcome skipped → casRejected (claim gate won)", async () => {
    const candidate = makeCandidate({ id: 601 });

    const result = await runOrphanRecoverySweep([candidate], makeNoOpDeps({
      isV2Enabled: () => true,
      casClaimV2Session: async () => true,
      persistV2Outcome: async () => ({ skipped: true }),
    }));

    expect(result.casRejected).toBe(1);
    expect(result.recovered).toBe(0);
  });

  it("V2 recovered when both CAS claim and persist succeed", async () => {
    const candidate = makeCandidate({ id: 602 });

    const result = await runOrphanRecoverySweep([candidate], makeNoOpDeps({
      isV2Enabled: () => true,
      casClaimV2Session: async () => true,
      persistV2Outcome: async () => ({ skipped: false }),
    }));

    expect(result.recovered).toBe(1);
    expect(result.casRejected).toBe(0);
  });
});

// ─── ORC-10 — Batch active-work detection: no N+1 queries ───────────────────

describe("ORC-10 — Batch query: single queryActivePhaseExecutions call for ≥2 candidates", () => {
  it("three candidates → exactly one queryActivePhaseExecutions call (batch, not per-session)", async () => {
    const candidates = [
      makeCandidate({ id: 701 }),
      makeCandidate({ id: 702 }),
      makeCandidate({ id: 703 }),
    ];

    const queryCalls: number[][] = [];
    const deps = makeNoOpDeps({
      queryActivePhaseExecutions: async (batchIds) => {
        queryCalls.push([...batchIds]);
        return [];
      },
      persistV1Outcome: async (id) => [{ id }],
    });

    await runOrphanRecoverySweep(candidates, deps);

    expect(queryCalls).toHaveLength(1);
    expect(queryCalls[0].sort()).toEqual([701, 702, 703]);
  });

  it("all session IDs are passed to the batch query in one call", async () => {
    const ids = [801, 802, 803, 804, 805];
    const candidates = ids.map(id => makeCandidate({ id }));
    const queryCalls: number[][] = [];

    await runOrphanRecoverySweep(candidates, makeNoOpDeps({
      queryActivePhaseExecutions: async (batchIds) => {
        queryCalls.push([...batchIds]);
        return [];
      },
      persistV1Outcome: async (id) => [{ id }],
    }));

    expect(queryCalls).toHaveLength(1);
    expect(queryCalls[0].sort((a, b) => a - b)).toEqual(ids);
  });
});

// ─── ORC-11 — markSessionFailedWithRetry ordering: session claim before phase exec ──

describe("ORC-11 — markSessionFailedWithRetry: session claim precedes phase-execution write", () => {
  it("session UPDATE comes before phaseExecutions UPDATE in storage.ts source", () => {
    const code = readFileSync(resolve("server/storage.ts"), "utf-8");

    // Anchor 1: the session row UPDATE (CAS claim) in markSessionFailedWithRetry.
    // We use the variable name that's unique to this function.
    const sessionUpdateIdx = code.indexOf(
      "_msfwr_updatedRows = await db.update(sessions)",
    );
    expect(sessionUpdateIdx, "_msfwr_updatedRows session UPDATE not found in storage.ts").toBeGreaterThan(0);

    // Anchor 2: the 0-rows guard that early-returns when the session claim fails.
    // Must appear AFTER the session UPDATE (so we search starting at sessionUpdateIdx).
    const zeroRowsGuardIdx = code.indexOf(
      "_msfwr_updatedRows.length === 0",
      sessionUpdateIdx,
    );
    expect(zeroRowsGuardIdx, "0-rows guard not found after session UPDATE").toBeGreaterThan(sessionUpdateIdx);

    // Anchor 3: the phase_executions UPDATE, which must appear AFTER the 0-rows guard.
    // If it appeared before the guard, a failed session claim would still mark phase
    // executions as failed — the ordering bug this fix was introduced to prevent.
    const phaseUpdateIdx = code.indexOf(
      "await db.update(phaseExecutions)",
      zeroRowsGuardIdx,
    );
    expect(phaseUpdateIdx, "phaseExecutions UPDATE not found after 0-rows guard").toBeGreaterThan(zeroRowsGuardIdx);

    // Double-check: phase exec UPDATE is definitely after the session UPDATE.
    expect(phaseUpdateIdx).toBeGreaterThan(sessionUpdateIdx);
  });

  it("sweep sweep: when V1 CAS claim returns empty rows, persistV1Outcome is the only I/O call", async () => {
    const candidate = makeCandidate({ id: 901 });
    const queryCalls: number[] = [];
    const persistCalls: number[] = [];

    const deps = makeNoOpDeps({
      isV2Enabled: () => false,
      queryActivePhaseExecutions: async (batchIds) => {
        queryCalls.push(...batchIds);
        return [];
      },
      persistV1Outcome: async (id) => {
        persistCalls.push(id);
        return [];
      },
    });

    const result = await runOrphanRecoverySweep([candidate], deps);

    expect(result.casRejected).toBe(1);
    expect(persistCalls).toEqual([901]);
    expect(queryCalls).toContain(901);
  });
});
