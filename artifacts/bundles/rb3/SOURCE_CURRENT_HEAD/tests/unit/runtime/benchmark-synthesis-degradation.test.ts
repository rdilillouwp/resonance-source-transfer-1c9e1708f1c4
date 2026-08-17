// ═══════════════════════════════════════════════════════════════════════════
// REGRESSION SUITE — 429-under-concurrency → synthesis degradation → unwarranted
// terminal outcome failure chain.
//
// Root cause (FIXED): benchmark-official-part1 running 3 concurrent controlled sessions
// saturated the Replit managed key, causing 429s → 60 s backoff → re-attempt
// inside the same window → synthesis returned empty body →
// applySynthesisCandidateContract zeroed synthesizedOutput → CPA saw zero
// candidates + synthesisStatus="succeeded" (pre-Fix-B stamp) → _synthTerminatedAbnormally
// guard fired (synthesisStatus !== "completed") → fell through isGenuineKnowledgeGap
// (no missingCriticalInputs) → TERMINALIZATION_EVIDENCE_INCOMPLETE → runtime_failure (failed).
//
// Fixes applied:
//   Fix A — collect-control-pairs: concurrency default → 1 (prevents cascading 429 storms)
//   Fix B — phase-controller: synthesisStatus stamp "succeeded" → "completed"
//           (CPA Step 6 guard checks !== "completed"; old stamp triggered false abnormal flag)
//   Fix C — audit-logger + CPA: phaseOut_ stamps injected as verifiedPhaseArtifactIds
//           (Step 4 fires before Step 6 for sessions with completed phase passes)
//
// This file registers 8 regression scenarios:
//   S1 — CPA step 4: verifiedPhaseArtifactIds present → bounded advisory, not TERMINALIZATION_EVIDENCE_INCOMPLETE
//   S2 — CPA step 4: boundedAnswerPossible flag → bounded advisory, not knowledge_gap
//   S3 — CPA step 6: synthesisStatus abnormal + no candidates → runtime_failure
//   S4 — CPA step 6: provider unavailable → runtime_failure regardless of synthesis
//   S5 — CPA step 7: genuine_knowledge_gap requires at least one missingCriticalInput
//   S6 — CPA legacy regression: synthesisStatus="succeeded" (pre-Fix-B) + empty candidates
//        + no phaseOut_ artifacts → Step 6 still fires → runtime_failure/failed.
//        Ensures CPA correctly handles legacy AI-blob data from before Fix B.
//        In the normal post-fix path: phase-controller stamps "completed" and Fix C
//        injects phaseOut_ candidates, so this code path is unreachable for new sessions.
//   S7 — collect-control-pairs concurrency: defaults to 1 (not 5) when <2 invite codes
//   S8 — collect-control-pairs concurrency: uses invite-codes pool size when ≥2 codes
//
// Invariants enforced here:
//   - Any synthesized session with completed phase artifacts must never be
//     terminalized as TERMINALIZATION_EVIDENCE_INCOMPLETE when those artifacts
//     are visible to CPA via verifiedPhaseArtifactIds (Fix C invariant).
//   - phase-controller stamps synthesisStatus="completed" so Step 6
//     _synthTerminatedAbnormally=false for sessions where synthesis ran normally (Fix B invariant).
//   - A concurrency value of 1 (not 5) must be the default when --concurrency
//     is unset and fewer than 2 invite codes are provided (Fix A invariant).
// ═══════════════════════════════════════════════════════════════════════════

import { describe, it, expect, vi } from "vitest";
import {
  buildTerminalDecisionEvidence,
  decideCanonicalPublication,
  isGenuineKnowledgeGap,
} from "../../../server/lib/runtime/terminal-outcome/canonical-publication-decision";

vi.mock("../../../server/lib/runtime/audit-logger", () => ({
  logSessionEvent: vi.fn().mockResolvedValue(undefined),
}));

// ── S1 — verifiedPhaseArtifactIds bypasses TERMINALIZATION_EVIDENCE_INCOMPLETE ─
describe("S1 — verifiedPhaseArtifactIds present → bounded advisory (Step 4), not evidence_incomplete", () => {
  it("step 4 fires when verifiedPhaseArtifactIds is non-empty, even with zero direct candidates", () => {
    const evidence = buildTerminalDecisionEvidence({
      sessionId: 55001,
      userInput: "Should I accept this job offer?",
      candidateInventory: [],            // synthesis returned empty body
      verifiedPhaseArtifactIds: ["phase:7:output", "phase:11:output"],
      quantitativeArtifactIds: [],
      quantitativeArtifacts: [],
      decisionArtifactIds: [],
      synthesisAttempted: true,
      synthesisStatus: "completed",      // Fix B: phase-controller stamps "completed"
      providerAvailable: true,
      hardSafetyBlock: false,
      boundedAnswerPossible: false,
      clarificationPossible: false,
      missingCriticalInputs: [],
      knowledgeGapSignals: [],
    });

    const decision = decideCanonicalPublication(evidence);

    // Step 4 must fire: bounded_synthesis from artifacts
    expect(decision.publicationClass).toBe("bounded");
    expect(decision.publicationState).toBe("advisory");
    expect(decision.reasonCode).toBe("BOUNDED_SYNTHESIS_FROM_ARTIFACTS");
    expect(decision.terminalStatus).toBe("completed_with_errors");
    // Must NOT fall through to TERMINALIZATION_EVIDENCE_INCOMPLETE
    expect(decision.reasonCode).not.toBe("TERMINALIZATION_EVIDENCE_INCOMPLETE");
  });

  it("isGenuineKnowledgeGap returns false when verifiedPhaseArtifactIds is non-empty", () => {
    const evidence = buildTerminalDecisionEvidence({
      sessionId: 55002,
      userInput: "Career advice question",
      candidateInventory: [],
      verifiedPhaseArtifactIds: ["phase:5:output"],
      quantitativeArtifactIds: [],
      quantitativeArtifacts: [],
      decisionArtifactIds: [],
      synthesisAttempted: true,
      synthesisStatus: "completed",
      providerAvailable: true,
      hardSafetyBlock: false,
      boundedAnswerPossible: false,
      clarificationPossible: false,
      missingCriticalInputs: ["some_input"],  // so genuine_knowledge_gap would otherwise fire
      knowledgeGapSignals: [],
    });

    // With verifiedPhaseArtifactIds, isGenuineKnowledgeGap must return false
    expect(isGenuineKnowledgeGap(evidence)).toBe(false);
  });
});

// ── S2 — boundedAnswerPossible flag rescues PAR sessions with empty synthesis ─
describe("S2 — boundedAnswerPossible=true → bounded advisory (Step 4), not knowledge_gap or evidence_incomplete", () => {
  it("step 4 fires when boundedAnswerPossible=true, even with no candidates or artifacts", () => {
    const evidence = buildTerminalDecisionEvidence({
      sessionId: 55003,
      userInput: "I have $180K saved. Should I quit my job and start a company?",
      candidateInventory: [],
      verifiedPhaseArtifactIds: [],
      quantitativeArtifactIds: [],
      quantitativeArtifacts: [],
      decisionArtifactIds: [],
      synthesisAttempted: true,
      synthesisStatus: "completed",
      providerAvailable: true,
      hardSafetyBlock: false,
      boundedAnswerPossible: true,       // explicit flag (ai.boundedAnswerPossible=true)
      clarificationPossible: false,
      missingCriticalInputs: [],
      knowledgeGapSignals: [],
    });

    const decision = decideCanonicalPublication(evidence);

    expect(decision.publicationClass).toBe("bounded");
    expect(decision.publicationState).toBe("advisory");
    expect(decision.reasonCode).toBe("BOUNDED_SYNTHESIS_FROM_ARTIFACTS");
    expect(decision.terminalStatus).toBe("completed_with_errors");
    // boundedBody must be a non-empty string
    expect(typeof decision.boundedBody).toBe("string");
    expect((decision.boundedBody ?? "").length).toBeGreaterThan(30);
  });

  it("$180K in prompt is treated as bounded answer possible via quantitative signal", () => {
    // The quantitative-signal heuristic in buildTerminalDecisionEvidenceFromSession
    // sets boundedAnswerPossible=true when the userInput contains money amounts.
    // This test verifies the downstream CPA behavior when that flag is set.
    const evidence = buildTerminalDecisionEvidence({
      sessionId: 55004,
      userInput: "I have $180K. Is this enough to retire early?",
      candidateInventory: [],
      verifiedPhaseArtifactIds: [],
      quantitativeArtifactIds: [],
      quantitativeArtifacts: [],
      decisionArtifactIds: [],
      synthesisAttempted: true,
      synthesisStatus: "completed",
      providerAvailable: true,
      hardSafetyBlock: false,
      boundedAnswerPossible: true,       // would be set by quantitativePrompt heuristic
      clarificationPossible: false,
      missingCriticalInputs: [],
      knowledgeGapSignals: [],
    });

    const decision = decideCanonicalPublication(evidence);
    expect(decision.publicationClass).toBe("bounded");
    expect(decision.boundedBody).toContain("$180,000");
  });
});

// ── S3 — synthesis status abnormal + no candidates → Step 6 runtime_failure ──
describe("S3 — synthesis terminated abnormally → runtime_failure (Step 6)", () => {
  it("_synthTerminatedAbnormally fires when status is 'failed' and candidates=[], artifacts=[]", () => {
    const evidence = buildTerminalDecisionEvidence({
      sessionId: 55005,
      userInput: "Help me decide about my career",
      candidateInventory: [],
      verifiedPhaseArtifactIds: [],
      quantitativeArtifactIds: [],
      quantitativeArtifacts: [],
      decisionArtifactIds: [],
      synthesisAttempted: true,
      synthesisStatus: "failed",         // ← abnormal termination (not "completed")
      providerAvailable: true,
      hardSafetyBlock: false,
      boundedAnswerPossible: false,
      clarificationPossible: false,
      missingCriticalInputs: [],
      knowledgeGapSignals: [],
    });

    const decision = decideCanonicalPublication(evidence);

    expect(decision.publicationClass).toBe("runtime_failure");
    expect(decision.publicationState).toBe("failed");
    expect(decision.terminalStatus).toBe("failed");
    expect(decision.reasonCode).toBe("RUNTIME_FAILURE_NO_RECOVERY");
  });

  it("_synthTerminatedAbnormally does NOT fire when status is 'completed' — Fix B invariant", () => {
    // Fix B: phase-controller now stamps synthesisStatus="completed" (not "succeeded").
    // The Step 6 guard checks synthesisStatus !== "completed".
    // With "completed" and no candidates but verifiedPhaseArtifactIds present (Fix C),
    // Step 4 fires instead of Step 6. With "completed" but NO artifacts, Step 6 does
    // NOT set _synthTerminatedAbnormally=true — so it falls through to step 7 / TERMINALIZATION.
    // This test verifies _synthTerminatedAbnormally=false when status is "completed".
    const evidence = buildTerminalDecisionEvidence({
      sessionId: 55006,
      userInput: "Help me decide about my career",
      candidateInventory: [],
      verifiedPhaseArtifactIds: [],      // no phaseOut_ candidates either
      quantitativeArtifactIds: [],
      quantitativeArtifacts: [],
      decisionArtifactIds: [],
      synthesisAttempted: true,
      synthesisStatus: "completed",      // Fix B stamp — _synthTerminatedAbnormally=false
      providerAvailable: true,
      hardSafetyBlock: false,
      boundedAnswerPossible: false,
      clarificationPossible: false,
      missingCriticalInputs: [],
      knowledgeGapSignals: [],
    });

    const decision = decideCanonicalPublication(evidence);

    // Step 6 does NOT fire (status="completed" → _synthTerminatedAbnormally=false).
    // With no candidates, no artifacts, no missing inputs → TERMINALIZATION_EVIDENCE_INCOMPLETE.
    expect(decision.reasonCode).toBe("TERMINALIZATION_EVIDENCE_INCOMPLETE");
    expect(decision.publicationClass).toBe("runtime_failure");
    expect(decision.publicationState).toBe("failed");
  });
});

// ── S4 — provider unavailable → Step 6 runtime_failure, regardless of synthesis ─
describe("S4 — provider unavailable → runtime_failure (Step 6 early branch)", () => {
  it("!providerAvailable → runtime_failure regardless of synthesis status or candidates", () => {
    const evidence = buildTerminalDecisionEvidence({
      sessionId: 55007,
      userInput: "Some question",
      candidateInventory: [],
      verifiedPhaseArtifactIds: [],
      quantitativeArtifactIds: [],
      quantitativeArtifacts: [],
      decisionArtifactIds: [],
      synthesisAttempted: false,
      synthesisStatus: null,
      providerAvailable: false,          // ← provider was unreachable
      hardSafetyBlock: false,
      boundedAnswerPossible: false,
      clarificationPossible: false,
      missingCriticalInputs: [],
      knowledgeGapSignals: [],
    });

    const decision = decideCanonicalPublication(evidence);

    expect(decision.publicationClass).toBe("runtime_failure");
    expect(decision.publicationState).toBe("failed");
    expect(decision.reasonCode).toBe("RUNTIME_FAILURE_NO_RECOVERY");
    expect(decision.terminalStatus).toBe("failed");
  });
});

// ── S5 — genuine_knowledge_gap requires at least one missingCriticalInput ─────
describe("S5 — isGenuineKnowledgeGap requires missingCriticalInputs to be non-empty", () => {
  it("returns false when missingCriticalInputs is empty (even with no candidates or artifacts)", () => {
    const evidence = buildTerminalDecisionEvidence({
      sessionId: 55008,
      userInput: "What should I do?",
      candidateInventory: [],
      verifiedPhaseArtifactIds: [],
      quantitativeArtifactIds: [],
      quantitativeArtifacts: [],
      decisionArtifactIds: [],
      synthesisAttempted: true,
      synthesisStatus: "completed",
      providerAvailable: true,
      hardSafetyBlock: false,
      boundedAnswerPossible: false,
      clarificationPossible: false,
      missingCriticalInputs: [],         // ← empty → isGenuineKnowledgeGap=false
      knowledgeGapSignals: [],
    });

    expect(isGenuineKnowledgeGap(evidence)).toBe(false);
  });

  it("returns true when all conditions are met including non-empty missingCriticalInputs", () => {
    const evidence = buildTerminalDecisionEvidence({
      sessionId: 55009,
      userInput: "What should I do?",
      candidateInventory: [],
      verifiedPhaseArtifactIds: [],
      quantitativeArtifactIds: [],
      quantitativeArtifacts: [],
      decisionArtifactIds: [],
      synthesisAttempted: false,
      synthesisStatus: null,
      providerAvailable: true,
      hardSafetyBlock: false,
      boundedAnswerPossible: false,
      clarificationPossible: false,
      missingCriticalInputs: ["the_actual_question"],  // ← non-empty
      knowledgeGapSignals: [],
    });

    expect(isGenuineKnowledgeGap(evidence)).toBe(true);
  });
});

// ── S6 — Legacy regression: pre-Fix-B "succeeded" stamp + no phaseOut_ artifacts ─
describe("S6 — legacy synthesisStatus='succeeded' (pre-Fix-B) + empty candidates + no artifacts → runtime_failure (Step 6)", () => {
  it("legacy 'succeeded' stamp with no candidates and no phaseOut_ artifacts → runtime_failure/failed", () => {
    // LEGACY SCENARIO (pre-Fix-B only):
    // Before Fix B, phase-controller stamped synthesisStatus="succeeded" (not "completed").
    // CPA Step 6: _synthTerminatedAbnormally = synthesisAttempted && status !== "completed"
    //   && candidateInventory.length === 0 && verifiedPhaseArtifactIds.length === 0
    // = true && ("succeeded" !== "completed") && true && true = TRUE → runtime_failure.
    //
    // Post-Fix-B: phase-controller stamps "completed" → _synthTerminatedAbnormally=false.
    // Post-Fix-C: phaseOut_ candidates populate verifiedPhaseArtifactIds → Step 4 fires.
    //
    // This test guards against CPA regressions with legacy AI-blob data where
    // synthesisStatus="succeeded" and no phaseOut_ candidates were stamped.
    // Without Fix C artifacts, Step 6 correctly surfaces runtime_failure (not a silent swallow).
    const evidence = buildTerminalDecisionEvidence({
      sessionId: 55010,
      userInput: "Help me with my career decision",
      candidateInventory: [],              // synthesis body was empty / discarded
      verifiedPhaseArtifactIds: [],        // no phaseOut_ candidates (Fix C not yet applied for this session)
      quantitativeArtifactIds: [],
      quantitativeArtifacts: [],
      decisionArtifactIds: [],
      synthesisAttempted: true,            // synthesizeFinalAnswer was called
      synthesisStatus: "succeeded",        // legacy pre-Fix-B stamp (not "completed")
      providerAvailable: true,             // provider was reachable (429 was transient)
      hardSafetyBlock: false,
      boundedAnswerPossible: false,        // no quantitative signal in prompt
      clarificationPossible: false,
      missingCriticalInputs: [],           // no knowledge-gap signals
      knowledgeGapSignals: [],
    });

    const decision = decideCanonicalPublication(evidence);

    // Step 6 fires: _synthTerminatedAbnormally=true ("succeeded" !== "completed", no candidates, no artifacts).
    // For NEW sessions (post-Fix-B+C): phase-controller stamps "completed" and phaseOut_ stamps
    // populate verifiedPhaseArtifactIds, preventing this path entirely.
    expect(decision.reasonCode).toBe("RUNTIME_FAILURE_NO_RECOVERY");
    expect(decision.publicationClass).toBe("runtime_failure");
    expect(decision.publicationState).toBe("failed");
    expect(decision.terminalStatus).toBe("failed");
  });
});

// ── S7/S8 — collect-control-pairs CONCURRENCY default and pool-size behavior ──
describe("S7/S8 — collect-control-pairs CONCURRENCY calculation", () => {
  // These tests validate the logic expressed in collect-control-pairs.ts lines 138+
  // without loading the script (it has side effects at module level).
  // We replicate the CONCURRENCY formula here so any future change to the formula
  // must update both the source and this test.

  function computeConcurrency(inviteCodes: string[], concurrencyArg: string | null): number {
    const INVITE_CODES = inviteCodes;
    const concurrencyFromArg = concurrencyArg !== null ? parseInt(concurrencyArg, 10) : NaN;
    // Mirror of line 138 after the fix:
    return INVITE_CODES.length > 1 ? INVITE_CODES.length : (isNaN(concurrencyFromArg) ? 1 : concurrencyFromArg);
  }

  it("S7 — defaults to 1 (not 5) when no invite codes and no --concurrency flag", () => {
    // Before fix: default was "5" → caused 5-concurrent 429 storms.
    // After fix: default is "1" → single-threaded unless explicitly overridden.
    const result = computeConcurrency([], null);
    expect(result).toBe(1);
    expect(result).not.toBe(5);
  });

  it("S7 — respects --concurrency override when only 1 invite code is given", () => {
    const result = computeConcurrency(["CODE-A"], "3");
    expect(result).toBe(3);
  });

  it("S7 — defaults to 1 when 1 invite code is given and no --concurrency flag", () => {
    const result = computeConcurrency(["CODE-A"], null);
    expect(result).toBe(1);
  });

  it("S8 — uses invite-codes pool size when ≥2 codes given (overrides default and --concurrency)", () => {
    // When multiple invite codes are passed, concurrency = invite-codes pool size.
    // This is intentional: each concurrent slot needs its own code (T2-B constraint).
    const result3 = computeConcurrency(["CODE-A", "CODE-B", "CODE-C"], null);
    expect(result3).toBe(3);

    const result5 = computeConcurrency(["A", "B", "C", "D", "E"], null);
    expect(result5).toBe(5);
  });

  it("S8 — invite-codes pool size takes precedence over --concurrency when ≥2 codes given", () => {
    // Even if --concurrency 1 is passed, 3 invite codes → concurrency 3.
    const result = computeConcurrency(["CODE-A", "CODE-B", "CODE-C"], "1");
    expect(result).toBe(3);
  });
});
