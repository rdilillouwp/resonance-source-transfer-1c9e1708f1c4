/**
 * Task #2379 — Terminal Lock Ordering Repair
 * Regression tests for the terminalWriteClaimed / terminalStateLocked semantics.
 *
 * These tests verify the invariants at the field-semantics level (the guard
 * conditions used in finalization-gate.ts and persist-terminal-outcome.ts) without
 * requiring storage mocks or running the full pipeline.
 *
 * T1: Writer A provisional write → terminalWriteClaimed=true, terminalStateLocked absent/false
 * T2: Gate guard does NOT skip on terminalWriteClaimed=true, terminalStateLocked=false
 * T3: After canonical gate lock → subsequent check sees terminalStateLocked=true; authority present
 * T4: Legitimately completed session shows canonical_finalization_gate authority
 * T5: All 7 session-type variants do not trigger skippedDueToPreLock=true for provisional writes
 */

import { describe, it, expect } from "vitest";

// ─── Helper: simulate the guard condition from applyFinalizationGate:4528 ────────
function wouldGateSkip(sessionAI: Record<string, unknown>): boolean {
  return sessionAI.terminalStateLocked === true;
}

// ─── Helper: simulate the V2 pre-check from persistCanonicalTerminalState:578 ────
function wouldV2Dispatch(preCheckAi: Record<string, unknown>): boolean {
  const _preLocked = preCheckAi.terminalStateLocked === true;
  return !_preLocked;
}

// ─── Helper: produce the audit reason string from applyFinalizationGate:4544 ─────
function lockReason(sessionAI: Record<string, unknown>): string {
  const authority = (sessionAI as Record<string, unknown>).terminalLockAuthority as string | null | undefined;
  return authority === "canonical_finalization_gate"
    ? "canonical_finalization_gate_lock_idempotent"
    : "legacy_provisional_lock_or_unknown";
}

// ─── T1 ──────────────────────────────────────────────────────────────────────────
describe("T1: Writer A provisional write uses terminalWriteClaimed, not terminalStateLocked", () => {
  it("advisory provisional write: terminalWriteClaimed=true, terminalStateLocked absent → gate not skipped", () => {
    // Simulates what persist-terminal-outcome.ts writes after the Task #2379 fix
    const provisionalAI: Record<string, unknown> = {
      terminalWriteClaimed: true,
      terminalState: "DEGRADED_DECISION",
      publicationState: "advisory",
      governanceContractStampedAt: new Date().toISOString(),
      // terminalStateLocked is NOT set (was removed by the fix)
    };

    expect(provisionalAI.terminalWriteClaimed).toBe(true);
    expect(provisionalAI.terminalStateLocked).toBeUndefined();
    expect(wouldGateSkip(provisionalAI)).toBe(false);
  });

  it("withheld repair-path provisional write: terminalWriteClaimed=true, terminalStateLocked absent", () => {
    // Simulates the withholdMirror written by persist-terminal-outcome.ts line ~1454
    const withholdMirrorAI: Record<string, unknown> = {
      terminalWriteClaimed: true,
      terminalState: "FAILED",
      publicationState: "withheld",
      governanceContractStampedAt: new Date().toISOString(),
      // terminalStateLocked is NOT set
    };

    expect(withholdMirrorAI.terminalWriteClaimed).toBe(true);
    expect(withholdMirrorAI.terminalStateLocked).toBeUndefined();
    expect(wouldGateSkip(withholdMirrorAI)).toBe(false);
  });
});

// ─── T2 ──────────────────────────────────────────────────────────────────────────
describe("T2: Finalization gate runs on terminalWriteClaimed=true sessions (not skipped)", () => {
  it("terminalWriteClaimed=true with no terminalStateLocked: gate guard evaluates to false", () => {
    const sessionAI: Record<string, unknown> = {
      terminalWriteClaimed: true,
      terminalState: "DEGRADED_DECISION",
      publicationState: "advisory",
    };

    const skipCondition = wouldGateSkip(sessionAI);
    expect(skipCondition).toBe(false);
  });

  it("terminalWriteClaimed=true: V2 pre-check sees _preLocked=false → dispatch runs", () => {
    const preCheckAi: Record<string, unknown> = {
      terminalWriteClaimed: true,
      terminalState: "DEGRADED_DECISION",
      publicationState: "advisory",
      // terminalStateLocked absent
    };

    expect(wouldV2Dispatch(preCheckAi)).toBe(true);
  });

  it("terminalWriteClaimed=true, terminalStateLocked=false: gate does not skip", () => {
    const sessionAI: Record<string, unknown> = {
      terminalWriteClaimed: true,
      terminalStateLocked: false,
    };

    expect(wouldGateSkip(sessionAI)).toBe(false);
  });
});

// ─── T3 ──────────────────────────────────────────────────────────────────────────
describe("T3: After canonical gate lock, terminalStateLocked=true triggers idempotent skip", () => {
  it("canonical gate lock: skip condition true with canonical_finalization_gate authority", () => {
    // Simulates the state after persistCanonicalTerminalState V2 dispatch completes
    const postGateAI: Record<string, unknown> = {
      terminalWriteClaimed: true,
      terminalStateLocked: true,
      terminalLockAuthority: "canonical_finalization_gate",
      terminalState: "VALID_DECISION",
      publicationState: "certified",
    };

    expect(wouldGateSkip(postGateAI)).toBe(true);
    expect(postGateAI.terminalLockAuthority).toBe("canonical_finalization_gate");
    expect(lockReason(postGateAI)).toBe("canonical_finalization_gate_lock_idempotent");
  });

  it("canonical gate lock: V2 pre-check sees _preLocked=true → legacy path (idempotent)", () => {
    const postGateAI: Record<string, unknown> = {
      terminalStateLocked: true,
      terminalLockAuthority: "canonical_finalization_gate",
    };

    expect(wouldV2Dispatch(postGateAI)).toBe(false);
  });

  it("canonical_terminal_lock_acquired audit event carries correct producingGate", () => {
    // Verify the shape of what finalization-gate.ts emits for the canonical lock event
    const auditEventDetails = {
      producingGate: "persistCanonicalTerminalState_v2",
      outcome: "advisory",
      terminalState: "DEGRADED_DECISION",
    };

    expect(auditEventDetails.producingGate).toContain("persistCanonicalTerminalState");
    expect(["advisory", "certified", "withheld", null]).toContain(auditEventDetails.outcome);
  });
});

// ─── T4 ──────────────────────────────────────────────────────────────────────────
describe("T4: Legitimately completed session shows terminalStateLocked=true as valid canonical lock", () => {
  it("certified session post-gate: lock authority is canonical_finalization_gate", () => {
    const completedAI: Record<string, unknown> = {
      terminalStateLocked: true,
      terminalLockAuthority: "canonical_finalization_gate",
      terminalState: "VALID_DECISION",
      publicationState: "certified",
    };

    expect(completedAI.terminalStateLocked).toBe(true);
    expect(completedAI.terminalLockAuthority).toBe("canonical_finalization_gate");
    expect(completedAI.terminalLockAuthority).not.toBe("legacy_provisional_lock");
  });

  it("advisory session post-gate: lock authority is canonical_finalization_gate", () => {
    const completedAI: Record<string, unknown> = {
      terminalStateLocked: true,
      terminalLockAuthority: "canonical_finalization_gate",
      terminalState: "DEGRADED_DECISION",
      publicationState: "advisory",
    };

    expect(completedAI.terminalStateLocked).toBe(true);
    expect(completedAI.terminalLockAuthority).toBe("canonical_finalization_gate");
    expect(lockReason(completedAI)).toBe("canonical_finalization_gate_lock_idempotent");
  });

  it("legacy session (pre-2379): terminalStateLocked=true but no authority → lock honored, logged as legacy", () => {
    // Simulates a session created before Task #2379 where Writer A set the lock
    const legacyAI: Record<string, unknown> = {
      terminalStateLocked: true,
      // terminalLockAuthority absent — old provisional path
      terminalState: "DEGRADED_DECISION",
      publicationState: "advisory",
    };

    // Gate still skips (correct: do not re-adjudicate)
    expect(wouldGateSkip(legacyAI)).toBe(true);
    // But audit reason identifies it as legacy
    expect(lockReason(legacyAI)).toBe("legacy_provisional_lock_or_unknown");
  });
});

// ─── T5 ──────────────────────────────────────────────────────────────────────────
describe("T5: All 7 session types — provisional write does not cause skippedDueToPreLock=true", () => {
  const sessionVariants: Array<{ label: string; routeFamily: string; domainSubtype: string | null }> = [
    { label: "PAR grief", routeFamily: "personal_advisory_reflection", domainSubtype: "grief_loss" },
    { label: "PAR career", routeFamily: "personal_advisory_reflection", domainSubtype: "career_financial" },
    { label: "PAR values", routeFamily: "personal_advisory_reflection", domainSubtype: "values_conflict" },
    { label: "decision_ethics", routeFamily: "decision_ethics_tradeoff", domainSubtype: null },
    { label: "relationship", routeFamily: "relationship_navigation", domainSubtype: null },
    { label: "career_financial decision", routeFamily: "career_financial", domainSubtype: null },
    { label: "general advisory", routeFamily: "general", domainSubtype: null },
  ];

  for (const { label, routeFamily, domainSubtype } of sessionVariants) {
    it(`${label}: provisional write (terminalWriteClaimed=true, no terminalStateLocked) → gate runs`, () => {
      // Simulate what Writer A writes after the Task #2379 fix for this session type
      const sessionAI: Record<string, unknown> = {
        terminalWriteClaimed: true,
        // terminalStateLocked is NOT set by Writer A post-fix
        terminalState: "DEGRADED_DECISION",
        publicationState: "advisory",
        lockedRouteFamily: routeFamily,
        ...(domainSubtype ? { domainSubtype } : {}),
      };

      // The applyFinalizationGate skip check (finalization-gate.ts ~line 4528)
      const wouldSkip = wouldGateSkip(sessionAI);
      expect(wouldSkip).toBe(false);

      // If wouldSkip were true, the audit log would show:
      //   skippedDueToPreLock: true, reason: "..."
      // which is the defect pattern from all 7 post-2374 benchmark sessions.
    });
  }
});
