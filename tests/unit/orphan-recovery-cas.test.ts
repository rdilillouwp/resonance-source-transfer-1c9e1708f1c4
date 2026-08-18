// ═══════════════════════════════════════════════════════════════════════════
// ORPHAN RECOVERY CAS — Task #2361 unit tests
//
// Eleven deterministic cases covering the CAS-protected orphan recovery
// sweep introduced by Task #2361.
//
// Test taxonomy:
//   ORC-01  Baseline recovery: eligible session → canonical receipt path
//   ORC-02  Non-null publicationState → V2 resolver excludes session
//   ORC-03  Non-null terminalTruthSnapshot → V2 resolver excludes session
//   ORC-04  ai.terminalStateLocked = true → V2 resolver excludes session
//   ORC-05  ai.terminalOutcome.publicationState set → V2 resolver excludes
//   ORC-06  Active phase_executions row → sweep excludes session
//   ORC-07  updatedAt changes between scan and claim → CAS rejects, 0 writes
//   ORC-08  Two concurrent sweepers → at most one terminal write per session
//   ORC-09  Canonical writer commits certified during sweep → CAS rejects,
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
    persistCanonicalOutcome: async () => ({ persisted: true }),
    ...overrides,
  };
}

// ─── ORC-01 — Baseline recovery ───────────────────────────────────────────────

describe("ORC-01 — Baseline recovery: eligible session is recovered canonically", () => {
  it("session with null publicationState + null terminalTruthSnapshot + no active phases → recovered", async () => {
    const candidate = makeCandidate({ id: 101 });

    let claimCallArgs: [number, Date, string] | null = null;
    let persistCallArgs: [number, string] | null = null;
    const deps = makeNoOpDeps({
      casClaimV2Session: async (id, observedUpdatedAt, reason) => {
        claimCallArgs = [id, observedUpdatedAt, reason];
        return true;
      },
      persistCanonicalOutcome: async (id, reason) => {
        persistCallArgs = [id, reason];
        return { persisted: true };
      },
    });

    const result = await runOrphanRecoverySweep([candidate], deps);

    expect(result.recovered).toBe(1);
    expect(result.casRejected).toBe(0);
    expect(result.activeWorkExcluded).toBe(0);
    expect(result.v2ResolverExcluded).toBe(0);
    expect(result.errored).toBe(0);
    expect(claimCallArgs).not.toBeNull();
    const [calledId, calledDate] = claimCallArgs!;
    expect(calledId).toBe(101);
    expect(calledDate).toEqual(candidate.updatedAt);
    expect(persistCallArgs?.[0]).toBe(101);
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
    const persistCanonical = vi.fn(async () => ({ persisted: true }));

    const result = await runOrphanRecoverySweep(
      [candidate],
      makeNoOpDeps({ persistCanonicalOutcome: persistCanonical }),
    );

    expect(result.v2ResolverExcluded).toBe(1);
    expect(result.recovered).toBe(0);
    expect(persistCanonical).not.toHaveBeenCalled();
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
    const persistCanonical = vi.fn(async () => ({ persisted: true }));

    const result = await runOrphanRecoverySweep([candidate], makeNoOpDeps({
      queryActivePhaseExecutions: async () => [{ sessionId: 300 }],
      persistCanonicalOutcome: persistCanonical,
    }));

    expect(result.activeWorkExcluded).toBe(1);
    expect(result.recovered).toBe(0);
    expect(persistCanonical).not.toHaveBeenCalled();
  });

  it("different session's active phase does not exclude the candidate", async () => {
    const candidate = makeCandidate({ id: 301 });

    const result = await runOrphanRecoverySweep([candidate], makeNoOpDeps({
      queryActivePhaseExecutions: async () => [{ sessionId: 999 }],
      persistCanonicalOutcome: async () => ({ persisted: true }),
    }));

    expect(result.activeWorkExcluded).toBe(0);
    expect(result.recovered).toBe(1);
  });
});

// ─── ORC-07 — Diagnostic CAS rejection ──────────────────────────────────────

describe("ORC-07 — updatedAt changes between scan and write: CAS rejects, no terminal write", () => {
  it("claim returns false (0 rows affected) → casRejected, not recovered", async () => {
    const candidate = makeCandidate({ id: 400 });
    const persistCanonical = vi.fn(async () => ({ persisted: true }));

    const result = await runOrphanRecoverySweep([candidate], makeNoOpDeps({
      casClaimV2Session: async () => false,
      persistCanonicalOutcome: persistCanonical,
    }));

    expect(result.casRejected).toBe(1);
    expect(result.recovered).toBe(0);
    expect(persistCanonical).not.toHaveBeenCalled();
  });

  it("observedUpdatedAt is always passed to the diagnostic CAS claim", async () => {
    const at = new Date("2026-06-01T12:00:00Z");
    const candidate = makeCandidate({ id: 401, updatedAt: at });
    const claim = vi.fn(async () => false);

    await runOrphanRecoverySweep([candidate], makeNoOpDeps({
      casClaimV2Session: claim,
    }));

    expect(claim.mock.calls[0][1]).toBe(at);
  });
});

// ─── ORC-08 — Two concurrent sweepers ───────────────────────────────────────

describe("ORC-08 — Two concurrent sweepers: at most one terminal write per session", () => {
  it("first sweeper claims row, second loses CAS → only 1 recovered total", async () => {
    const candidate = makeCandidate({ id: 500 });

    let callCount = 0;
    const racingClaim = vi.fn(async (): Promise<boolean> => {
      callCount++;
      return callCount === 1;
    });
    const persistCanonical = vi.fn(async () => ({ persisted: true }));

    const firstResult = await runOrphanRecoverySweep([candidate], makeNoOpDeps({
      casClaimV2Session: racingClaim,
      persistCanonicalOutcome: persistCanonical,
    }));

    const secondResult = await runOrphanRecoverySweep([candidate], makeNoOpDeps({
      casClaimV2Session: racingClaim,
      persistCanonicalOutcome: persistCanonical,
    }));

    expect(firstResult.recovered).toBe(1);
    expect(secondResult.recovered).toBe(0);
    expect(secondResult.casRejected).toBe(1);
    expect(racingClaim).toHaveBeenCalledTimes(2);
    expect(persistCanonical).toHaveBeenCalledTimes(1);
  });
});

// ─── ORC-09 — Canonical writer commits certified during V2 sweep ─────────────

describe("ORC-09 — Canonical writer commits certified mid-sweep: CAS fails, certified survives", () => {
  it("casClaimV2Session returns false (publication_state set between scan and write) → casRejected", async () => {
    const candidate = makeCandidate({ id: 600 });
    const persistCanonical = vi.fn(async () => ({ persisted: true }));

    const result = await runOrphanRecoverySweep([candidate], makeNoOpDeps({
      casClaimV2Session: async () => false,
      persistCanonicalOutcome: persistCanonical,
    }));

    expect(result.casRejected).toBe(1);
    expect(result.recovered).toBe(0);
    expect(persistCanonical).not.toHaveBeenCalled();
  });

  it("claim succeeds but canonical receipt is not confirmed → casRejected", async () => {
    const candidate = makeCandidate({ id: 601 });

    const result = await runOrphanRecoverySweep([candidate], makeNoOpDeps({
      casClaimV2Session: async () => true,
      persistCanonicalOutcome: async () => ({ persisted: false }),
    }));

    expect(result.casRejected).toBe(1);
    expect(result.recovered).toBe(0);
  });

  it("recovered when both CAS claim and canonical receipt succeed", async () => {
    const candidate = makeCandidate({ id: 602 });

    const result = await runOrphanRecoverySweep([candidate], makeNoOpDeps({
      casClaimV2Session: async () => true,
      persistCanonicalOutcome: async () => ({ persisted: true }),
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
      persistCanonicalOutcome: async () => ({ persisted: true }),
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
      persistCanonicalOutcome: async () => ({ persisted: true }),
    }));

    expect(queryCalls).toHaveLength(1);
    expect(queryCalls[0].sort((a, b) => a - b)).toEqual(ids);
  });
});

// ─── ORC-11 — markSessionFailedWithRetry ordering: session claim before phase exec ──

describe("ORC-11 — markSessionFailedWithRetry: session claim precedes phase-execution write", () => {
  it("canonical receipt confirmation comes before phaseExecutions UPDATE", () => {
    const code = readFileSync(resolve("server/storage.ts"), "utf-8");
    const start = code.indexOf("async markSessionFailedWithRetry(");
    const end = code.indexOf("async repairNullPublicationStates(", start);
    const block = code.slice(start, end);
    const canonicalWriteIdx = block.indexOf("persistNonDeliveryTerminalDecision({");
    const receiptGuardIdx = block.indexOf("isSuccessfulTerminalTruthWriteReceipt(receipt)");
    const phaseUpdateIdx = code.indexOf(
      ".update(phaseExecutions)",
      start,
    );
    expect(canonicalWriteIdx).toBeGreaterThan(0);
    expect(receiptGuardIdx).toBeGreaterThan(canonicalWriteIdx);
    expect(block).not.toContain(".update(sessions)");
    expect(phaseUpdateIdx).toBeGreaterThan(start + receiptGuardIdx);
  });

  it("when the diagnostic CAS claim loses, canonical persistence is never called", async () => {
    const candidate = makeCandidate({ id: 901 });
    const queryCalls: number[] = [];
    const persistCanonical = vi.fn(async () => ({ persisted: true }));

    const deps = makeNoOpDeps({
      queryActivePhaseExecutions: async (batchIds) => {
        queryCalls.push(...batchIds);
        return [];
      },
      casClaimV2Session: async () => false,
      persistCanonicalOutcome: persistCanonical,
    });

    const result = await runOrphanRecoverySweep([candidate], deps);

    expect(result.casRejected).toBe(1);
    expect(persistCanonical).not.toHaveBeenCalled();
    expect(queryCalls).toContain(901);
  });
});
