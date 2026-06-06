// ═══════════════════════════════════════════════════════════════════════════
// BUG-006 — Finalization claim gate (claim-or-skip)
//
// Integration tests that verify the PRODUCTION BEHAVIOUR of the finalization
// claim gate inside persistTerminalOutcome.
//
// Protocol: claim-or-skip only.
//   · tryClaimFinalization succeeds (common path) → proceed to atomic write.
//   · tryClaimFinalization denied → skip immediately (return skipped:true).
//
// Stale-claim reclaim is NOT performed inside persistTerminalOutcome.
// That responsibility belongs exclusively to the watchdog
// (finalization-watchdog.ts / reclaimStaleSessionFinalization).
//
// Key invariants:
//   · reclaimStaleFinalization is NEVER called from persistTerminalOutcome
//     regardless of the tryClaimFinalization outcome.
//   · persistTerminalTruthAtomic is NEVER called when the session is skipped.
//   · A terminal-session guard in tryClaimFinalization prevents overwriting
//     already-completed sessions (the DB predicate excludes terminal status).
// ═══════════════════════════════════════════════════════════════════════════

import { beforeEach, describe, expect, it, vi } from "vitest";

// Transitive imports of persist-terminal-outcome pull in modules that import
// the storage singleton — mock it so the module system does not try to connect
// to a real database during unit test execution.
vi.mock("../../server/storage", () => ({
  storage: {
    tryClaimFinalization: vi.fn(async () => true),
    reclaimStaleFinalization: vi.fn(async () => false),
    clearFinalizationClaim: vi.fn(async () => true),
    getSession: vi.fn(async () => null),
  },
}));

import { persistTerminalOutcome } from "../../server/lib/runtime/terminal-outcome/persist-terminal-outcome";
import { reclaimStaleSessionFinalization } from "../../server/lib/runtime/terminal-outcome/finalization-watchdog";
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
  clearResult?: boolean;
  onAtomicWrite?: () => void;
}): IStorage {
  return {
    tryClaimFinalization: vi.fn(async () => opts.tryClaimResult),
    reclaimStaleFinalization: vi.fn(async () => opts.reclaimResult ?? false),
    clearFinalizationClaim: vi.fn(async () => opts.clearResult ?? true),
    persistTerminalTruthAtomic: vi.fn(async () => {
      opts.onAtomicWrite?.();
    }),
    getSession: vi.fn(async () => null),
  } as unknown as IStorage;
}

// Separate minimal storage mock for watchdog function tests.
function makeWatchdogStorage(opts: {
  reclaimResult: boolean;
  clearResult?: boolean;
}): IStorage {
  return {
    reclaimStaleFinalization: vi.fn(async () => opts.reclaimResult),
    clearFinalizationClaim: vi.fn(async () => opts.clearResult ?? true),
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

// ─── Claim granted: unclaimed session ────────────────────────────────────

describe("claim-or-skip — tryClaimFinalization succeeds (unclaimed session)", () => {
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
    expect(storage.tryClaimFinalization).toHaveBeenCalledWith(
      42,
      expect.stringContaining("persistTerminalOutcome:"),
    );
  });

  it("never calls reclaimStaleFinalization — stale reclaim is watchdog-only", async () => {
    // BUG-006: reclaimStaleFinalization must NEVER be called from persistTerminalOutcome,
    // regardless of the tryClaimFinalization outcome. Stale reclaim is watchdog-scoped.
    const storage = makeStorage({ tryClaimResult: true });

    await persistTerminalOutcome(storage, baseOutcome());

    expect(storage.reclaimStaleFinalization).not.toHaveBeenCalled();
  });
});

// ─── Claim denied: another writer / terminal session ─────────────────────

describe("claim-or-skip — tryClaimFinalization denied", () => {
  it("skips immediately without calling persistTerminalTruthAtomic when claim is denied", async () => {
    // Another active writer holds the claim (or the session is already terminal).
    // persistTerminalOutcome must skip cleanly — no atomic write, no stale reclaim.
    let atomicWriteCalled = false;
    const storage = makeStorage({
      tryClaimResult: false,
      onAtomicWrite: () => { atomicWriteCalled = true; },
    });

    const result = await persistTerminalOutcome(storage, baseOutcome());

    expect((result as { skipped?: boolean }).skipped).toBe(true);
    expect((result as { sessionId: number }).sessionId).toBe(42);
    expect(atomicWriteCalled).toBe(false);
    expect(storage.persistTerminalTruthAtomic).not.toHaveBeenCalled();
    expect(storage.tryClaimFinalization).toHaveBeenCalledTimes(1);
  });

  it("never calls reclaimStaleFinalization even when claim is denied — watchdog-only contract", async () => {
    // BUG-006 architectural contract: stale-claim reclaim lives exclusively in the
    // watchdog path. persistTerminalOutcome must never call reclaimStaleFinalization
    // even when tryClaimFinalization returns false.
    const storage = makeStorage({ tryClaimResult: false });

    await persistTerminalOutcome(storage, baseOutcome());

    expect(storage.reclaimStaleFinalization).not.toHaveBeenCalled();
  });

  it("skips when session is already terminal (terminal guard via claim denial)", async () => {
    // When a session is already terminal, the DB-level predicate in
    // tryClaimFinalization returns false (the UPDATE WHERE clause excludes
    // terminal statuses). The finalization path must skip cleanly.
    let atomicWriteCalled = false;
    const storage = makeStorage({
      tryClaimResult: false,
      onAtomicWrite: () => { atomicWriteCalled = true; },
    });

    const result = await persistTerminalOutcome(
      storage,
      baseOutcome({ sessionId: 99 }),
    );

    expect((result as { skipped?: boolean }).skipped).toBe(true);
    expect(atomicWriteCalled).toBe(false);
    expect(storage.persistTerminalTruthAtomic).not.toHaveBeenCalled();
    expect(storage.reclaimStaleFinalization).not.toHaveBeenCalled();
  });
});

// ─── Watchdog: reclaimStaleSessionFinalization calls clearFinalizationClaim ──
//
// BUG-006 architectural contract for the watchdog path:
//   · On successful reclaim, clearFinalizationClaim must be called with the
//     watchdog's own claimId so persistTerminalOutcome can re-claim via
//     tryClaimFinalization (which requires finalization_claimed_at IS NULL).
//   · On failed reclaim (no stale claim), clearFinalizationClaim must NOT be
//     called — there is nothing to clear.

describe("reclaimStaleSessionFinalization — clears claim after successful reclaim", () => {
  it("calls clearFinalizationClaim with watchdogClaimId after a successful reclaim", async () => {
    const storage = makeWatchdogStorage({ reclaimResult: true });

    const { claimed } = await reclaimStaleSessionFinalization(1, storage);

    expect(claimed).toBe(true);
    expect(storage.reclaimStaleFinalization).toHaveBeenCalledTimes(1);
    expect(storage.clearFinalizationClaim).toHaveBeenCalledTimes(1);
    // The claimId passed to clear must match the one used for reclaim.
    const reclaimArg = (storage.reclaimStaleFinalization as ReturnType<typeof vi.fn>).mock.calls[0][1] as string;
    const clearArg = (storage.clearFinalizationClaim as ReturnType<typeof vi.fn>).mock.calls[0][1] as string;
    expect(clearArg).toBe(reclaimArg);
    expect(clearArg).toMatch(/^watchdog_1_/);
  });

  it("does NOT call clearFinalizationClaim when reclaim returns false (no stale claim)", async () => {
    const storage = makeWatchdogStorage({ reclaimResult: false });

    const { claimed } = await reclaimStaleSessionFinalization(2, storage);

    expect(claimed).toBe(false);
    expect(storage.reclaimStaleFinalization).toHaveBeenCalledTimes(1);
    expect(storage.clearFinalizationClaim).not.toHaveBeenCalled();
  });

  it("returns claimed:true even when clearFinalizationClaim fails (soft fault)", async () => {
    // clearFinalizationClaim returning false (concurrent re-claim) must not
    // crash the watchdog — reclaimStaleSessionFinalization catches it.
    const storage = makeWatchdogStorage({ reclaimResult: true, clearResult: false });

    const { claimed } = await reclaimStaleSessionFinalization(3, storage);

    expect(claimed).toBe(true); // reclaim itself succeeded
    expect(storage.clearFinalizationClaim).toHaveBeenCalledTimes(1);
  });
});
