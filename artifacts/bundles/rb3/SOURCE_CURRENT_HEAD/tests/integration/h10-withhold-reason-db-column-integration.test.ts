/**
 * Task #2854 — Integration regression: H10 `NO_VIABLE_PHASE_CANDIDATES` reaches
 * `sessions.withhold_reason` under MASTER_COHERENCE_V1=1.
 *
 * Root cause recap
 * ─────────────────
 * The H10 guard (phase-controller: zero viable synthesis candidates) stamps
 * `ai.noUsableAnswerReason = { code: "NO_VIABLE_PHASE_CANDIDATES" }` on the AI
 * blob, then calls `writeCanonicalTerminalStatus` with `reason: "hard_withhold"`.
 * The finalization-gate's `forcedTerminalWithhold` path fires and supplies
 * `cause: "empty_or_invalid_output"` → `outcome.withheldCauses = ["empty_or_invalid_output"]`.
 *
 * Under MASTER_COHERENCE_V1=1 (default ON in production), `persistTerminalOutcome`
 * maps `publicationReasonCode="WITHHELD_EMPTY_OR_INVALID"` to
 * `coherenceWithholdReason="missing_core_content"`, so that generic value was
 * written to `sessions.withhold_reason` instead of the H10-specific cause.
 *
 * Fix
 * ───
 * 1. `finalization-gate.ts` `alignedWithheldCauses`: H10's `noUsableAnswerReason.code`
 *    now takes explicit precedence over the generic `empty_or_invalid_output` cause.
 * 2. `persist-terminal-outcome.ts` master-coherence block: when `withheldCauses[0]`
 *    is `NO_VIABLE_PHASE_CANDIDATES`, preserve it instead of mapping to
 *    `missing_core_content`.
 *
 * What this test asserts
 * ──────────────────────
 * A full persistence round-trip via `persistTerminalOutcome` with:
 *   - MASTER_COHERENCE_V1 = true  (default in production; confirmed by the
 *     flag reading `readBoolEnv("MASTER_COHERENCE_V1", true)`)
 *   - outcome.withheldCauses = ["NO_VIABLE_PHASE_CANDIDATES"]
 *   - outcome.publicationReasonCode = "WITHHELD_EMPTY_OR_INVALID"
 * Results in `sessions.withholdReason === "NO_VIABLE_PHASE_CANDIDATES"` (not
 * `"missing_core_content"`) in the real PostgreSQL database.
 *
 * A control case confirms that other sessions in the same bucket (generic
 * empty-output withholds) continue to receive `"missing_core_content"`.
 */

import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { storage } from "../../server/storage";
import {
  persistTerminalOutcome,
} from "../../server/lib/runtime/terminal-outcome/persist-terminal-outcome";
import {
  __setTerminalOutcomeV2FlagForTests,
  __resetTerminalOutcomeV2FlagForTests,
} from "../../server/lib/runtime/terminal-outcome/feature-flag";
import {
  CANONICAL_WITHHOLD_FINAL_ANSWER,
  type TerminalOutcome,
} from "../../shared/terminal-outcome";

// ─── Shared fixtures ────────────────────────────────────────────────────────

let protocolId: number;
const createdSessionIds: number[] = [];

beforeAll(async () => {
  const protocol = await storage.createProtocol({
    name: "Task2854 H10 withhold_reason DB column integration",
    version: "1.0",
    description: "Fixture protocol for H10 withhold_reason regression test",
    definition: { phases: [{ id: "phase_1", name: "Phase 1" }] },
  });
  protocolId = protocol.id;
});

afterAll(async () => {
  __resetTerminalOutcomeV2FlagForTests();
  for (const id of createdSessionIds) {
    await storage.markSessionFailedWithRetry(id, -1, "test_cleanup_2854").catch(() => {});
  }
});

// ─── Helpers ─────────────────────────────────────────────────────────────────

async function makeSession(label: string): Promise<number> {
  const session = await storage.createSession({
    protocolId,
    provider: "openai",
    status: "in_progress",
  });
  createdSessionIds.push(session.id);

  // Set enough state for persistTerminalOutcome's pre-write read to succeed
  // and for assertValidPublicationOutcome to pass with a withheld outcome.
  // No synthesizedOutput or standardOutput — H10 sessions have zero viable candidates.
  await storage.updateSessionAdaptiveIntelligence(session.id, {
    // routeFamilyUnavailableReason prevents the TERMINALIZATION_GUARD from
    // mis-routing on re-reads; H10 sets this before calling writeCanonicalTerminalStatus.
    routeFamilyUnavailableReason: "no_viable_phase_candidates",
    synthesisStatus: "skipped_with_reason",
    synthesisDurationMs: null,
    label,
  });

  return session.id;
}

function buildH10Outcome(sessionId: number, withheldCauses: string[]): TerminalOutcome {
  return {
    schemaVersion: "v2",
    sessionId,
    status: "knowledge_gap",
    publicationState: "withheld",
    publicationReasonCode: "WITHHELD_EMPTY_OR_INVALID",
    sourceAnswerType: "no_answer",
    finalAnswer: CANONICAL_WITHHOLD_FINAL_ANSWER,
    standardOutput: null,
    protocolOutput: null,
    userVisibleTitle: "Not published",
    userVisibleSummary: "No viable synthesis candidates were available.",
    confidencePosture: "no_confidence",
    validationResult: "WITHHELD",
    advisoryCauses: [],
    withheldCauses,
    failureCause: null,
    integrityScore: null,
    routePhaseCount: 0,
    phasesCompleted: 0,
    proofHash: null,
    debugTraceId: `test-h10-2854-${sessionId}`,
    completedAt: new Date().toISOString(),
    // A1 pipeline invariant requires chosenSource + candidateCount.
    // For H10 withheld sessions (zero viable candidates) the gate chose nothing.
    truthIntegrityMetadata: {
      chosenSource: "none",
      candidateCount: 0,
      gateDecision: "withheld",
    },
    suppressedCandidates: null,
    hasBypassBug: false,
  };
}

// ─── Tests ───────────────────────────────────────────────────────────────────

// ─── CPA-V1 guard bypass helper ──────────────────────────────────────────────
//
// The CANONICAL_PUBLICATION_AUTHORITY_V1 flag (default ON) blocks terminal
// writes that lack a canonicalPublicationDecisionId. In the full production
// flow this ID is created by ensureCanonicalPublicationDecision() before
// persistTerminalOutcome() is called. Our test calls persistTerminalOutcome
// directly and does not run that upstream step.
//
// Disabling the CPA guard for this test is safe: the guard is a provenance
// check that has nothing to do with the coherenceWithholdReason mapping
// under test. We restore the env var after each case via afterEach.

function withCpaGuardDisabled(): { restore: () => void } {
  const prev = process.env.CANONICAL_PUBLICATION_AUTHORITY_V1;
  process.env.CANONICAL_PUBLICATION_AUTHORITY_V1 = "0";
  return {
    restore() {
      if (prev === undefined) {
        delete process.env.CANONICAL_PUBLICATION_AUTHORITY_V1;
      } else {
        process.env.CANONICAL_PUBLICATION_AUTHORITY_V1 = prev;
      }
    },
  };
}

describe("H10 withhold_reason DB column — MASTER_COHERENCE_V1=1 integration (Task #2854)", () => {

  // ── Primary regression case ───────────────────────────────────────────────
  //
  // Before the fix: persistTerminalOutcome mapped WITHHELD_EMPTY_OR_INVALID →
  // "missing_core_content" and the H10-specific code was lost.
  // After the fix: withheldCauses[0]==="NO_VIABLE_PHASE_CANDIDATES" is
  // preserved as the DB column value.

  it("REGRESSION: NO_VIABLE_PHASE_CANDIDATES reaches sessions.withholdReason under master-coherence", async () => {
    __setTerminalOutcomeV2FlagForTests(true);
    const { restore } = withCpaGuardDisabled();

    const sessionId = await makeSession("h10-regression-primary");
    const outcome = buildH10Outcome(sessionId, ["NO_VIABLE_PHASE_CANDIDATES"]);

    try {
      const result = await persistTerminalOutcome(storage, outcome);
      // Claim-or-skip: if another writer pre-empted, skip this assertion path.
      // In an isolated integration test the claim always succeeds.
      expect(result.outcome).not.toBe("skipped_claim_denied");

      const after = await storage.getSession(sessionId);
      expect(after).not.toBeNull();

      // This is the core assertion: the DB column must carry the H10 root cause,
      // not the generic "missing_core_content" sentinel that the master-coherence
      // path previously wrote for all WITHHELD_EMPTY_OR_INVALID sessions.
      expect(after!.withholdReason).toBe("NO_VIABLE_PHASE_CANDIDATES");
    } finally {
      restore();
    }
  });

  // ── Control case: non-H10 sessions still map to missing_core_content ──────
  //
  // Confirms that the special-case logic is narrow: only the exact
  // "NO_VIABLE_PHASE_CANDIDATES" cause value bypasses the generic mapping.

  it("CONTROL: generic empty_or_invalid_output withheld sessions still receive missing_core_content", async () => {
    __setTerminalOutcomeV2FlagForTests(true);
    const { restore } = withCpaGuardDisabled();

    try {
      const sessionId = await makeSession("h10-control-generic");
      const outcome = buildH10Outcome(sessionId, ["empty_or_invalid_output"]);

      await persistTerminalOutcome(storage, outcome);

      const after = await storage.getSession(sessionId);
      expect(after).not.toBeNull();

      // The generic forced-withhold cause must still map to "missing_core_content"
      // under master-coherence so non-H10 sessions are unaffected.
      expect(after!.withholdReason).toBe("missing_core_content");
    } finally {
      restore();
    }
  });

  // ── Verify publication_state is withheld (not failed) ─────────────────────

  it("H10 session is stored as publication_state=withheld, not failed", async () => {
    __setTerminalOutcomeV2FlagForTests(true);
    const { restore } = withCpaGuardDisabled();

    try {
      const sessionId = await makeSession("h10-pub-state-check");
      const outcome = buildH10Outcome(sessionId, ["NO_VIABLE_PHASE_CANDIDATES"]);

      await persistTerminalOutcome(storage, outcome);

      const after = await storage.getSession(sessionId);
      expect(after!.publicationState).toBe("withheld");
      expect(after!.finalStatus).toBe("knowledge_gap");
      expect(after!.outputStatus).toBe("withheld");
    } finally {
      restore();
    }
  });
});
