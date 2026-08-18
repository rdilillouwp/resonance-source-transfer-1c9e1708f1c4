import { describe, expect, it, vi } from "vitest";

import { readTerminalGeneration } from "../../../server/lib/runtime/output/durable-delivery-candidate";
import {
  buildTerminalDecisionEvidence,
  decideCanonicalPublication,
  persistCanonicalPublicationDecision,
  type CandidateInventoryEntry,
  type CanonicalPublicationDecision,
} from "../../../server/lib/runtime/terminal-outcome/canonical-publication-decision";
import {
  hashPublicationBody,
  type CanonicalPhaseArtifactAuthority,
} from "../../../server/lib/runtime/terminal-outcome/publication-precommit-contract";
import type { IStorage } from "../../../server/storage";

vi.mock("../../../server/lib/runtime/audit-logger", () => ({
  logSessionEvent: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("../../../server/lib/runtime/session-execution-abort", () => ({
  abortSessionExecution: vi.fn().mockReturnValue(0),
}));

const PLAN_ID = "ddc-retirement-plan";
const PLAN_REVISION = 2;
const GENERATION = 7;

// This suite replaces the obsolete A7 direct-phase DDC contract with the
// stronger unified-publication contract. Coverage mapping:
//   A7-1/A7-2/A7-9 -> a raw phase artifact is rejected before either write.
//   A7-3           -> an exact same-decision terminal receipt is idempotent.
//   A7-4           -> stale attempt/scope evidence cannot form a composite.
//   A7-5           -> the canonical terminal mirror never clears/injects DDC.
//   A7-6           -> cleanup happens before selection, hashing, and storage.
//   A7-7           -> DVC-degraded and UUID synthesis answers never touch DDC.
//   A7-8           -> terminal-generation SSOT behavior remains covered.

function completeBody(label: string): string {
  const core = [
    "## Recommendation",
    `My recommendation is to use the reversible option because ${label} must retain a safe exit if the assumptions fail.`,
    "This directly answers the career decision in the test prompt.",
    "## Dominant obligation",
    "The dominant obligation is to protect the affected people while honoring the commitments already made.",
    "## Reversal threshold",
    "The reversal threshold is contrary verified evidence; the recommendation would change if that evidence appears.",
    "## Primary risk",
    "The primary risk is making an irreversible commitment before the safeguards have been tested.",
    "## Alternative",
    "The alternative is a limited trial with a written review date and an agreed exit condition.",
  ].join("\n\n");
  const filler = " The answer stays within the supplied facts, separates assumptions from evidence, and gives a concrete checkpoint before commitment.";
  let body = core;
  while (body.length < 900) body += filler;
  return body.slice(0, 900);
}

function phaseCandidate(phaseId = "phase_19"): CandidateInventoryEntry {
  const body = completeBody("the current verified phase record");
  return {
    artifactId: `phaseOut:${phaseId}`,
    source: "phase_output",
    body,
    bodyLength: body.length,
    semanticClass: "phase_output",
    deliveryEligible: true,
    exclusionReason: null,
    isSafetyCompatible: true,
    publicationRole: "evidence_only",
    provenance: {
      phaseId,
      phaseAttemptId: `attempt:${phaseId}`,
      planId: PLAN_ID,
      planRevision: PLAN_REVISION,
      routeExecutionGeneration: GENERATION,
    },
  };
}

function authority(phaseId = "phase_19"): CanonicalPhaseArtifactAuthority {
  return {
    artifactId: `phaseOut:${phaseId}`,
    phaseId,
    phaseAttemptId: `attempt:${phaseId}`,
    planId: PLAN_ID,
    planRevision: PLAN_REVISION,
    routeExecutionGeneration: GENERATION,
  };
}

function committedReceipt(payload: Record<string, unknown>) {
  return {
    disposition: "committed" as const,
    committed: true as const,
    sessionId: Number(payload.sessionId),
    canonicalPublicationDecisionId: String(payload.canonicalPublicationDecisionId),
    selectedBodySha256: String(payload.selectedBodySha256),
    terminalCommittedAt: "2026-08-18T00:00:00.000Z",
    routeExecutionGeneration: GENERATION + 1,
  };
}

function sameDecisionReceipt(payload: Record<string, unknown>) {
  return {
    disposition: "already_committed_same_decision" as const,
    committed: false as const,
    sessionId: Number(payload.sessionId),
    canonicalPublicationDecisionId: String(payload.canonicalPublicationDecisionId),
    selectedBodySha256: String(payload.selectedBodySha256),
    terminalCommittedAt: "2026-08-18T00:00:00.000Z",
    routeExecutionGeneration: GENERATION + 1,
  };
}

function synthesisCandidate(
  artifactId: string,
  label: string,
  body = completeBody(label),
): CandidateInventoryEntry {
  return {
    artifactId,
    source: "synthesis",
    body,
    bodyLength: body.length,
    semanticClass: "substantive",
    deliveryEligible: true,
    exclusionReason: null,
    isSafetyCompatible: true,
    publicationRole: "final_answer",
  };
}

function storageMock(
  receiptFactory: (payload: Record<string, unknown>) => unknown = committedReceipt,
): IStorage & {
  persistTerminalTruthAtomic: ReturnType<typeof vi.fn>;
  updateSessionAdaptiveIntelligence: ReturnType<typeof vi.fn>;
} {
  return {
    persistTerminalTruthAtomic: vi.fn(async (payload: Record<string, unknown>) => receiptFactory(payload)),
    updateSessionAdaptiveIntelligence: vi.fn().mockResolvedValue(undefined),
    createAuditLog: vi.fn().mockResolvedValue({ id: 1, createdAt: new Date() }),
  } as unknown as IStorage & {
    persistTerminalTruthAtomic: ReturnType<typeof vi.fn>;
    updateSessionAdaptiveIntelligence: ReturnType<typeof vi.fn>;
  };
}

describe("phase-artifact DDC path retirement under unified publication authority", () => {
  it("rejects a raw phase_output decision before any DDC or terminal write", async () => {
    const phase = phaseCandidate();
    const evidence = buildTerminalDecisionEvidence({
      sessionId: 90001,
      userInput: "Help me make this career decision",
      candidateInventory: [phase],
      verifiedPhaseArtifactIds: [phase.artifactId],
      canonicalPhaseArtifactAuthorities: [authority()],
      synthesisStatus: "skipped_with_reason",
    });
    const rawDecision: CanonicalPublicationDecision = {
      publicationClass: "substantive",
      publicationState: "advisory",
      selectedArtifactId: phase.artifactId,
      selectedArtifactSource: "phase_output",
      selectedBody: phase.body!,
      selectedBodySha256: hashPublicationBody(phase.body!),
      reasonCode: "ADVISORY_VERIFIED_PHASE_RESCUE",
      terminalStatus: "completed_with_errors",
      evidence,
      boundedBody: null,
      decidedAt: new Date().toISOString(),
    };
    const storage = storageMock();

    await expect(persistCanonicalPublicationDecision(storage, rawDecision, {
      sessionId: 90001,
    })).rejects.toThrow("raw phase_output artifacts are evidence-only");
    expect(storage.updateSessionAdaptiveIntelligence).not.toHaveBeenCalled();
    expect(storage.persistTerminalTruthAtomic).not.toHaveBeenCalled();
  });

  it("publishes only the deterministic composite and never writes a phase_artifact_rescue DDC", async () => {
    const phase = phaseCandidate();
    const decision = decideCanonicalPublication(buildTerminalDecisionEvidence({
      sessionId: 90002,
      userInput: "Help me make this career decision",
      candidateInventory: [phase],
      verifiedPhaseArtifactIds: [phase.artifactId],
      canonicalPhaseArtifactAuthorities: [authority()],
      synthesisAttempted: false,
      synthesisStatus: "skipped_with_reason",
    }));
    expect(decision.selectedArtifactSource).toBe("bounded_composite");
    const storage = storageMock();

    await persistCanonicalPublicationDecision(storage, decision, { sessionId: 90002 });

    expect(storage.updateSessionAdaptiveIntelligence).not.toHaveBeenCalled();
    expect(storage.persistTerminalTruthAtomic).toHaveBeenCalledTimes(1);
    const payload = storage.persistTerminalTruthAtomic.mock.calls[0][0] as Record<string, unknown>;
    expect(hashPublicationBody(String(payload.finalAnswer))).toBe(payload.selectedBodySha256);
    const mirror = payload.mirror as Record<string, unknown>;
    expect(mirror.advisoryRecoveryCause).not.toBe(
      "fix_c_phase_artifact_recovery",
    );
    expect(mirror).not.toHaveProperty("durableDeliveryCandidate");
    expect(JSON.stringify(payload)).not.toContain('"durableDeliveryCandidate":null');
  });

  it("does not construct a composite from a stale phase attempt", () => {
    const phase = phaseCandidate();
    phase.provenance = { ...phase.provenance, phaseAttemptId: "stale-attempt" };
    const decision = decideCanonicalPublication(buildTerminalDecisionEvidence({
      sessionId: 90003,
      userInput: "Help me make this career decision",
      candidateInventory: [phase],
      verifiedPhaseArtifactIds: [phase.artifactId],
      canonicalPhaseArtifactAuthorities: [authority()],
      synthesisAttempted: false,
      synthesisStatus: "skipped_with_reason",
    }));

    expect(decision.selectedArtifactId).toBeNull();
    expect(decision.publicationState).toBe("failed");
  });

  it("does not construct a composite from a stale route generation", () => {
    const phase = phaseCandidate();
    phase.provenance = {
      ...phase.provenance,
      routeExecutionGeneration: GENERATION - 1,
    };
    const decision = decideCanonicalPublication(buildTerminalDecisionEvidence({
      sessionId: 90006,
      userInput: "Help me make this career decision",
      candidateInventory: [phase],
      verifiedPhaseArtifactIds: [phase.artifactId],
      canonicalPhaseArtifactAuthorities: [authority()],
      synthesisAttempted: false,
      synthesisStatus: "skipped_with_reason",
    }));

    expect(decision.selectedArtifactId).toBeNull();
    expect(decision.publicationState).toBe("failed");
  });

  it("persists a complete synthesis candidate without touching the retired DDC path", async () => {
    const body = completeBody("the completed synthesis");
    const synthesis = synthesisCandidate(
      "3cc915e5-28de-454d-8706-fb9f76fe8ce5",
      "the completed synthesis",
      body,
    );
    const decision = decideCanonicalPublication(buildTerminalDecisionEvidence({
      sessionId: 90004,
      userInput: "Help me make this career decision",
      candidateInventory: [synthesis],
      synthesisAttempted: true,
      synthesisStatus: "completed",
    }));
    const storage = storageMock();

    await persistCanonicalPublicationDecision(storage, decision, { sessionId: 90004 });

    expect(storage.updateSessionAdaptiveIntelligence).not.toHaveBeenCalled();
    expect(storage.persistTerminalTruthAtomic).toHaveBeenCalledTimes(1);
  });

  it("keeps DVC-degraded final answers on the common commit path without creating a DDC", async () => {
    const synthesis = synthesisCandidate("synthesis:dvc-degraded", "the DVC-degraded synthesis");
    const decision = decideCanonicalPublication(buildTerminalDecisionEvidence({
      sessionId: 90007,
      userInput: "Help me make this career decision",
      candidateInventory: [synthesis],
      synthesisAttempted: true,
      synthesisStatus: "completed",
      dvcNotCertified: true,
    }));
    const storage = storageMock();

    await persistCanonicalPublicationDecision(storage, decision, { sessionId: 90007 });

    expect(storage.updateSessionAdaptiveIntelligence).not.toHaveBeenCalled();
    expect(storage.persistTerminalTruthAtomic).toHaveBeenCalledTimes(1);
    const payload = storage.persistTerminalTruthAtomic.mock.calls[0][0] as Record<string, unknown>;
    expect(payload.publicationReasonCode).toBe("ADVISORY_DVC_NOT_CERTIFIED");
    expect(JSON.stringify(payload)).not.toContain("durableDeliveryCandidate");
  });

  it("accepts only an exact same-decision receipt as an idempotent retry", async () => {
    const synthesis = synthesisCandidate("synthesis:idempotent", "the retried synthesis");
    const decision = decideCanonicalPublication(buildTerminalDecisionEvidence({
      sessionId: 90008,
      userInput: "Help me make this career decision",
      candidateInventory: [synthesis],
      synthesisAttempted: true,
      synthesisStatus: "completed",
    }));
    const storage = storageMock(sameDecisionReceipt);

    await expect(
      persistCanonicalPublicationDecision(storage, decision, { sessionId: 90008 }),
    ).resolves.toMatchObject({
      sessionId: 90008,
      canonicalPublicationDecisionId: decision.canonicalPublicationDecisionId,
    });
    expect(storage.persistTerminalTruthAtomic).toHaveBeenCalledTimes(1);
    expect(storage.updateSessionAdaptiveIntelligence).not.toHaveBeenCalled();
  });

  it("seals the post-cleanup body and persists that exact hash", async () => {
    const userInput = "I was offered a 15% equity stake. Help me make this career decision.";
    const rawBody = completeBody("the user's equity stake (inferred estimate: 15%)");
    const synthesis = synthesisCandidate("synthesis:cleanup", "unused", rawBody);
    const decision = decideCanonicalPublication(buildTerminalDecisionEvidence({
      sessionId: 90009,
      userInput,
      candidateInventory: [synthesis],
      synthesisAttempted: true,
      synthesisStatus: "completed",
    }));

    expect(decision.selectedBody).not.toContain("inferred estimate: 15%");
    expect(decision.selectedBodySha256).toBe(hashPublicationBody(decision.selectedBody!));
    const storage = storageMock();
    await persistCanonicalPublicationDecision(storage, decision, { sessionId: 90009 });

    const payload = storage.persistTerminalTruthAtomic.mock.calls[0][0] as Record<string, unknown>;
    expect(payload.finalAnswer).toBe(decision.selectedBody);
    expect(payload.selectedBodySha256).toBe(decision.selectedBodySha256);
    expect(hashPublicationBody(String(payload.finalAnswer))).toBe(payload.selectedBodySha256);
  });

  it("treats a storage conflict receipt as failure, not a completed publication", async () => {
    const body = completeBody("the completed synthesis");
    const decision = decideCanonicalPublication(buildTerminalDecisionEvidence({
      sessionId: 90005,
      userInput: "Help me make this career decision",
      candidateInventory: [{
        artifactId: "synthesis:conflict",
        source: "synthesis",
        body,
        bodyLength: body.length,
        semanticClass: "substantive",
        deliveryEligible: true,
        exclusionReason: null,
        isSafetyCompatible: true,
        publicationRole: "final_answer",
      }],
      synthesisAttempted: true,
      synthesisStatus: "completed",
    }));
    const storage = storageMock((payload) => ({
      disposition: "conflict",
      committed: false,
      sessionId: Number(payload.sessionId),
      canonicalPublicationDecisionId: String(payload.canonicalPublicationDecisionId),
      selectedBodySha256: String(payload.selectedBodySha256),
      conflictReason: "existing_decision_differs",
      existingCanonicalPublicationDecisionId: "different-decision",
      existingSelectedBodySha256: null,
    }));

    await expect(persistCanonicalPublicationDecision(storage, decision, {
      sessionId: 90005,
    })).rejects.toThrow("terminal decision conflict");
  });
});

describe("terminal generation SSOT retained after DDC retirement", () => {
  it("returns the routeExecutionGeneration number", () => {
    expect(readTerminalGeneration({ routeExecutionGeneration: 7 })).toBe(7);
    expect(readTerminalGeneration({ routeExecutionGeneration: 0 })).toBe(0);
  });

  it("returns zero when the generation is absent or not numeric", () => {
    expect(readTerminalGeneration({})).toBe(0);
    expect(readTerminalGeneration({ routeExecutionGeneration: null })).toBe(0);
    expect(readTerminalGeneration({ routeExecutionGeneration: "3" })).toBe(0);
  });
});
