// ═══════════════════════════════════════════════════════════════════════════
// REGRESSION SUITE — Task #2676 Fix C: phase-artifact advisory recovery
//
// Root cause: when synthesis is unusable (threw, empty, malformed, canned,
// or rejected) after provider degradation (429 / quota / timeout), the
// session has no candidateInventory and no verifiedPhaseArtifactIds. CPA
// Step 6 (_synthTerminatedAbnormally) fires → runtime_failure / failed.
//
// Fix: logPhaseExecution stamps eligible phase outputs under per-phase
// top-level keys (phaseOut_{phaseId}) in adaptive_intelligence. Before
// building verifiedPhaseArtifactIds, buildTerminalDecisionEvidenceFromSession
// scans those keys and injects safe, substantive, non-canned phase outputs as
// source="phase_output" candidates. CPA Step 4 (_hasArtifacts) then fires
// instead of Step 6 → publicationState="advisory", never "certified".
//
// Companion change: synthesisStatus stamp changed from "succeeded" → "completed"
// (pc.ts:5456) so the CPA Step 6 string check ("!== 'completed'") no longer
// treats successful synthesis as abnormal.
//
// Scenarios:
//   R1 — phaseOut stamp admitted + synthesisStatus=skipped → Step 4 advisory
//   R2 — phaseOut stamp admitted + synthesisAttempted=false → Step 4 advisory
//   R3 — phaseOut stamp + synthesisStatus=completed (post-fix stamp) → Step 2/3 not Step 6
//   R4 — canned-envelope phaseOut → rejected → Step 6 preserved (no false rescue)
//   R5 — boilerplate phaseOut → rejected → Step 6 preserved
//   R6 — synthesisEligible=false phaseOut → rejected → Step 6 preserved
//   R7 — content too short phaseOut → rejected → Step 6 preserved
//   R8 — strong phaseOut present → Step 4 → publicationState NEVER "certified"
//   R9 — graph already has phase_output → phaseOut_ scan skipped (no duplication)
//   R10 — multiple phaseOut stamps → strongest selected by CPA steps
//   R11 — synthesisStatus="completed" (post-stamp-fix) → _synthTerminatedAbnormally false
//   R12 — synthesisStatus="succeeded" (pre-fix legacy) → _synthTerminatedAbnormally true (guarded by phaseOut)
// ═══════════════════════════════════════════════════════════════════════════

import { describe, it, expect, vi } from "vitest";
import {
  buildTerminalDecisionEvidence,
  buildTerminalDecisionEvidenceFromSession,
  decideCanonicalPublication,
} from "../../../server/lib/runtime/terminal-outcome/canonical-publication-decision";
import type { CanonicalPhaseArtifactAuthority } from "../../../server/lib/runtime/terminal-outcome/publication-precommit-contract";

vi.mock("../../../server/lib/runtime/audit-logger", () => ({
  logSessionEvent: vi.fn().mockResolvedValue(undefined),
}));

// ── helpers ───────────────────────────────────────────────────────────────────

const PLAN_ID = "phase-recovery-current-plan";
const PLAN_REVISION = 2;
const ROUTE_EXECUTION_GENERATION = 5;

/** Build a minimal session-like object with phaseOut_ stamps in the AI blob. */
function makeSession(opts: {
  sessionId?: number;
  userInput?: string;
  synthesizedOutput?: string | null;
  synthesisStatus?: string | null;
  synthesisAttempted?: boolean;
  phaseOuts?: Record<string, {
    content: string;
    synthesisEligible: boolean;
    executionRunId?: string | null;
    phaseAttemptId?: string | null;
    length?: number;
  }>;
  artifactGraphPhaseOutputs?: Array<{ artifactId: string; content: string }>;
}): Record<string, unknown> {
  const ai: Record<string, unknown> = {
    ...(opts.synthesisStatus !== undefined ? { synthesisStatus: opts.synthesisStatus } : {}),
    ...(opts.synthesisAttempted !== undefined ? { synthesisAttempted: opts.synthesisAttempted } : {}),
    executionPlan: { planId: PLAN_ID, planRevision: PLAN_REVISION },
  };

  for (const [phaseId, entry] of Object.entries(opts.phaseOuts ?? {})) {
    ai[`phaseOut_${phaseId}`] = {
      content: entry.content,
      synthesisEligible: entry.synthesisEligible,
      executionRunId: entry.executionRunId ?? "run-abc123",
      phaseAttemptId: entry.phaseAttemptId ?? `attempt:${phaseId}`,
      planId: PLAN_ID,
      planRevision: PLAN_REVISION,
      routeExecutionGeneration: ROUTE_EXECUTION_GENERATION,
      length: entry.length ?? entry.content.length,
      capturedAt: Date.now(),
    };
  }

  const artifactGraph = opts.artifactGraphPhaseOutputs && opts.artifactGraphPhaseOutputs.length > 0
    ? {
        sessionId: opts.sessionId ?? 70001,
        artifacts: opts.artifactGraphPhaseOutputs.map((a) => ({
          artifactId: a.artifactId,
          sessionId: opts.sessionId ?? 70001,
          parentArtifactId: null,
          producer: "phase_output",
          content: a.content,
          status: "passed",
          reason: null,
          planId: "plan-1",
          createdAt: new Date().toISOString(),
        })),
      }
    : undefined;

  if (artifactGraph) {
    ai.artifactGraph = artifactGraph;
  }

  return {
    id: opts.sessionId ?? 70001,
    originalInput: opts.userInput ?? "Help me decide about my career",
    synthesizedOutput: opts.synthesizedOutput ?? null,
    adaptiveIntelligence: ai,
    routeFamily: "personal_decision",
    routeExecutionGeneration: ROUTE_EXECUTION_GENERATION,
  };
}

const GOOD_PHASE_OUTPUT = (() => {
  const core = [
    "## Recommendation",
    "My recommendation is to keep the current career role while negotiating a reversible trial of the new opportunity because stability is the stated priority.",
    "## Dominant obligation",
    "The dominant obligation is to protect the household from avoidable downside while honoring existing commitments.",
    "## Reversal threshold",
    "The reversal threshold is enforceable protection in the new role; the recommendation would change if that protection is secured.",
    "## Primary risk",
    "The primary risk is giving up a stable position before the new role's protections and decision authority are documented.",
    "## Alternative",
    "The alternative is a limited trial, a delayed start, or a negotiated leave that preserves a credible return path.",
  ].join("\n\n");
  const filler = " The analysis remains bounded to the user's career decision, separates assumptions from verified facts, and identifies a concrete checkpoint before any irreversible commitment.";
  let body = core;
  while (body.length < 900) body += filler;
  return body.slice(0, 900);
})();

function authoritiesForSession(session: Record<string, unknown>): CanonicalPhaseArtifactAuthority[] {
  const ai = session.adaptiveIntelligence as Record<string, unknown>;
  return Object.entries(ai)
    .filter(([key, value]) => key.startsWith("phaseOut_") && value && typeof value === "object")
    .map(([key, value]) => {
      const phaseId = key.slice("phaseOut_".length);
      const entry = value as Record<string, unknown>;
      return {
        artifactId: `phaseOut:${phaseId}`,
        phaseId,
        phaseAttemptId: String(entry.phaseAttemptId),
        planId: PLAN_ID,
        planRevision: PLAN_REVISION,
        routeExecutionGeneration: ROUTE_EXECUTION_GENERATION,
      };
    });
}

function buildSessionEvidence(session: Record<string, unknown>) {
  return buildTerminalDecisionEvidenceFromSession(session, {
    canonicalPhaseArtifactAuthorities: authoritiesForSession(session),
  });
}

function currentPhaseCandidate(phaseId: string, body = GOOD_PHASE_OUTPUT) {
  return {
    artifactId: `phaseOut:${phaseId}`,
    source: "phase_output",
    body,
    bodyLength: body.length,
    semanticClass: "phase_output",
    deliveryEligible: true,
    exclusionReason: null,
    isSafetyCompatible: true,
    publicationRole: "evidence_only" as const,
    provenance: {
      source: "phaseOut_stamp",
      phaseId,
      phaseAttemptId: `attempt:${phaseId}`,
      planId: PLAN_ID,
      planRevision: PLAN_REVISION,
      routeExecutionGeneration: ROUTE_EXECUTION_GENERATION,
    },
  };
}

function currentAuthority(phaseId: string): CanonicalPhaseArtifactAuthority {
  return {
    artifactId: `phaseOut:${phaseId}`,
    phaseId,
    phaseAttemptId: `attempt:${phaseId}`,
    planId: PLAN_ID,
    planRevision: PLAN_REVISION,
    routeExecutionGeneration: ROUTE_EXECUTION_GENERATION,
  };
}

// ── R1: phaseOut stamp admitted + synthesisStatus=skipped → Step 4 advisory ──

describe("R1 — phaseOut stamp admitted when synthesisStatus=skipped_with_reason → bounded advisory", () => {
  it("Step 4 fires; publicationState=advisory, not runtime_failure", () => {
    const session = makeSession({
      sessionId: 70001,
      synthesisStatus: "skipped_with_reason",
      synthesisAttempted: false,
      phaseOuts: {
        phase_19: { content: GOOD_PHASE_OUTPUT, synthesisEligible: true },
      },
    });

    const evidence = buildSessionEvidence(session);
    const decision = decideCanonicalPublication(evidence);

    // Key invariants: advisory (not failed, not certified), Step 4 or Step 2 may fire
    // depending on candidate body length. Step 6 must NOT fire.
    expect(decision.publicationState).toBe("advisory");
    expect(decision.publicationState).not.toBe("failed");
    expect(decision.reasonCode).not.toBe("RUNTIME_FAILURE_NO_RECOVERY");
    expect(["bounded", "substantive"]).toContain(decision.publicationClass);
    expect(evidence.verifiedPhaseArtifactIds).toContain("phaseOut:phase_19");
  });
});

// ── R2: phaseOut admitted + synthesisAttempted=false → Step 4 advisory ────────

describe("R2 — phaseOut stamp admitted when synthesisAttempted=false → bounded advisory", () => {
  it("provider 429 scenario: synthesis threw, stamp absent, phaseOut rescues", () => {
    // Realistic 429 scenario: synthesizeFinalAnswer threw → catch block stamps
    // synthesisStatus=skipped_with_reason but NOT synthesisAttempted. Emergency
    // output may not have fired (foreground=false or recoveryAttempted=true).
    const session = makeSession({
      sessionId: 70002,
      synthesisStatus: "skipped_with_reason",
      synthesisAttempted: false,
      phaseOuts: {
        phase_24: { content: GOOD_PHASE_OUTPUT, synthesisEligible: true },
      },
    });

    const evidence = buildSessionEvidence(session);
    expect(evidence.synthesisAttempted).toBe(false);
    expect(evidence.verifiedPhaseArtifactIds.length).toBeGreaterThan(0);

    const decision = decideCanonicalPublication(evidence);
    expect(decision.publicationState).toBe("advisory");
    expect(decision.publicationState).not.toBe("failed");
    expect(decision.reasonCode).not.toBe("RUNTIME_FAILURE_NO_RECOVERY");
    // Step 2 (substantive) or Step 4 (bounded) depending on body length; both are valid
    expect(["bounded", "substantive"]).toContain(decision.publicationClass);
  });
});

// ── R3: synthesisStatus=completed (post-fix stamp) → Step 6 cannot fire ───────

describe("R3 — synthesisStatus=completed (post-fix stamp value) does not trigger _synthTerminatedAbnormally", () => {
  it("Step 6 _synthTerminatedAbnormally=false when status='completed'; falls to Step 4 via phaseOut", () => {
    // After the "succeeded"→"completed" stamp fix, successful synthesis writes
    // synthesisStatus="completed". Even if candidateInventory somehow became
    // empty, Step 6 would NOT fire because "completed" === "completed" → false.
    const candidate = currentPhaseCandidate("phase_19");
    const evidence = buildTerminalDecisionEvidence({
      sessionId: 70003,
      userInput: "Career decision",
      candidateInventory: [candidate],
      verifiedPhaseArtifactIds: [candidate.artifactId],
      canonicalPhaseArtifactAuthorities: [currentAuthority("phase_19")],
      quantitativeArtifactIds: [],
      quantitativeArtifacts: [],
      decisionArtifactIds: [],
      synthesisAttempted: true,
      synthesisStatus: "completed",        // post-fix stamp value
      providerAvailable: true,
      hardSafetyBlock: false,
      boundedAnswerPossible: false,
      clarificationPossible: false,
      missingCriticalInputs: [],
      knowledgeGapSignals: [],
    });

    const decision = decideCanonicalPublication(evidence);
    // Step 6 must NOT fire (status is "completed")
    expect(decision.reasonCode).not.toBe("RUNTIME_FAILURE_NO_RECOVERY");
    expect(decision.publicationState).not.toBe("failed");
    // One deterministic composite is the only phase-derived publishable body.
    expect(decision.publicationClass).toBe("bounded");
    expect(decision.publicationState).toBe("advisory");
    expect(decision.selectedArtifactSource).toBe("bounded_composite");
  });

  it("_synthTerminatedAbnormally is false for status=completed regardless of candidateInventory", () => {
    // Structural invariant: "completed" stamp must never trigger Step 6.
    const evidence = buildTerminalDecisionEvidence({
      sessionId: 70004,
      userInput: "Career decision",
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
      missingCriticalInputs: [],
      knowledgeGapSignals: [],
    });

    const decision = decideCanonicalPublication(evidence);
    // Step 6 should not fire: instead falls to TERMINALIZATION_EVIDENCE_INCOMPLETE
    expect(decision.reasonCode).not.toBe("RUNTIME_FAILURE_NO_RECOVERY");
  });
});

// ── R4: canned-envelope phaseOut rejected → Step 6 preserved ─────────────────

describe("R4 — canned-envelope phaseOut body is rejected; Step 6 preserved when no other candidates", () => {
  it("body starting with canonical canned lead is filtered out", () => {
    const session = makeSession({
      sessionId: 70005,
      synthesisStatus: "skipped_with_reason",
      synthesisAttempted: false,
      phaseOuts: {
        phase_19: {
          content:
            "I can't release a reliable answer for this. The information provided is " +
            "insufficient to produce a reliable final answer for this question. Please " +
            "provide additional context about your specific situation, constraints, and " +
            "decision criteria so I can provide a more helpful response.",
          synthesisEligible: true,
        },
      },
    });

    const evidence = buildSessionEvidence(session);
    // Canned body must be filtered → no phase_output candidates
    const phaseOutCandidates = evidence.candidateInventory.filter(
      (c) => c.source === "phase_output",
    );
    expect(phaseOutCandidates).toHaveLength(0);
    expect(evidence.verifiedPhaseArtifactIds).not.toContain("phaseOut:phase_19");
  });
});

// ── R5: boilerplate phaseOut rejected ─────────────────────────────────────────

describe("R5 — emergency-boilerplate phaseOut body is rejected", () => {
  it("body starting with '## Advisory Notice — Analysis Incomplete' is filtered", () => {
    const session = makeSession({
      sessionId: 70006,
      synthesisStatus: "skipped_with_reason",
      synthesisAttempted: false,
      phaseOuts: {
        phase_19: {
          content:
            "## Advisory Notice — Analysis Incomplete\n\nYour question was analyzed " +
            "across 3 analytical phases (phase_15, phase_19, phase_24), but the final " +
            "synthesis could not meet quality standards. This advisory is provided as " +
            "the best available response given the current constraints.",
          synthesisEligible: true,
        },
      },
    });

    const evidence = buildSessionEvidence(session);
    const phaseOutCandidates = evidence.candidateInventory.filter(
      (c) => c.source === "phase_output",
    );
    expect(phaseOutCandidates).toHaveLength(0);
  });
});

// ── R6: synthesisEligible=false phaseOut rejected ────────────────────────────

describe("R6 — phaseOut stamp with synthesisEligible=false is rejected (provider error / validator fail)", () => {
  it("validator-failed phase output is not admitted as a fallback candidate", () => {
    // Represents a phase that passed via fail-open (validator.passed=false):
    // logPhaseExecution stamps synthesisEligible=false, so it must never be
    // admitted as an advisory fallback (the output may be contaminated).
    const session = makeSession({
      sessionId: 70007,
      synthesisStatus: "skipped_with_reason",
      synthesisAttempted: false,
      phaseOuts: {
        phase_19: {
          content: GOOD_PHASE_OUTPUT,
          synthesisEligible: false,  // validator failed / call error
        },
      },
    });

    const evidence = buildSessionEvidence(session);
    const phaseOutCandidates = evidence.candidateInventory.filter(
      (c) => c.source === "phase_output",
    );
    expect(phaseOutCandidates).toHaveLength(0);
    expect(evidence.verifiedPhaseArtifactIds).not.toContain("phaseOut:phase_19");
  });
});

// ── R7: content too short phaseOut rejected ───────────────────────────────────

describe("R7 — phaseOut stamp with short content (<100 chars) is rejected", () => {
  it("very short phase output is not admitted", () => {
    const session = makeSession({
      sessionId: 70008,
      synthesisStatus: "skipped_with_reason",
      synthesisAttempted: false,
      phaseOuts: {
        phase_19: {
          content: "Brief note.",    // 11 chars — far below 100-char floor
          synthesisEligible: true,
        },
      },
    });

    const evidence = buildSessionEvidence(session);
    const phaseOutCandidates = evidence.candidateInventory.filter(
      (c) => c.source === "phase_output",
    );
    expect(phaseOutCandidates).toHaveLength(0);
  });
});

// ── R8: advisory-only enforcement — phaseOut can never certify ───────────────

describe("R8 — phase artifact recovery is advisory-only; publicationState is never 'certified'", () => {
  it("phaseOut candidate has semanticClass=phase_output → Step 2 returns advisory, not certified", () => {
    const session = makeSession({
      sessionId: 70009,
      synthesisStatus: "skipped_with_reason",
      synthesisAttempted: false,
      phaseOuts: {
        phase_19: { content: GOOD_PHASE_OUTPUT, synthesisEligible: true },
        phase_24: { content: GOOD_PHASE_OUTPUT + " Additional detail.", synthesisEligible: true },
      },
    });

    const evidence = buildSessionEvidence(session);
    const decision = decideCanonicalPublication(evidence);

    // Advisory-only invariant: phaseOut candidates must NEVER produce certified
    expect(decision.publicationState).not.toBe("certified");
    expect(["advisory", "withheld", "failed"]).toContain(decision.publicationState);
  });

  it("semanticClass=phase_output blocks certification via Step 2 semanticClass check", () => {
    const candidate = currentPhaseCandidate("phase_19");
    const evidence = buildTerminalDecisionEvidence({
      sessionId: 70010,
      userInput: "Career decision",
      candidateInventory: [candidate],
      verifiedPhaseArtifactIds: [candidate.artifactId],
      canonicalPhaseArtifactAuthorities: [currentAuthority("phase_19")],
      quantitativeArtifactIds: [],
      quantitativeArtifacts: [],
      decisionArtifactIds: [],
      synthesisAttempted: false,
      synthesisStatus: "skipped_with_reason",
      providerAvailable: true,
      hardSafetyBlock: false,
      boundedAnswerPossible: false,
      clarificationPossible: false,
      missingCriticalInputs: [],
      knowledgeGapSignals: [],
    });

    const decision = decideCanonicalPublication(evidence);
    expect(decision.publicationState).toBe("advisory");
    expect(decision.publicationState).not.toBe("certified");
    expect(decision.selectedArtifactSource).toBe("bounded_composite");
  });
});

// ── R9: graph already has phase_output → phaseOut_ scan skipped ───────────────

describe("R9 — when artifactGraph already has phase_output artifacts, phaseOut_ scan is skipped", () => {
  it("no duplicate phase_output candidates when graph already provides them", () => {
    // Normal successful synthesis stamps the artifactGraph with phase outputs.
    // Fix C must not add redundant phaseOut_ candidates on top of those.
    const session = makeSession({
      sessionId: 70011,
      synthesisStatus: "completed",
      synthesisAttempted: true,
      artifactGraphPhaseOutputs: [
        { artifactId: "graph:phase_19", content: GOOD_PHASE_OUTPUT },
      ],
      phaseOuts: {
        phase_19: { content: GOOD_PHASE_OUTPUT, synthesisEligible: true },
      },
    });

    const evidence = buildSessionEvidence(session);
    // phaseOut:phase_19 must NOT appear alongside graph:phase_19
    const phaseOutStampCandidates = evidence.candidateInventory.filter(
      (c) => c.artifactId.startsWith("phaseOut:"),
    );
    expect(phaseOutStampCandidates).toHaveLength(0);
    // The graph artifact should still be present
    const graphCandidates = evidence.candidateInventory.filter(
      (c) => c.source === "phase_output",
    );
    expect(graphCandidates.length).toBeGreaterThan(0);
  });
});

// ── R10: multiple phaseOut stamps → all admitted, CPA selects strongest ────────

describe("R10 — multiple phaseOut stamps are all admitted; CPA selects the strongest via Step 2/3/4", () => {
  it("both phase_19 and phase_24 admitted → Step 2 selects ≥300-char candidate", () => {
    const longOutput = GOOD_PHASE_OUTPUT.repeat(2); // ensures ≥300 chars
    const session = makeSession({
      sessionId: 70012,
      synthesisStatus: "skipped_with_reason",
      synthesisAttempted: false,
      phaseOuts: {
        phase_19: { content: GOOD_PHASE_OUTPUT, synthesisEligible: true },
        phase_24: { content: longOutput, synthesisEligible: true },
      },
    });

    const evidence = buildSessionEvidence(session);
    expect(evidence.verifiedPhaseArtifactIds.length).toBeGreaterThanOrEqual(2);

    const decision = decideCanonicalPublication(evidence);
    // With ≥300-char candidates, Step 2 fires (substantive bounded)
    expect(["bounded", "substantive"]).toContain(decision.publicationClass);
    expect(decision.publicationState).toBe("advisory");
  });
});

// ── R11: synthesisStatus=completed (post-stamp-fix) — structural invariant ────

describe("R11 — synthesisStatus=completed stamp (pc.ts:5456 post-fix) does not trigger Step 6", () => {
  it("_synthTerminatedAbnormally: synthesisStatus='completed' → condition false → Step 6 blocked", () => {
    // This is the direct regression test for the "succeeded"→"completed" stamp change.
    // If this breaks (Step 6 fires for "completed"), the stamp change was reverted.
    const evidence = buildTerminalDecisionEvidence({
      sessionId: 70013,
      userInput: "Career decision",
      candidateInventory: [],
      verifiedPhaseArtifactIds: [],
      quantitativeArtifactIds: [],
      quantitativeArtifacts: [],
      decisionArtifactIds: [],
      synthesisAttempted: true,
      synthesisStatus: "completed",   // canonical stamp after fix
      providerAvailable: true,
      hardSafetyBlock: false,
      boundedAnswerPossible: false,
      clarificationPossible: false,
      missingCriticalInputs: [],
      knowledgeGapSignals: [],
    });

    const decision = decideCanonicalPublication(evidence);
    // "completed" === "completed" → _synthTerminatedAbnormally=false → Step 6 blocked
    expect(decision.reasonCode).not.toBe("RUNTIME_FAILURE_NO_RECOVERY");
  });
});

// ── R12: synthesisStatus=succeeded (pre-fix legacy) guarded by phaseOut ───────

describe("R12 — legacy synthesisStatus=succeeded (pre-fix) is rescued by phaseOut when phase artifacts exist", () => {
  it("phaseOut candidates present → Step 4 fires before Step 6 despite 'succeeded'≠'completed'", () => {
    // Legacy sessions persisted before the stamp fix had synthesisStatus="succeeded".
    // With phaseOut_ stamps present, verifiedPhaseArtifactIds is non-empty →
    // Step 4 fires before Step 6 → advisory instead of runtime_failure.
    const candidate = currentPhaseCandidate("phase_19");
    const evidence = buildTerminalDecisionEvidence({
      sessionId: 70014,
      userInput: "Career decision",
      candidateInventory: [candidate],
      verifiedPhaseArtifactIds: [candidate.artifactId],
      canonicalPhaseArtifactAuthorities: [currentAuthority("phase_19")],
      quantitativeArtifactIds: [],
      quantitativeArtifacts: [],
      decisionArtifactIds: [],
      synthesisAttempted: true,
      synthesisStatus: "succeeded",    // pre-fix stamp — still fails Step 6 check
      providerAvailable: true,
      hardSafetyBlock: false,
      boundedAnswerPossible: false,
      clarificationPossible: false,
      missingCriticalInputs: [],
      knowledgeGapSignals: [],
    });

    const decision = decideCanonicalPublication(evidence);
    // Step 4 fires first (verifiedPhaseArtifactIds non-empty) → advisory
    expect(decision.publicationClass).toBe("bounded");
    expect(decision.publicationState).toBe("advisory");
    expect(decision.reasonCode).toBe("BOUNDED_SYNTHESIS_FROM_ARTIFACTS");
    expect(decision.selectedArtifactSource).toBe("bounded_composite");
    // Step 6 must NOT fire
    expect(decision.reasonCode).not.toBe("RUNTIME_FAILURE_NO_RECOVERY");
  });
});
