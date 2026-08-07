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
    refreshFinalizationLeaseOwned: vi.fn(async () => ({ refreshed: true, heartbeatAt: new Date().toISOString(), heartbeatSequence: 1 })),
    mergeRoutingDecisionTrace: vi.fn(async () => {}),
    getSession: vi.fn(async () => null),
    touchLastPhaseCompleted: vi.fn().mockResolvedValue(undefined),
    updateSessionPhaseRoute: vi.fn().mockResolvedValue(undefined),
  },
}));

import { persistTerminalOutcome } from "../../server/lib/runtime/terminal-outcome/persist-terminal-outcome";
import { reclaimStaleSessionFinalization } from "../../server/lib/runtime/terminal-outcome/finalization-watchdog";
import {
  normalizeSynthValidationStateTuple,
  isPublicationTupleContradictory,
} from "../../server/lib/runtime/terminal-outcome/publication-tuple-integrity";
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
    refreshFinalizationLeaseOwned: vi.fn(async () => ({ refreshed: true, heartbeatAt: new Date().toISOString(), heartbeatSequence: 1 })),
    mergeRoutingDecisionTrace: vi.fn(async () => {}),
    persistTerminalTruthAtomic: vi.fn(async () => {
      opts.onAtomicWrite?.();
    }),
    getSession: vi.fn(async () => null),
    createAuditLog: vi.fn(async () => {}),
  } as unknown as IStorage;
}

// Separate minimal storage mock for watchdog function tests.
function makeWatchdogStorage(opts: {
  reclaimResult: boolean;
  clearResult?: boolean;
}): IStorage {
  return {
    // getSession returns a nonterminal session with a finalization claim
    // and no finalizationLease → triggers the legacy reclaim path.
    getSession: vi.fn(async (id: number) => ({
      id,
      status: "in_progress",
      finalizationClaimedBy: "old-pid-claim",
      adaptiveIntelligence: {},
    })),
    createAuditLog: vi.fn(async () => ({})),
    reclaimStaleFinalization: vi.fn(async () => opts.reclaimResult),
    reclaimStaleFinalizationWithLease: vi.fn(async () => opts.reclaimResult),
    clearFinalizationClaim: vi.fn(async () => opts.clearResult ?? true),
    refreshFinalizationLeaseOwned: vi.fn(async () => ({ refreshed: true, heartbeatAt: new Date().toISOString(), heartbeatSequence: 1 })),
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

// ─── BUG-001 tuple integrity — persistTerminalTruthAtomic normalization ──────
//
// When publicationState is "withheld" or "failed", synthValidationState
// must NOT be "CERTIFIED" at the atomic write boundary. persistTerminalOutcome
// passes the outcome's validationResult → synthValidationState, but the storage
// layer (persistTerminalTruthAtomic) must normalize CERTIFIED → ADVISORY if the
// publication gate produces a contradictory withheld/failed state.
//
// These tests verify the normalization by inspecting what synthValidationState
// value reaches persistTerminalTruthAtomic after a round-trip through
// persistTerminalOutcome with a deliberately contradictory outcome.

// BUG-001 normalization is extracted as a pure function (publication-tuple-integrity.ts)
// so it can be unit-tested without a DB or the full persistTerminalOutcome pipeline.
// These tests verify the pure normalization logic directly. Integration of the function
// into DatabaseStorage.persistTerminalTruthAtomic is covered by the import in storage.ts.

describe("BUG-001 — normalizeSynthValidationStateTuple (pure function)", () => {
  it("normalizes CERTIFIED→ADVISORY when publicationState is withheld", () => {
    expect(normalizeSynthValidationStateTuple("withheld", "CERTIFIED")).toBe("ADVISORY");
  });

  it("normalizes CERTIFIED→ADVISORY when publicationState is failed", () => {
    expect(normalizeSynthValidationStateTuple("failed", "CERTIFIED")).toBe("ADVISORY");
  });

  it("does NOT normalize advisory+ADVISORY (consistent tuple)", () => {
    expect(normalizeSynthValidationStateTuple("advisory", "ADVISORY")).toBe("ADVISORY");
  });

  it("does NOT normalize certified+CERTIFIED (consistent tuple)", () => {
    expect(normalizeSynthValidationStateTuple("certified", "CERTIFIED")).toBe("CERTIFIED");
  });

  it("does NOT normalize withheld+ADVISORY (already correct for withheld)", () => {
    expect(normalizeSynthValidationStateTuple("withheld", "ADVISORY")).toBe("ADVISORY");
  });

  it("does NOT normalize advisory+CERTIFIED (advisory is not a blocking state)", () => {
    // advisory + CERTIFIED is a debatable tuple but not a hard contradiction:
    // advisory means partial output was released; certified is the upstream producer's
    // marker. The normalization only targets the blocked (withheld/failed) states.
    expect(normalizeSynthValidationStateTuple("advisory", "CERTIFIED")).toBe("CERTIFIED");
  });
});

describe("BUG-001 — isPublicationTupleContradictory (pure function)", () => {
  it("returns true for withheld + CERTIFIED", () => {
    expect(isPublicationTupleContradictory("withheld", "CERTIFIED")).toBe(true);
  });

  it("returns true for failed + CERTIFIED", () => {
    expect(isPublicationTupleContradictory("failed", "CERTIFIED")).toBe(true);
  });

  it("returns false for certified + CERTIFIED (consistent)", () => {
    expect(isPublicationTupleContradictory("certified", "CERTIFIED")).toBe(false);
  });

  it("returns false for advisory + ADVISORY (consistent)", () => {
    expect(isPublicationTupleContradictory("advisory", "ADVISORY")).toBe(false);
  });

  it("returns false for withheld + ADVISORY (already correct)", () => {
    expect(isPublicationTupleContradictory("withheld", "ADVISORY")).toBe(false);
  });
});

// ─── Watchdog: reclaimStaleSessionFinalization retains watchdog claim ────────
//
// BUG-006 architectural contract for the watchdog path (Task #2753 invariant):
//   · On successful reclaim, clearFinalizationClaim must NOT be called inside
//     reclaimStaleSessionFinalization. The watchdog holds the claim through
//     ensureCanonicalTerminalClosure. Only routes.ts finally block releases
//     it, owner-qualified via clearFinalizationClaim(sessionId, watchdogClaimId).
//   · On failed reclaim (no stale claim), clearFinalizationClaim must NOT be
//     called — there is nothing to clear.

describe("reclaimStaleSessionFinalization — retains watchdog ownership after successful reclaim", () => {
  it("returns the watchdog claim ID and does not clear it during reclaim", async () => {
    const storage = makeWatchdogStorage({ reclaimResult: true });

    const result = await reclaimStaleSessionFinalization(1, storage);

    expect(result.claimed).toBe(true);
    expect(result.watchdogClaimId).toMatch(/^watchdog_1_\d+$/);
    // Watchdog retains the claim — clearFinalizationClaim must NOT be called
    // inside reclaimStaleSessionFinalization. Release is the caller's responsibility.
    expect(storage.clearFinalizationClaim).not.toHaveBeenCalled();
  });

  it("does NOT call clearFinalizationClaim when reclaim returns false (no stale claim)", async () => {
    const storage = makeWatchdogStorage({ reclaimResult: false });

    const { claimed } = await reclaimStaleSessionFinalization(2, storage);

    expect(claimed).toBe(false);
    expect(storage.reclaimStaleFinalization).toHaveBeenCalledTimes(1);
    expect(storage.clearFinalizationClaim).not.toHaveBeenCalled();
  });

  it("returns claimed=true without creating an ownerless interval (clear is NOT called)", async () => {
    // Even if clearResult would be false (concurrent re-claim scenario), the
    // watchdog must not attempt to clear its own claim inside reclaim.
    // claimed=true + clear-not-called is the correct Task #2753 invariant.
    const storage = makeWatchdogStorage({ reclaimResult: true, clearResult: false });

    const result = await reclaimStaleSessionFinalization(3, storage);

    expect(result.claimed).toBe(true);
    expect(result.watchdogClaimId).toMatch(/^watchdog_3_\d+$/);
    // clearFinalizationClaim must not be called — the watchdog retains ownership.
    expect(storage.clearFinalizationClaim).not.toHaveBeenCalled();
  });
});

// ─── BUG-006: production hard-fail for missing migration column ───────────────
//
// When NODE_ENV=production and tryClaimFinalization throws a "column does not
// exist" PostgreSQL error (migration 0076 not yet applied), persistTerminalOutcome
// must rethrow — not soft-swallow — so the operator is paged rather than the
// claim gate being silently bypassed in production.
//
// In dev/test (NODE_ENV != "production") the soft-swallow is preserved so
// partial mocks and not-yet-migrated local DBs don't break test runs.

describe("BUG-006 — production hard-fail on missing migration column", () => {
  it("rethrows column-does-not-exist in production", async () => {
    const claimError = new Error(
      `ERROR: column "finalization_claimed_at" does not exist`,
    );
    const storage = makeStorage({
      tryClaimResult: false,
    });
    (storage.tryClaimFinalization as ReturnType<typeof vi.fn>).mockRejectedValueOnce(claimError);

    process.env.NODE_ENV = "production";

    await expect(
      persistTerminalOutcome(storage, baseOutcome()),
    ).rejects.toThrow(/migration 0076.*has not been applied/i);
  });

  it("soft-swallows column-does-not-exist in dev (NODE_ENV=development)", async () => {
    const claimError = new Error(
      `ERROR: column "finalization_claimed_at" does not exist`,
    );
    let atomicWriteCalled = false;
    const storage = makeStorage({
      tryClaimResult: true,
      onAtomicWrite: () => { atomicWriteCalled = true; },
    });
    (storage.tryClaimFinalization as ReturnType<typeof vi.fn>).mockRejectedValueOnce(claimError);

    process.env.NODE_ENV = "development";

    const result = await persistTerminalOutcome(storage, baseOutcome());

    // The claim error is swallowed; the atomic write still proceeds.
    expect(atomicWriteCalled).toBe(true);
    expect((result as { skipped?: boolean }).skipped).not.toBe(true);
  });

  it("soft-swallows column-does-not-exist in test (NODE_ENV=test)", async () => {
    const claimError = new Error(
      `ERROR: column "finalization_claimed_at" does not exist`,
    );
    let atomicWriteCalled = false;
    const storage = makeStorage({
      tryClaimResult: true,
      onAtomicWrite: () => { atomicWriteCalled = true; },
    });
    (storage.tryClaimFinalization as ReturnType<typeof vi.fn>).mockRejectedValueOnce(claimError);

    // NODE_ENV is already "test" from beforeEach; set explicitly for clarity.
    process.env.NODE_ENV = "test";

    const result = await persistTerminalOutcome(storage, baseOutcome());

    expect(atomicWriteCalled).toBe(true);
    expect((result as { skipped?: boolean }).skipped).not.toBe(true);
  });

  it("still rethrows non-migration errors in any environment", async () => {
    const dbError = new Error("FATAL: connection reset");
    const storage = makeStorage({ tryClaimResult: false });
    (storage.tryClaimFinalization as ReturnType<typeof vi.fn>).mockRejectedValueOnce(dbError);

    process.env.NODE_ENV = "test";

    await expect(
      persistTerminalOutcome(storage, baseOutcome()),
    ).rejects.toThrow("FATAL: connection reset");
  });
});

// ─── BUG-008: provenance fields written atomically inside persistTerminalTruthAtomic ─
//
// All 6 provenance fields must be included in the SINGLE persistTerminalTruthAtomic
// payload rather than in a deferred second UPDATE. This test verifies that:
//  (a) persistTerminalTruthAtomic is called exactly once (no deferred second call),
//  (b) the payload contains all 6 provenance fields.
//
// Provenance values come from session.adaptiveIntelligence (the _preWriteAi
// snapshot). We arrange getSession to return a session whose adaptiveIntelligence
// contains known values for the 6 fields, then assert they appear in the
// persistTerminalTruthAtomic payload.

describe("BUG-008 — provenance fields written atomically in persistTerminalTruthAtomic", () => {
  it("includes all 6 provenance fields in the single persistTerminalTruthAtomic call", async () => {
    const capturedPayloads: unknown[] = [];
    const storage = makeStorage({
      tryClaimResult: true,
      onAtomicWrite: () => {},
    });
    (storage.persistTerminalTruthAtomic as ReturnType<typeof vi.fn>).mockImplementation(
      async (payload: unknown) => { capturedPayloads.push(payload); },
    );

    // Arrange getSession to return adaptiveIntelligence with known provenance values.
    (storage.getSession as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
      status: "running",
      publicationState: null,
      adaptiveIntelligence: {
        synthesisRoute: "decision_override",
        recommendationDirection: "launch",
        recommendationStrength: "high",
        recommendationPosition: "strongly_affirm",
        advisoryRecoveryTriggered: true,
        publicationRecoveryTriggered: null,
      },
    });

    await persistTerminalOutcome(storage, baseOutcome());

    // Single atomic write only — no deferred second call.
    expect(storage.persistTerminalTruthAtomic).toHaveBeenCalledTimes(1);

    const payload = capturedPayloads[0] as Record<string, unknown>;
    expect(payload.synthesisRoute).toBe("decision_override");
    expect(payload.recommendationDirection).toBe("launch");
    expect(payload.recommendationStrength).toBe("high");
    expect(payload.recommendationPosition).toBe("strongly_affirm");
    expect(payload.advisoryRecoveryTriggered).toBe(true);
    expect(payload.publicationRecoveryTriggered).toBeNull();
  });

  it("passes null for provenance fields when adaptiveIntelligence has none", async () => {
    const capturedPayloads: unknown[] = [];
    const storage = makeStorage({
      tryClaimResult: true,
      onAtomicWrite: () => {},
    });
    (storage.persistTerminalTruthAtomic as ReturnType<typeof vi.fn>).mockImplementation(
      async (payload: unknown) => { capturedPayloads.push(payload); },
    );
    // getSession returns null → _preWriteAi = {} → all 6 fields become null.
    (storage.getSession as ReturnType<typeof vi.fn>).mockResolvedValueOnce(null);

    await persistTerminalOutcome(storage, baseOutcome());

    expect(storage.persistTerminalTruthAtomic).toHaveBeenCalledTimes(1);
    const payload = capturedPayloads[0] as Record<string, unknown>;
    expect(payload.synthesisRoute).toBeNull();
    expect(payload.recommendationDirection).toBeNull();
    expect(payload.recommendationStrength).toBeNull();
    expect(payload.recommendationPosition).toBeNull();
    expect(payload.advisoryRecoveryTriggered).toBeNull();
    expect(payload.publicationRecoveryTriggered).toBeNull();
  });
});
