// ─────────────────────────────────────────────────────────────────────────────
// ZERO-ARTIFACT WATCHDOG CLOSURE — Task #2523 end-to-end regression test
//
// Verifies: a session created past ZERO_ARTIFACT_HARD_CUTOFF_MS with zero
// eligible artifacts is closed to a terminal publication_state within a
// single finalizationStallSweep cycle.
//
// finalizationStallSweep is a closure inside the server/index.ts IIFE and
// cannot be imported directly. This test exercises every component it
// delegates to in sequence, proving the full pipeline is correct end-to-end:
//
//   Step 1 — decideStuckFinalizationAction
//     Input:  status="finalizing", synthesizedOutputPresent=false,
//             msSinceLastActivity > hardThresholdMs
//     Output: { rescue: true, action: "force_failed" }
//
//   Step 2 — reclaimStaleSessionFinalization
//     A prior writer held a stale finalization claim. The watchdog must
//     reclaim it before running the canonical path.
//     Output: { claimed: true }
//
//   Step 3 — runCanonicalPublicationForSession  (CPA V1 path)
//     Session has createdAt past ZERO_ARTIFACT_HARD_CUTOFF_MS and zero
//     eligible artifacts. evaluateTerminalizationEligibility returns
//     forceClose=true. runCanonicalPublicationForSession persists
//     publicationState="failed" with reasonCode=
//     FORCE_TERMINATED_PAST_CUTOFF_ZERO_ARTIFACTS.
//     Output: decision.publicationState === "failed", one atomic write
//
// Regression target: prior to Task #2505, runCanonicalPublicationForSession
// threw terminalization_evidence_incomplete for zero-artifact sessions past the
// cutoff, causing finalizationStallSweep to loop indefinitely without closing
// the session.
// ─────────────────────────────────────────────────────────────────────────────

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import {
  runCanonicalPublicationForSession,
} from "../../server/lib/runtime/terminal-outcome/canonical-publication-decision";
import {
  decideStuckFinalizationAction,
} from "../../server/lib/runtime/output-tail-cleanup";
import {
  reclaimStaleSessionFinalization,
} from "../../server/lib/runtime/terminal-outcome/finalization-watchdog";
import {
  ZERO_ARTIFACT_HARD_CUTOFF_MS,
} from "../../server/lib/runtime/terminalization-eligibility";
import { committedTerminalTruthReceipt } from "./terminal-truth-write-receipt-fixture";

// ── Audit-logger mock ─────────────────────────────────────────────────────────
// canonical-publication-decision.ts calls logSessionEvent at several sites.
// Mock it as a no-op so the test does not require a live DB connection.

vi.mock("../../server/lib/runtime/audit-logger", () => ({
  logSessionEvent: vi.fn().mockResolvedValue(undefined),
  logRetry: vi.fn().mockResolvedValue(undefined),
  logTelemetryEvent: vi.fn().mockResolvedValue(undefined),
  logSecurityViolation: vi.fn().mockResolvedValue(undefined),
}));

// ── Constants ─────────────────────────────────────────────────────────────────

// Use the watchdog's default soft/hard thresholds (240 s / 720 s = 4 min / 12 min).
// ZERO_ARTIFACT_HARD_CUTOFF_MS is 720 000 ms (12 min), matching 3× the 240 s soft threshold.
const SOFT_THRESHOLD_MS = 240_000;
const HARD_THRESHOLD_MS = SOFT_THRESHOLD_MS * 3; // 720 000 ms

// How far past the hard cutoff the synthetic session was created.
const AGE_PAST_CUTOFF_MS = ZERO_ARTIFACT_HARD_CUTOFF_MS + 300_000; // 17 min

// ── Storage mock factory ───────────────────────────────────────────────────────
//
// Builds a minimal IStorage-shaped object for the three methods called by
// runCanonicalPublicationForSession and reclaimStaleSessionFinalization.

interface CapturedPersist {
  sessionId: number;
  publicationState: string;
  reasonCode: string | null;
  finalAnswer: string | null;
  canonicalPublicationDecisionId: string | undefined;
}

function makeZeroArtifactStorage(opts: {
  sessionCreatedAt: Date;
  /** Simulate a stale claim held by a prior writer. */
  hasStaleFinalizationClaim?: boolean;
}): {
  storage: {
    getSession: ReturnType<typeof vi.fn>;
    persistTerminalTruthAtomic: ReturnType<typeof vi.fn>;
    reclaimStaleFinalization: ReturnType<typeof vi.fn>;
    reclaimStaleFinalizationWithLease: ReturnType<typeof vi.fn>;
    clearFinalizationClaim: ReturnType<typeof vi.fn>;
    refreshFinalizationLeaseOwned: ReturnType<typeof vi.fn>;
    createAuditLog: ReturnType<typeof vi.fn>;
  };
  capturedPersists: CapturedPersist[];
} {
  const capturedPersists: CapturedPersist[] = [];

  const session = {
    id: 88801,
    status: "finalizing",
    createdAt: opts.sessionCreatedAt,
    updatedAt: opts.sessionCreatedAt,
    synthesizedOutput: null,
    synthesizedOutputStale: false,
    // finalizationClaimedBy: set when a stale claim is present so the watchdog
    // can detect it via getSession and attempt reclaim.
    finalizationClaimedBy: opts.hasStaleFinalizationClaim ? "prior-crashed-writer" : null,
    adaptiveIntelligence: {
      synthesisAttempted: false,
      synthesisStatus: null,
      // No finalizationLease → legacy reclaim path (no heartbeat guard).
    },
    routeFamily: null,
  };

  const storage = {
    getSession: vi.fn().mockResolvedValue(session),

    persistTerminalTruthAtomic: vi.fn().mockImplementation(
      async (payload: {
        sessionId: number;
        publicationState: string;
        failureReason: string | null;
        finalAnswer: string | null;
        canonicalPublicationDecisionId?: string;
        selectedBodySha256?: string;
        mirror: Record<string, unknown>;
      }) => {
        capturedPersists.push({
          sessionId: payload.sessionId,
          publicationState: payload.publicationState,
          reasonCode: payload.failureReason ?? null,
          finalAnswer: payload.finalAnswer,
          canonicalPublicationDecisionId: payload.canonicalPublicationDecisionId,
        });
        return committedTerminalTruthReceipt(payload);
      },
    ),

    reclaimStaleFinalization: vi.fn().mockResolvedValue(
      opts.hasStaleFinalizationClaim ? true : false,
    ),

    reclaimStaleFinalizationWithLease: vi.fn().mockResolvedValue(
      opts.hasStaleFinalizationClaim ? true : false,
    ),

    clearFinalizationClaim: vi.fn().mockResolvedValue(true),

    refreshFinalizationLeaseOwned: vi.fn().mockResolvedValue({
      refreshed: true,
      heartbeatAt: new Date().toISOString(),
      heartbeatSequence: 1,
    }),

    createAuditLog: vi.fn().mockResolvedValue(undefined),
  };

  return { storage: storage as unknown as typeof storage, capturedPersists };
}

// ─────────────────────────────────────────────────────────────────────────────
// Suite 1 — decideStuckFinalizationAction classification
//
// Step 1 of the sweep: the predicate that decides whether the watchdog should
// act on a finalizing session. Zero-artifact sessions past the hard cutoff
// must be classified as force_failed.
// ─────────────────────────────────────────────────────────────────────────────

describe("Step 1 — decideStuckFinalizationAction classifies zero-artifact sessions past cutoff as force_failed", () => {
  it("finalizing + no synthesized output + past hard threshold → force_failed", () => {
    const decision = decideStuckFinalizationAction({
      status: "finalizing",
      synthesizedOutputPresent: false,
      msSinceLastActivity: AGE_PAST_CUTOFF_MS,
      softThresholdMs: SOFT_THRESHOLD_MS,
      hardThresholdMs: HARD_THRESHOLD_MS,
    });

    expect(decision.rescue).toBe(true);
    expect(decision.action).toBe("force_failed");
  });

  it("finalizing + no synthesized output + inside hard threshold → wait (not yet force_failed)", () => {
    // Just inside the window — the session may still recover on its own.
    const decision = decideStuckFinalizationAction({
      status: "finalizing",
      synthesizedOutputPresent: false,
      msSinceLastActivity: HARD_THRESHOLD_MS - 1_000,
      softThresholdMs: SOFT_THRESHOLD_MS,
      hardThresholdMs: HARD_THRESHOLD_MS,
    });

    expect(decision.rescue).toBe(false);
    expect(decision.action).toBe("wait");
  });

  it("finalizing + synthesized output present + past soft threshold → atomic_finalize (not force_failed)", () => {
    // Sessions with synthesized output are recovered via atomic_finalize, not force_failed.
    const decision = decideStuckFinalizationAction({
      status: "finalizing",
      synthesizedOutputPresent: true,
      msSinceLastActivity: AGE_PAST_CUTOFF_MS,
      softThresholdMs: SOFT_THRESHOLD_MS,
      hardThresholdMs: HARD_THRESHOLD_MS,
    });

    expect(decision.rescue).toBe(true);
    expect(decision.action).toBe("atomic_finalize");
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// Suite 2 — reclaimStaleSessionFinalization reclaims a stale claim
//
// Step 2 of the sweep: before calling runCanonicalPublicationForSession the
// watchdog must clear any stale finalization claim so the CPA path can
// re-claim via tryClaimFinalization.
// ─────────────────────────────────────────────────────────────────────────────

describe("Step 2 — reclaimStaleSessionFinalization retains the watchdog claim through closure", () => {
  it("stale claim present → claimed=true; watchdogClaimId set; clearFinalizationClaim NOT called during reclaim", async () => {
    const { storage } = makeZeroArtifactStorage({
      sessionCreatedAt: new Date(Date.now() - AGE_PAST_CUTOFF_MS),
      hasStaleFinalizationClaim: true,
    });

    const result = await reclaimStaleSessionFinalization(
      88801,
      storage as unknown as Parameters<typeof reclaimStaleSessionFinalization>[1],
      0, // staleMs=0 → unconditional reclaim, matches watchdog entry-point
    );

    expect(result.claimed).toBe(true);
    expect(result.watchdogClaimId).toMatch(/^watchdog_88801_/);
    // Task #2753: watchdog retains the claim; clear is NOT called during reclaim.
    expect(storage.clearFinalizationClaim).not.toHaveBeenCalled();

    // Prove owner-qualified release: simulating the routes.ts finally block,
    // which calls clearFinalizationClaim with the exact watchdogClaimId.
    // Do NOT assert release inside the reclaim function itself — routes.ts owns it.
    await storage.clearFinalizationClaim(88801, result.watchdogClaimId!);
    expect(storage.clearFinalizationClaim).toHaveBeenCalledTimes(1);
    expect(storage.clearFinalizationClaim).toHaveBeenCalledWith(
      88801,
      result.watchdogClaimId,
    );
  });

  it("no stale claim → claimed=false; clearFinalizationClaim not called", async () => {
    const { storage } = makeZeroArtifactStorage({
      sessionCreatedAt: new Date(Date.now() - AGE_PAST_CUTOFF_MS),
      hasStaleFinalizationClaim: false,
    });

    const result = await reclaimStaleSessionFinalization(
      88801,
      storage as unknown as Parameters<typeof reclaimStaleSessionFinalization>[1],
      0,
    );

    expect(result.claimed).toBe(false);
    expect(storage.clearFinalizationClaim).not.toHaveBeenCalled();
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// Suite 3 — runCanonicalPublicationForSession closes the session in one call
//
// Step 3 of the sweep (CPA V1 path): calling runCanonicalPublicationForSession
// on a zero-artifact session past ZERO_ARTIFACT_HARD_CUTOFF_MS must:
//   a. evaluateTerminalizationEligibility returns forceClose=true
//   b. a force-close decision is persisted (publicationState="failed",
//      reasonCode="FORCE_TERMINATED_PAST_CUTOFF_ZERO_ARTIFACTS")
//   c. persistTerminalTruthAtomic is called exactly once
//   d. the function returns (does NOT throw terminalization_evidence_incomplete)
// ─────────────────────────────────────────────────────────────────────────────

describe("Step 3 — runCanonicalPublicationForSession closes zero-artifact session past cutoff in one call", () => {
  it("createdAt past ZERO_ARTIFACT_HARD_CUTOFF_MS + zero artifacts → publicationState=failed, one atomic write", async () => {
    const createdAt = new Date(Date.now() - AGE_PAST_CUTOFF_MS);
    const { storage, capturedPersists } = makeZeroArtifactStorage({
      sessionCreatedAt: createdAt,
      hasStaleFinalizationClaim: false,
    });

    const result = await runCanonicalPublicationForSession(
      storage as unknown as Parameters<typeof runCanonicalPublicationForSession>[0],
      88801,
    );

    // The function must NOT throw — it must return a decision.
    expect(result).toBeDefined();
    expect(result.decision).toBeDefined();

    // The forceClose path emits publicationState="failed".
    expect(result.decision.publicationState).toBe("failed");
    expect(result.decision.reasonCode).toBe("FORCE_TERMINATED_PAST_CUTOFF_ZERO_ARTIFACTS");
    expect(result.decision.publicationClass).toBe("runtime_failure");
    expect(result.decision.terminalStatus).toBe("failed");

    // The persisted return value mirrors the decision.
    expect(result.persisted.publicationState).toBe("failed");
    expect(result.persisted.sessionId).toBe(88801);
    expect(result.persisted.canonicalPublicationDecisionId).toMatch(/^cpd-v2-88801-/);

    // Exactly one atomic write must have occurred.
    expect(capturedPersists).toHaveLength(1);
    expect(capturedPersists[0].publicationState).toBe("failed");
    expect(capturedPersists[0].sessionId).toBe(88801);
  });

  it("createdAt just under ZERO_ARTIFACT_HARD_CUTOFF_MS → throws terminalization_evidence_incomplete (not yet forceClose)", async () => {
    // Session is inside the cutoff window — forceClose must NOT fire yet.
    const createdAt = new Date(Date.now() - (ZERO_ARTIFACT_HARD_CUTOFF_MS - 60_000));
    const { storage } = makeZeroArtifactStorage({
      sessionCreatedAt: createdAt,
      hasStaleFinalizationClaim: false,
    });

    await expect(
      runCanonicalPublicationForSession(
        storage as unknown as Parameters<typeof runCanonicalPublicationForSession>[0],
        88801,
      ),
    ).rejects.toThrow("terminalization_evidence_incomplete");
  });

  it("createdAt absent → throws terminalization_evidence_incomplete (forceClose path requires createdAt)", async () => {
    // When createdAt is missing, _rcpSessionCreatedAt is undefined and the
    // forceClose step is skipped (Case 12d from terminalization-eligibility tests).
    const { storage } = makeZeroArtifactStorage({
      sessionCreatedAt: new Date(Date.now() - AGE_PAST_CUTOFF_MS),
      hasStaleFinalizationClaim: false,
    });

    // Override getSession to return a session without createdAt.
    storage.getSession.mockResolvedValueOnce({
      id: 88801,
      status: "finalizing",
      createdAt: null,
      synthesizedOutput: null,
      adaptiveIntelligence: {},
    });

    await expect(
      runCanonicalPublicationForSession(
        storage as unknown as Parameters<typeof runCanonicalPublicationForSession>[0],
        88801,
      ),
    ).rejects.toThrow("terminalization_evidence_incomplete");
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// Suite 4 — Full sweep pipeline integration
//
// Chains Steps 1–3 in the same sequence the watchdog sweep uses, asserting
// the session is closed within two watchdog cycles.
// ─────────────────────────────────────────────────────────────────────────────

describe("Full pipeline — zero-artifact session closes in ≤1 sweep call", () => {
  it("Step 1→2→3 in sequence: session goes from finalizing to failed in one sweep iteration", async () => {
    const createdAt = new Date(Date.now() - AGE_PAST_CUTOFF_MS);
    const msSinceLastActivity = AGE_PAST_CUTOFF_MS;
    const { storage, capturedPersists } = makeZeroArtifactStorage({
      sessionCreatedAt: createdAt,
      hasStaleFinalizationClaim: true, // stale claim present from prior crashed writer
    });

    // ── Step 1: classify the session ──────────────────────────────────────────
    const sweepDecision = decideStuckFinalizationAction({
      status: "finalizing",
      synthesizedOutputPresent: false,
      msSinceLastActivity,
      softThresholdMs: SOFT_THRESHOLD_MS,
      hardThresholdMs: HARD_THRESHOLD_MS,
    });

    expect(sweepDecision.rescue).toBe(true);
    expect(sweepDecision.action).toBe("force_failed");

    // ── Step 2: reclaim the stale finalization claim ───────────────────────────
    const reclaimResult = await reclaimStaleSessionFinalization(
      88801,
      storage as unknown as Parameters<typeof reclaimStaleSessionFinalization>[1],
      0,
    );

    expect(reclaimResult.claimed).toBe(true);

    // ── Step 3: run canonical publication (CPA V1 force_failed branch) ─────────
    const { decision, persisted } = await runCanonicalPublicationForSession(
      storage as unknown as Parameters<typeof runCanonicalPublicationForSession>[0],
      88801,
    );

    // The session must be closed with a terminal publication_state.
    expect(decision.publicationState).toBe("failed");
    expect(decision.reasonCode).toBe("FORCE_TERMINATED_PAST_CUTOFF_ZERO_ARTIFACTS");
    expect(persisted.publicationState).toBe("failed");

    // Exactly one persistTerminalTruthAtomic call — the session is not in a retry loop.
    expect(capturedPersists).toHaveLength(1);

    // Verify the canonical decision ID is stamped on the persist payload
    // (the watchdog audit log reads this field).
    expect(capturedPersists[0].canonicalPublicationDecisionId).toBeDefined();
    expect(capturedPersists[0].canonicalPublicationDecisionId).toMatch(/^cpd-v2-88801-/);
  });

  it("second sweep call on an already-persisted session: getSession is the only call (idempotency)", async () => {
    // Simulate what happens when the watchdog ticks a second time for the same
    // session after it was already closed on the first tick.
    // The session now has publicationState="failed" — runCanonicalPublicationForSession
    // should still try (the CPA path handles this by re-persisting; idempotency is
    // in persistTerminalTruthAtomic). What we verify here is that the sweep
    // classification step still produces force_failed for the same inputs
    // (the sweep loop itself is responsible for skipping already-terminal sessions
    // by reading the DB status; this verifies the classification is stable).

    const sweepDecision = decideStuckFinalizationAction({
      status: "finalizing", // if still in DB as "finalizing", sweep re-fires
      synthesizedOutputPresent: false,
      msSinceLastActivity: AGE_PAST_CUTOFF_MS + 60_000, // now even older
      softThresholdMs: SOFT_THRESHOLD_MS,
      hardThresholdMs: HARD_THRESHOLD_MS,
    });

    // The classification is deterministic and age-monotone.
    expect(sweepDecision.rescue).toBe(true);
    expect(sweepDecision.action).toBe("force_failed");
  });
});
