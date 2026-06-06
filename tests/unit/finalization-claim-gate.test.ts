// ═══════════════════════════════════════════════════════════════════════════
// BUG-006 — Finalization claim gate (two-stage: claim-or-reclaim-if-stale-or-skip)
//
// Integration tests that verify the PRODUCTION BEHAVIOUR of the finalization
// claim gate inside persistTerminalOutcome:
//
//   Stage 1 — tryClaimFinalization: normal path; unclaimed session.
//   Stage 2 — reclaimStaleFinalization: only reached when Stage 1 fails.
//     · If the existing claim is STALE → reclaim + proceed.
//     · If the existing claim is FRESH → skip (active writer owns it).
//
// Additional invariants tested:
//   · reclaimStaleFinalization is NEVER called when Stage 1 succeeds.
//   · persistTerminalTruthAtomic is NEVER called when the session is skipped.
//   · A terminal-session guard in reclaimStaleFinalization prevents overwriting
//     already-completed sessions.
// ═══════════════════════════════════════════════════════════════════════════

import { beforeEach, describe, expect, it, vi } from "vitest";

// Transitive imports of persist-terminal-outcome pull in modules that import
// the storage singleton — mock it so the module system does not try to connect
// to a real database during unit test execution.
vi.mock("../../server/storage", () => ({
  storage: {
    tryClaimFinalization: vi.fn(async () => true),
    reclaimStaleFinalization: vi.fn(async () => false),
    getSession: vi.fn(async () => null),
  },
}));

import { persistTerminalOutcome } from "../../server/lib/runtime/terminal-outcome/persist-terminal-outcome";
import type { IStorage } from "../../server/storage";
import type { TerminalOutcome } from "@shared/terminal-outcome";
import type { TruthIntegrityMetadata } from "@shared/truth-integrity";

// ─── Fixture helpers ──────────────────────────────────────────────────────

function metadata(overrides: Partial<TruthIntegrityMetadata> = {}): TruthIntegrityMetadata {
  return {
    chosenSource: "synth",
    candidateCount: 1,
    consensusScore: 1,
    agreementType: "strong",
    coherenceScore: 1,
    contradictionCount: 0,
    confidenceAdjusted: false,
    fallbackUsed: false,
    withheld: false,
    repairDriftRejected: false,
    synthOutputClass: "real",
    publicFallback: {
      source: "synthesized_output",
      chosenLen: 100,
      synth: { ok: true, reason: null, trigger: null, len: 100 },
      advisoryRecovery: null,
    },
    withholdReasonCode: null,
    ...overrides,
  };
}

// Minimum valid certified TerminalOutcome fixture — finalAnswer is ≥750 chars
// to satisfy the CERTIFIED_OUTPUT_COLLAPSE floor enforced by persistTerminalOutcome.
const LONG_ANSWER =
  "Decision: launch in Q3. The primary risk is customer concentration above 35%, " +
  "which creates revenue dependency on a single cohort. Recommended action: diversify " +
  "the pipeline by month two with a Tier-2 prospect cadence targeting at least three " +
  "new accounts. This analysis is grounded in the constraint that burn rate exceeds " +
  "projected inflow for Q4 if concentration does not decrease. Start today by " +
  "scheduling the first pipeline review with the sales lead. " +
  "Secondary consideration: the regulatory environment in two of the three target " +
  "regions is shifting in ways that favour early movers. A Q3 launch positions the " +
  "company ahead of the compliance window and creates a 6-month advantage over " +
  "competitors who wait. Resource allocation for this initiative should be ring-fenced " +
  "at the board level to prevent mid-cycle reprioritisation from collapsing the timeline.";

function baseOutcome(overrides: Partial<TerminalOutcome> = {}): TerminalOutcome {
  return {
    schemaVersion: "v2",
    sessionId: 42,
    status: "completed",
    publicationState: "certified",
    publicationReasonCode: "CERTIFIED",
    sourceAnswerType: "substantive_answer",
    finalAnswer: LONG_ANSWER,
    standardOutput: null,
    protocolOutput: null,
    userVisibleTitle: "Verified analysis",
    userVisibleSummary: "This answer passed all release checks.",
    confidencePosture: "high_confidence",
    validationResult: "CERTIFIED",
    advisoryCauses: [],
    withheldCauses: [],
    failureCause: null,
    integrityScore: null,
    routePhaseCount: null,
    phasesCompleted: null,
    proofHash: null,
    debugTraceId: "trace-claim-gate-test",
    completedAt: "2026-01-01T00:00:00.000Z",
    truthIntegrityMetadata: metadata(),
    suppressedCandidates: null,
    hasBypassBug: false,
    ...overrides,
  };
}

// Build a storage mock that ONLY wires the claim gate methods plus
// persistTerminalTruthAtomic. getSession failures are swallowed silently,
// so an absent implementation is safe.
function makeStorage(opts: {
  tryClaimResult: boolean;
  reclaimResult?: boolean;
  onAtomicWrite?: () => void;
}): IStorage {
  return {
    tryClaimFinalization: vi.fn(async () => opts.tryClaimResult),
    reclaimStaleFinalization: vi.fn(async () => opts.reclaimResult ?? false),
    persistTerminalTruthAtomic: vi.fn(async () => {
      opts.onAtomicWrite?.();
    }),
    getSession: vi.fn(async () => null),
  } as unknown as IStorage;
}

// ─── Setup ───────────────────────────────────────────────────────────────

const ORIGINAL_NODE_ENV = process.env.NODE_ENV;
const ORIGINAL_FLAG = process.env.TERMINAL_OUTCOME_V2;

beforeEach(() => {
  process.env.TERMINAL_OUTCOME_V2 = "1";
  process.env.NODE_ENV = "test";
  vi.clearAllMocks();
});

afterEach(() => {
  process.env.NODE_ENV = ORIGINAL_NODE_ENV;
  process.env.TERMINAL_OUTCOME_V2 = ORIGINAL_FLAG;
});

// ─── Stage 1: unclaimed session ──────────────────────────────────────────

describe("Stage 1 — tryClaimFinalization succeeds (unclaimed session)", () => {
  it("proceeds to persistTerminalTruthAtomic when tryClaimFinalization returns true", async () => {
    let atomicWriteCalled = false;
    const storage = makeStorage({
      tryClaimResult: true,
      onAtomicWrite: () => { atomicWriteCalled = true; },
    });

    const result = await persistTerminalOutcome(storage, baseOutcome());

    expect(atomicWriteCalled).toBe(true);
    expect((result as { skipped?: boolean }).skipped).not.toBe(true);
    expect(storage.tryClaimFinalization).toHaveBeenCalledTimes(1);
    expect(storage.tryClaimFinalization).toHaveBeenCalledWith(42, expect.stringContaining("persistTerminalOutcome:"));
  });

  it("never calls reclaimStaleFinalization when Stage 1 succeeds", async () => {
    const storage = makeStorage({ tryClaimResult: true });

    await persistTerminalOutcome(storage, baseOutcome());

    expect(storage.reclaimStaleFinalization).not.toHaveBeenCalled();
  });
});

// ─── Stage 2: existing claim present ─────────────────────────────────────

describe("Stage 2 — tryClaimFinalization fails, reclaimStaleFinalization attempted", () => {
  it("reclaims and proceeds when existing claim is stale (reclaimStaleFinalization → true)", async () => {
    let atomicWriteCalled = false;
    const storage = makeStorage({
      tryClaimResult: false,        // Stage 1 denied
      reclaimResult: true,          // Stage 2: stale — reclaimed
      onAtomicWrite: () => { atomicWriteCalled = true; },
    });

    const result = await persistTerminalOutcome(storage, baseOutcome());

    // Proceeds to atomic write after stale reclaim
    expect(atomicWriteCalled).toBe(true);
    expect((result as { skipped?: boolean }).skipped).not.toBe(true);

    // Both gate methods called in sequence
    expect(storage.tryClaimFinalization).toHaveBeenCalledTimes(1);
    expect(storage.reclaimStaleFinalization).toHaveBeenCalledTimes(1);
    expect(storage.reclaimStaleFinalization).toHaveBeenCalledWith(
      42,
      expect.stringContaining("persistTerminalOutcome:"),
      expect.any(Number),
    );
  });

  it("skips and does NOT call persistTerminalTruthAtomic when claim is fresh (reclaimStaleFinalization → false)", async () => {
    let atomicWriteCalled = false;
    const storage = makeStorage({
      tryClaimResult: false,        // Stage 1 denied
      reclaimResult: false,         // Stage 2: not stale — active writer
      onAtomicWrite: () => { atomicWriteCalled = true; },
    });

    const result = await persistTerminalOutcome(storage, baseOutcome());

    // Skip — another active writer owns finalization
    expect((result as { skipped?: boolean }).skipped).toBe(true);
    expect((result as { sessionId: number }).sessionId).toBe(42);

    // Atomic write must never be reached
    expect(atomicWriteCalled).toBe(false);
    expect(storage.persistTerminalTruthAtomic).not.toHaveBeenCalled();

    // Both gate methods still called
    expect(storage.tryClaimFinalization).toHaveBeenCalledTimes(1);
    expect(storage.reclaimStaleFinalization).toHaveBeenCalledTimes(1);
  });
});

// ─── Terminal-session guard ───────────────────────────────────────────────

describe("Terminal-session guard — completed session cannot be re-finalized", () => {
  it("skips without atomic write when both claim and reclaim are denied (simulates terminal guard)", async () => {
    // When a session is already in a terminal state, the DB-level predicate in
    // both tryClaimFinalization and reclaimStaleFinalization returns false (the
    // UPDATE WHERE clause excludes terminal statuses). The finalization path
    // must skip cleanly rather than writing.
    let atomicWriteCalled = false;
    const storage = makeStorage({
      tryClaimResult: false,        // terminal → cannot claim
      reclaimResult: false,         // terminal → cannot reclaim
      onAtomicWrite: () => { atomicWriteCalled = true; },
    });

    const result = await persistTerminalOutcome(
      storage,
      // Outcome reports completed but the DB already has the terminal state locked.
      baseOutcome({ sessionId: 99 }),
    );

    expect((result as { skipped?: boolean }).skipped).toBe(true);
    expect(atomicWriteCalled).toBe(false);
    expect(storage.persistTerminalTruthAtomic).not.toHaveBeenCalled();
  });
});

// ─── Stale-claim timeout is sourced from env ─────────────────────────────

describe("stale-claim timeout env var", () => {
  it("passes FINALIZATION_STALE_CLAIM_TIMEOUT_MS value to reclaimStaleFinalization", async () => {
    process.env.FINALIZATION_STALE_CLAIM_TIMEOUT_MS = "30000";
    const storage = makeStorage({ tryClaimResult: false, reclaimResult: false });

    try {
      await persistTerminalOutcome(storage, baseOutcome());
      expect(storage.reclaimStaleFinalization).toHaveBeenCalledWith(
        42,
        expect.any(String),
        30000,
      );
    } finally {
      delete process.env.FINALIZATION_STALE_CLAIM_TIMEOUT_MS;
    }
  });

  it("falls back to 600000 ms default when env var is absent", async () => {
    delete process.env.FINALIZATION_STALE_CLAIM_TIMEOUT_MS;
    const storage = makeStorage({ tryClaimResult: false, reclaimResult: false });

    await persistTerminalOutcome(storage, baseOutcome());

    expect(storage.reclaimStaleFinalization).toHaveBeenCalledWith(
      42,
      expect.any(String),
      600000,
    );
  });
});
