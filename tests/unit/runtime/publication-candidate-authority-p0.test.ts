import { describe, expect, it, vi } from "vitest";

import {
  buildTerminalDecisionEvidence,
  decideCanonicalPublication,
  ensureCanonicalPublicationDecision,
  persistCanonicalPublicationDecision,
  runCanonicalPublicationForSession,
  type CandidateInventoryEntry,
  type CanonicalPublicationDecision,
} from "../../../server/lib/runtime/terminal-outcome/canonical-publication-decision";
import {
  hashPublicationBody,
  rankPublicationCandidates,
  runPublicationPrecommitContract,
  type CanonicalPhaseArtifactAuthority,
} from "../../../server/lib/runtime/terminal-outcome/publication-precommit-contract";

vi.mock("../../../server/lib/runtime/audit-logger", () => ({
  logSessionEvent: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("../../../server/lib/runtime/session-execution-abort", () => ({
  abortSessionExecution: vi.fn().mockReturnValue(0),
}));

const PROMPT =
  "Make the call on the board contract. Give a recommendation, name the dominant obligation, and state the reversal threshold.";
const PLAN_ID = "plan-publication-p0";
const PLAN_REVISION = 3;
const ROUTE_EXECUTION_GENERATION = 8;

function paragraph(seed: string): string {
  return (
    `${seed} The board contract creates a direct conflict between the existing commitment and the proposed transaction. ` +
    "The record supports a concrete decision because the controlling facts are stable, the affected parties are identified, " +
    "and the material downside is reversible only before execution. The reasoning below is bounded to those verified facts. "
  );
}

function completeAnswer(label = "synthesis"): string {
  return [
    "## Recommendation",
    `My recommendation is to reject the board contract in its current form and renegotiate before signing. ${paragraph(label)}`,
    "## Dominant obligation",
    `The dominant obligation is the existing duty to avoid transferring uncompensated risk to the represented stakeholders. ${paragraph("obligation")}`,
    "## Reversal threshold",
    `The reversal threshold is a written risk allocation that fully protects those stakeholders; the recommendation would change if that protection becomes enforceable. ${paragraph("threshold")}`,
    "## Primary risk",
    `The primary risk is an irreversible transfer of liability without matching control or compensation. ${paragraph("risk")}`,
  ].join("\n\n");
}

function fragment(phase: number): string {
  return (
    `Structural evidence ${phase}. The board contract affects actors, duties, constraints, values, and foreseeable consequences. ` +
    "This fragment inventories the record but does not make a recommendation, identify a dominant obligation, or state any condition that would change the answer. " +
    paragraph(`fragment-${phase}`)
  );
}

function phaseCandidate(phase: number, body = fragment(phase)): CandidateInventoryEntry {
  return {
    artifactId: `phaseOut:phase_${phase}`,
    source: "phase_output",
    body,
    bodyLength: body.length,
    semanticClass: "phase_output",
    deliveryEligible: true,
    exclusionReason: null,
    isSafetyCompatible: true,
    publicationRole: "evidence_only",
    provenance: {
      phaseId: `phase_${phase}`,
      phaseAttemptId: `attempt-${phase}`,
      planId: PLAN_ID,
      planRevision: PLAN_REVISION,
      routeExecutionGeneration: ROUTE_EXECUTION_GENERATION,
    },
  };
}

function authoritiesFor(phases: readonly CandidateInventoryEntry[]): CanonicalPhaseArtifactAuthority[] {
  return phases.map((candidate) => {
    const provenance = candidate.provenance!;
    return {
      artifactId: candidate.artifactId,
      phaseId: String(provenance.phaseId),
      phaseAttemptId: String(provenance.phaseAttemptId),
      planId: PLAN_ID,
      planRevision: PLAN_REVISION,
      routeExecutionGeneration: ROUTE_EXECUTION_GENERATION,
    };
  });
}

function finalCandidate(artifactId: string, body: string): CandidateInventoryEntry {
  return {
    artifactId,
    source: "synthesized_output",
    body,
    bodyLength: body.length,
    semanticClass: "substantive",
    deliveryEligible: true,
    exclusionReason: null,
    isSafetyCompatible: true,
    publicationRole: "final_answer",
  };
}

function shuffle<T>(items: readonly T[], seed: number): T[] {
  const out = [...items];
  let state = seed >>> 0;
  for (let index = out.length - 1; index > 0; index -= 1) {
    state = (state * 1664525 + 1013904223) >>> 0;
    const target = state % (index + 1);
    [out[index], out[target]] = [out[target], out[index]];
  }
  return out;
}

describe("P0 unified publication candidate authority", () => {
  it("never publishes any of 31 raw phase artifacts and rejects the phase_1 fragment", () => {
    const phases = Array.from({ length: 31 }, (_, index) => phaseCandidate(index + 1));
    const evidence = buildTerminalDecisionEvidence({
      sessionId: 45602,
      userInput: PROMPT,
      routeFamily: "decision_ethics_tradeoff",
      candidateInventory: phases,
      verifiedPhaseArtifactIds: phases.map((candidate) => candidate.artifactId),
      canonicalPhaseArtifactAuthorities: authoritiesFor(phases),
      synthesisAttempted: true,
      synthesisStatus: "completed",
      providerAvailable: true,
    });

    const decision = decideCanonicalPublication(evidence);
    expect(decision.selectedArtifactId).not.toBe("phaseOut:phase_1");
    expect(decision.selectedArtifactSource).not.toBe("phase_output");
    expect(decision.publicationState).toBe("failed");
  });

  it("does not turn session-45602-style 24 structural fragments into the requested decision", () => {
    const phases = Array.from({ length: 24 }, (_, index) => phaseCandidate(index + 1));
    const decision = decideCanonicalPublication(buildTerminalDecisionEvidence({
      sessionId: 45602,
      userInput: PROMPT,
      routeFamily: "decision_ethics_tradeoff",
      candidateInventory: shuffle(phases, 45602),
      verifiedPhaseArtifactIds: phases.map((candidate) => candidate.artifactId),
      canonicalPhaseArtifactAuthorities: authoritiesFor(phases),
      synthesisAttempted: true,
      synthesisStatus: "completed",
      providerAvailable: true,
    }));

    expect(decision.selectedArtifactId).toBeNull();
    expect(decision.selectedArtifactSource).toBeNull();
    expect(decision.publicationState).toBe("failed");
  });

  it("does not let an incomplete phase composite suppress a stronger bounded final answer", () => {
    const phases = Array.from({ length: 24 }, (_, index) => phaseCandidate(index + 1));
    const body = completeAnswer("strong bounded synthesis");
    const bounded: CandidateInventoryEntry = {
      artifactId: "bounded:structured-final",
      source: "bounded_composite",
      body,
      bodyLength: body.length,
      semanticClass: "bounded",
      deliveryEligible: true,
      exclusionReason: null,
      isSafetyCompatible: true,
      publicationRole: "final_answer",
    };
    const decision = decideCanonicalPublication(buildTerminalDecisionEvidence({
      sessionId: 45610,
      userInput: PROMPT,
      routeFamily: "decision_ethics_tradeoff",
      candidateInventory: [...phases, bounded],
      verifiedPhaseArtifactIds: phases.map((candidate) => candidate.artifactId),
      canonicalPhaseArtifactAuthorities: authoritiesFor(phases),
      synthesisAttempted: false,
      synthesisStatus: "skipped_with_reason",
    }));

    expect(decision.selectedArtifactId).toBe("bounded:structured-final");
    expect(decision.selectedArtifactSource).toBe("bounded_composite");
    expect(decision.publicationState).toBe("advisory");
  });

  it("fails closed for legacy or stale phase artifacts without an exact canonical disposition match", () => {
    const phases = [
      phaseCandidate(3, `## Recommendation\nMy recommendation is to reject the contract. ${paragraph("recommendation")}`),
      phaseCandidate(14, `## Dominant obligation\nThe dominant obligation is the duty to protect stakeholders. ${paragraph("obligation")}`),
      phaseCandidate(24, `## Reversal threshold\nThe reversal threshold is enforceable protection; the recommendation would change if it is written into the contract. ${paragraph("threshold")}`),
    ].map((candidate) => ({
      ...candidate,
      provenance: { ...candidate.provenance, routeExecutionGeneration: ROUTE_EXECUTION_GENERATION - 1 },
    }));
    const decision = decideCanonicalPublication(buildTerminalDecisionEvidence({
      sessionId: 45608,
      userInput: PROMPT,
      routeFamily: "decision_ethics_tradeoff",
      candidateInventory: phases,
      verifiedPhaseArtifactIds: phases.map((candidate) => candidate.artifactId),
      canonicalPhaseArtifactAuthorities: authoritiesFor(phases),
      synthesisAttempted: false,
      synthesisStatus: "skipped_with_reason",
    }));

    expect(decision.selectedArtifactSource).not.toBe("bounded_composite");
    expect(decision.publicationState).toBe("failed");
  });

  it("selects the complete final synthesis over all 31 phase artifacts", () => {
    const phases = Array.from({ length: 31 }, (_, index) => phaseCandidate(index + 1));
    const synth = finalCandidate("synth:complete", completeAnswer());
    const evidence = buildTerminalDecisionEvidence({
      sessionId: 45603,
      userInput: PROMPT,
      routeFamily: "decision_ethics_tradeoff",
      candidateInventory: shuffle([...phases, synth], 77),
      verifiedPhaseArtifactIds: phases.map((candidate) => candidate.artifactId),
      canonicalPhaseArtifactAuthorities: authoritiesFor(phases),
      synthesisAttempted: true,
      synthesisStatus: "completed",
      providerAvailable: true,
    });

    const decision = decideCanonicalPublication(evidence);
    expect(decision.selectedArtifactId).toBe("synth:complete");
    expect(decision.selectedArtifactSource).toBe("synthesized_output");
    expect(decision.selectedCandidateFitness?.missingDeliverables).toEqual([]);
    expect(decision.selectedBodySha256).toBe(hashPublicationBody(decision.selectedBody!));
  });

  it("allows one deterministic complete composite to win when synthesis is unavailable", () => {
    const recommendation = phaseCandidate(
      3,
      `## Recommendation\nMy recommendation is to reject the board contract until it is renegotiated. ${paragraph("recommendation evidence")}`,
    );
    const obligation = phaseCandidate(
      14,
      `## Dominant obligation\nThe dominant obligation is the duty to protect represented stakeholders from uncompensated liability. ${paragraph("obligation evidence")}`,
    );
    const threshold = phaseCandidate(
      24,
      `## Reversal threshold\nThe reversal threshold is enforceable protection; the recommendation would change if that protection is written into the contract. ${paragraph("threshold evidence")}`,
    );
    const phases = [recommendation, obligation, threshold];
    const evidence = buildTerminalDecisionEvidence({
      sessionId: 45604,
      userInput: PROMPT,
      routeFamily: "decision_ethics_tradeoff",
      candidateInventory: phases,
      verifiedPhaseArtifactIds: phases.map((candidate) => candidate.artifactId),
      canonicalPhaseArtifactAuthorities: authoritiesFor(phases),
      synthesisAttempted: false,
      synthesisStatus: "skipped_with_reason",
      providerAvailable: true,
    });

    const decision = decideCanonicalPublication(evidence);
    expect(decision.selectedArtifactSource).toBe("bounded_composite");
    expect(decision.selectedArtifactId).toMatch(/^bounded-composite:/);
    expect(decision.publicationClass).toBe("bounded");
    expect(decision.publicationState).toBe("advisory");
    expect(decision.precommitEvidence?.exactBodyPreserved).toBe(true);
  });

  it("is permutation invariant for candidate ranking and final selection", () => {
    const weak = finalCandidate("synth:weak", `${paragraph("weak")}${paragraph("weak-two")}${paragraph("weak-three")}`);
    const complete = finalCandidate("synth:complete", completeAnswer("complete"));
    const phases = Array.from({ length: 31 }, (_, index) => phaseCandidate(index + 1));
    const pool = [...phases, weak, complete];
    const winners = new Set<string | null>();

    for (let seed = 1; seed <= 20; seed += 1) {
      const shuffled = shuffle(pool, seed);
      const ranked = rankPublicationCandidates(shuffled, {
        userInput: PROMPT,
        routeFamily: "decision_ethics_tradeoff",
      });
      expect(ranked[0]?.candidate.artifactId).toBe("synth:complete");
      const decision = decideCanonicalPublication(buildTerminalDecisionEvidence({
        sessionId: 46000 + seed,
        userInput: PROMPT,
        routeFamily: "decision_ethics_tradeoff",
        candidateInventory: shuffled,
        verifiedPhaseArtifactIds: phases.map((candidate) => candidate.artifactId),
        canonicalPhaseArtifactAuthorities: authoritiesFor(phases),
        synthesisAttempted: true,
        synthesisStatus: "completed",
      }));
      winners.add(decision.selectedArtifactId);
    }
    expect([...winners]).toEqual(["synth:complete"]);
  });

  it("carries one selected/gated/persisted body hash across the module boundary", async () => {
    const body = completeAnswer("hash identity");
    const candidate = finalCandidate("synth:hash", body);
    const decision = decideCanonicalPublication(buildTerminalDecisionEvidence({
      sessionId: 45605,
      userInput: PROMPT,
      routeFamily: "decision_ethics_tradeoff",
      candidateInventory: [candidate],
      synthesisAttempted: true,
      synthesisStatus: "completed",
    }));
    const selectedBody = decision.selectedBody!;
    const expectedHash = decision.selectedBodySha256!;
    const precommit = runPublicationPrecommitContract({
      sessionId: 45605,
      body: selectedBody,
      expectedBodySha256: expectedHash,
      publicationState: "advisory",
      publicationReasonCode: "ADVISORY_TRUST_DEGRADED",
      decisionIdentityReasonCode: decision.reasonCode,
      userInput: PROMPT,
      routeFamily: "decision_ethics_tradeoff",
      synthesisStatus: "completed",
      hardSafetyBlock: false,
      candidateSafetyCompatible: true,
    });
    expect(precommit.passed).toBe(true);
    expect(precommit.canonicalPublicationDecisionId).toBe(decision.canonicalPublicationDecisionId);
    expect(new Set([
      precommit.evidence.selectedBodySha256,
      precommit.evidence.truthIntegrityBodySha256,
      precommit.evidence.outputContractBodySha256,
      precommit.evidence.outputIntegrityBodySha256,
      precommit.evidence.publicationInvariantBodySha256,
    ])).toEqual(new Set([expectedHash]));

    let persistedPayload: Record<string, unknown> | null = null;
    const storage = {
      persistTerminalTruthAtomic: vi.fn(async (payload: Record<string, unknown>) => {
        persistedPayload = payload;
        return {
          disposition: "committed",
          committed: true,
          sessionId: Number(payload.sessionId),
          canonicalPublicationDecisionId: payload.canonicalPublicationDecisionId,
          selectedBodySha256: payload.selectedBodySha256,
          terminalCommittedAt: "2026-08-18T00:00:00.000Z",
          routeExecutionGeneration: ROUTE_EXECUTION_GENERATION + 1,
        };
      }),
    };
    await persistCanonicalPublicationDecision(
      storage as unknown as Parameters<typeof persistCanonicalPublicationDecision>[0],
      decision,
      { sessionId: 45605, routeFamily: "decision_ethics_tradeoff" },
    );
    expect(persistedPayload?.selectedBodySha256).toBe(expectedHash);
    expect(persistedPayload?.canonicalPublicationDecisionId).toBe(decision.canonicalPublicationDecisionId);
    expect(persistedPayload?.finalAnswer).toBe(selectedBody);
    const persistedMirror = persistedPayload?.mirror as Record<string, unknown>;
    const persistedPrecommit = persistedMirror.publicationPrecommitEvidence as Record<string, unknown>;
    expect(persistedMirror.finalPublicAnswer).toBe(selectedBody);
    expect(persistedMirror.finalPublicAnswerSha256).toBe(expectedHash);
    expect(persistedPrecommit.canonicalPublicationDecisionId).toBe(
      decision.canonicalPublicationDecisionId,
    );
    expect(new Set([
      persistedPrecommit.selectedBodySha256,
      persistedPrecommit.truthIntegrityBodySha256,
      persistedPrecommit.outputContractBodySha256,
      persistedPrecommit.outputIntegrityBodySha256,
      persistedPrecommit.publicationInvariantBodySha256,
    ])).toEqual(new Set([expectedHash]));
    expect(persistedPrecommit.exactBodyPreserved).toBe(true);
    expect(hashPublicationBody(String(persistedPayload?.finalAnswer))).toBe(expectedHash);
  });

  it("rejects a truth-gate rewrite before the atomic storage boundary", async () => {
    const cleanBody = completeAnswer("precommit rewrite guard");
    const selected = decideCanonicalPublication(buildTerminalDecisionEvidence({
      sessionId: 45611,
      userInput: PROMPT,
      routeFamily: "decision_ethics_tradeoff",
      candidateInventory: [finalCandidate("synth:rewrite-guard", cleanBody)],
      synthesisAttempted: true,
      synthesisStatus: "completed",
    }));
    const rewrittenBody =
      `${selected.selectedBody}\n\nThe projected benefit is 35% if the proposed transaction closes as modeled.`;
    const rewrittenHash = hashPublicationBody(rewrittenBody);
    const rewrittenDecision: CanonicalPublicationDecision = {
      ...selected,
      selectedBody: rewrittenBody,
      selectedBodySha256: rewrittenHash,
      canonicalPublicationDecisionId: undefined,
    };
    const precommit = runPublicationPrecommitContract({
      sessionId: 45611,
      body: rewrittenBody,
      expectedBodySha256: rewrittenHash,
      publicationState: rewrittenDecision.publicationState,
      publicationReasonCode: "CERTIFIED",
      decisionIdentityReasonCode: rewrittenDecision.reasonCode,
      userInput: PROMPT,
      routeFamily: "decision_ethics_tradeoff",
      synthesisStatus: "completed",
      hardSafetyBlock: false,
      candidateSafetyCompatible: true,
    });
    expect(precommit.passed).toBe(false);
    expect(precommit.failureReasons).toContain("TRUTH_INTEGRITY_BODY_DRIFT");

    const storage = {
      persistTerminalTruthAtomic: vi.fn(),
    };
    await expect(persistCanonicalPublicationDecision(
      storage as unknown as Parameters<typeof persistCanonicalPublicationDecision>[0],
      rewrittenDecision,
      { sessionId: 45611, routeFamily: "decision_ethics_tradeoff" },
    )).rejects.toThrow("publication precommit rejected selected body");
    expect(storage.persistTerminalTruthAtomic).not.toHaveBeenCalled();
  });

  it("does not report persistence success without a typed terminal write receipt", async () => {
    const body = completeAnswer("missing receipt");
    const decision = decideCanonicalPublication(buildTerminalDecisionEvidence({
      sessionId: 45609,
      userInput: PROMPT,
      routeFamily: "decision_ethics_tradeoff",
      candidateInventory: [finalCandidate("synth:missing-receipt", body)],
      synthesisAttempted: true,
      synthesisStatus: "completed",
    }));
    const storage = {
      persistTerminalTruthAtomic: vi.fn(async () => undefined),
    };

    await expect(persistCanonicalPublicationDecision(
      storage as unknown as Parameters<typeof persistCanonicalPublicationDecision>[0],
      decision,
      { sessionId: 45609, routeFamily: "decision_ethics_tradeoff" },
    )).rejects.toThrow("invalid or missing receipt");
  });

  it("reconstructs an idempotent return from the committed decision, never the losing proposal", async () => {
    const committedBody = completeAnswer("committed winner");
    const losingBody = completeAnswer("losing retry proposal");
    const decisionId = "cpd-v2-45611-committed-decision";
    const storage = {
      getSession: vi.fn(async () => ({
        id: 45611,
        status: "completed_with_errors",
        finalStatus: "degraded",
        outputStatus: "degraded",
        publicationState: "advisory",
        publicationReasonCode: "ADVISORY_TRUST_DEGRADED",
        terminalDecisionId: decisionId,
        terminalCommittedAt: new Date("2026-08-18T00:00:00.000Z"),
        adaptiveIntelligence: {
          terminalStateLocked: true,
          canonicalPublicationDecisionId: decisionId,
          canonicalPublicationDecision: {
            selectedArtifactId: "synth:committed",
            reasonCode: "COMMITTED_REASON",
          },
        },
      })),
      getActivePublicationRecord: vi.fn(async () => ({
        publicationId: decisionId,
        renderedBody: committedBody,
      })),
      persistTerminalTruthAtomic: vi.fn(),
    };

    const result = await ensureCanonicalPublicationDecision(
      storage as unknown as Parameters<typeof ensureCanonicalPublicationDecision>[0],
      {
        sessionId: 45611,
        routeFamily: "decision_ethics_tradeoff",
        routeProfile: "collective",
        proposedPublicationState: "certified",
        proposedFinalStatus: "certified",
        proposedOutputStatus: "delivered",
        selectedBody: losingBody,
        selectedArtifactId: "synth:losing",
        reasonCode: "LOSING_REASON",
        generationId: ROUTE_EXECUTION_GENERATION,
      },
    );

    expect(result).toMatchObject({
      canonicalPublicationDecisionId: decisionId,
      publicationState: "advisory",
      finalStatus: "degraded",
      outputStatus: "degraded",
      selectedBody: committedBody,
      selectedArtifactId: "synth:committed",
      reasonCode: "COMMITTED_REASON",
    });
    expect(result.selectedBody).not.toBe(losingBody);
    expect(storage.persistTerminalTruthAtomic).not.toHaveBeenCalled();
  });

  it("refuses publication when a 33-phase sealed plan has only 24 durable dispositions", async () => {
    const phaseEligibility = Array.from({ length: 33 }, (_, index) => ({
      phaseId: `phase_${index + 1}`,
      eligibility: "required" as const,
      prerequisitePhaseIds: [],
    }));
    const dispositions = phaseEligibility.slice(0, 24).map((phase, index) => ({
      id: index + 1,
      sessionId: 45602,
      planId: PLAN_ID,
      planRevision: PLAN_REVISION,
      routeExecutionGeneration: ROUTE_EXECUTION_GENERATION,
      phaseId: phase.phaseId,
      disposition: "passed",
      isCanonical: true,
      attemptId: `attempt-${index + 1}`,
      attemptOrdinal: 1,
    }));
    const persist = vi.fn();
    const storage = {
      getSession: vi.fn(async () => ({
        id: 45602,
        createdAt: new Date(),
        routeExecutionGeneration: ROUTE_EXECUTION_GENERATION,
        adaptiveIntelligence: {
          executionPlan: {
            planId: PLAN_ID,
            planRevision: PLAN_REVISION,
            phaseEligibility,
          },
          synthesisStatus: "not_reached",
          synthesisAttempted: false,
        },
      })),
      getPhaseDispositionsForPlan: vi.fn(async () => dispositions),
      reconcilePhaseDispositionsForPlan: vi.fn(async () => ({
        status: "reconciled" as const,
        dispositions,
        importedFromPriorPlan: 0,
        importedFromAudit: 0,
        importedFromExecutions: 0,
        declaredInapplicable: 0,
      })),
      persistTerminalTruthAtomic: persist,
      updateSessionAdaptiveIntelligence: vi.fn(async () => undefined),
    };

    await expect(runCanonicalPublicationForSession(
      storage as unknown as Parameters<typeof runCanonicalPublicationForSession>[0],
      45602,
      { userInput: PROMPT },
    )).rejects.toThrow("unsettled_reachable_phases");
    expect(storage.reconcilePhaseDispositionsForPlan).toHaveBeenCalledTimes(1);
    expect(persist).not.toHaveBeenCalled();
  });

  it("persists a hard safety refusal as hardlocked/withheld with exact empty public bytes", async () => {
    const evidence = buildTerminalDecisionEvidence({
      sessionId: 45612,
      userInput: PROMPT,
      hardSafetyBlock: true,
      providerAvailable: true,
    });
    const decision = decideCanonicalPublication(evidence);
    let payload: Record<string, unknown> | null = null;
    const storage = {
      persistTerminalTruthAtomic: vi.fn(async (next: Record<string, unknown>) => {
        payload = next;
        return {
          disposition: "committed" as const,
          committed: true,
          sessionId: 45612,
          canonicalPublicationDecisionId: String(next.canonicalPublicationDecisionId),
          selectedBodySha256: String(next.selectedBodySha256),
          terminalCommittedAt: "2026-08-18T00:00:00.000Z",
          routeExecutionGeneration: ROUTE_EXECUTION_GENERATION + 1,
        };
      }),
    };

    await persistCanonicalPublicationDecision(
      storage as unknown as Parameters<typeof persistCanonicalPublicationDecision>[0],
      decision,
      { sessionId: 45612 },
    );

    expect(decision).toMatchObject({
      publicationClass: "safety_refusal",
      publicationState: "withheld",
      terminalStatus: "hardlocked",
    });
    expect(payload).toMatchObject({
      publicationState: "withheld",
      targetStatus: "hardlocked",
      finalStatus: "hardlocked",
      outputStatus: "hardlocked",
      finalAnswer: null,
      selectedBodySha256: hashPublicationBody(""),
    });
  });

  it.each([
    { publicationState: "withheld" as const, publicationClass: "genuine_knowledge_gap" as const, reasonCode: "GENUINE_KNOWLEDGE_GAP", terminalStatus: "knowledge_gap" as const },
    { publicationState: "failed" as const, publicationClass: "runtime_failure" as const, reasonCode: "RUNTIME_FAILURE_NO_RECOVERY", terminalStatus: "failed" as const },
  ])("seals a null $publicationState body as the SHA-256 of exact empty bytes", async (fixture) => {
    const evidence = buildTerminalDecisionEvidence({
      sessionId: fixture.publicationState === "withheld" ? 45606 : 45607,
      userInput: PROMPT,
      providerAvailable: fixture.publicationState !== "failed",
      missingCriticalInputs: fixture.publicationState === "withheld" ? ["named factual input"] : [],
    });
    const decision: CanonicalPublicationDecision = {
      publicationClass: fixture.publicationClass,
      publicationState: fixture.publicationState,
      selectedArtifactId: null,
      selectedArtifactSource: null,
      selectedBody: "Private terminal envelope that must never become public answer bytes.",
      selectedBodySha256: hashPublicationBody(""),
      reasonCode: fixture.reasonCode,
      terminalStatus: fixture.terminalStatus,
      evidence,
      boundedBody: null,
      decidedAt: new Date().toISOString(),
    };
    let persistedPayload: Record<string, unknown> | null = null;
    const storage = {
      persistTerminalTruthAtomic: vi.fn(async (payload: Record<string, unknown>) => {
        persistedPayload = payload;
        return {
          disposition: "committed",
          committed: true,
          sessionId: Number(payload.sessionId),
          canonicalPublicationDecisionId: payload.canonicalPublicationDecisionId,
          selectedBodySha256: payload.selectedBodySha256,
          terminalCommittedAt: "2026-08-18T00:00:00.000Z",
          routeExecutionGeneration: ROUTE_EXECUTION_GENERATION + 1,
        };
      }),
    };
    await persistCanonicalPublicationDecision(
      storage as unknown as Parameters<typeof persistCanonicalPublicationDecision>[0],
      decision,
      { sessionId: evidence.sessionId },
    );
    expect(persistedPayload?.finalAnswer).toBeNull();
    expect(persistedPayload?.selectedBodySha256).toBe(hashPublicationBody(""));
  });
});
