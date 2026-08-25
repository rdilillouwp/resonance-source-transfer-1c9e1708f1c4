import { beforeAll, describe, expect, it } from "vitest";
import { createHash } from "node:crypto";
import { storage } from "../../server/storage";
import { terminalizeNoViableCandidate } from "../../server/lib/runtime/no-viable-candidate-terminalizer";

let protocolId: number;

beforeAll(async () => {
  const protocol = await storage.createProtocol({
    name: "No viable candidate canonical terminalization integration",
    version: "1.0",
    description: "H10 canonical withheld regression fixture",
    definition: { phases: [{ id: "phase_1", name: "Phase 1" }] },
  });
  protocolId = protocol.id;
});

describe("H10 canonical no-viable terminalization", () => {
  it("atomically persists withheld terminal truth and the exact root cause", async () => {
    const session = await storage.createSession({
      protocolId,
      provider: "openai",
      status: "in_progress",
    });
    await storage.updateSessionAdaptiveIntelligence(session.id, {
      routeFamilyUnavailableReason: "no_viable_phase_candidates_test",
      userInput: "test input",
    });

    const result = await terminalizeNoViableCandidate({
      storage,
      sessionId: session.id,
      source: "integration_h10",
      userInput: "test input",
      synthesisDisposition: "not_started_no_candidates",
      degradedRequiredPhases: [],
    });

    expect(result.publicationState).toBe("withheld");
    expect(result.reasonCode).toBe("WITHHELD_EMPTY_OR_INVALID");
    expect(result.canonicalPublicationDecisionId).toBeTruthy();

    const after = await storage.getSession(session.id);
    expect(after).not.toBeNull();
    expect(after!.status).toBe("knowledge_gap");
    expect(after!.publicationState).toBe("withheld");
    expect(after!.publicationReasonCode).toBe("WITHHELD_EMPTY_OR_INVALID");
    expect(after!.withholdReason).toBe("NO_VIABLE_PHASE_CANDIDATES");
    expect(after!.finalStatus).toBe("knowledge_gap");
    expect(after!.outputStatus).toBe("withheld");
    expect(after!.synthesizedOutput).toBeNull();
    expect(after!.synthesizedOutputStale).toBe(true);
    expect(after!.terminalDecisionId).toBe(result.canonicalPublicationDecisionId);
    expect(after!.terminalDecisionBodySha256).toBe(createHash("sha256").update("", "utf8").digest("hex"));
    expect(after!.terminalCommittedAt).toBeInstanceOf(Date);
    expect(after!.terminalCommitSource).toBeTruthy();

    const ai = (after!.adaptiveIntelligence ?? {}) as Record<string, unknown>;
    expect(ai.terminalStateLocked).toBe(true);
    expect(ai.canonicalPublicationDecisionId).toBe(result.canonicalPublicationDecisionId);
    expect(ai.noViableCandidateDeclared).toBe(true);
    expect((ai.noUsableAnswerReason as { code?: string } | undefined)?.code).toBe("NO_VIABLE_PHASE_CANDIDATES");
    expect(ai.humanEvaluationRequired).toBe(true);
    expect(ai.humanEvaluationReason).toBe("NO_VIABLE_PHASE_CANDIDATES");
    expect(ai.noViableCandidateTerminalizedAt).toBeTruthy();
    expect(ai.noViableCandidateTerminalizationSource).toBe("integration_h10");
    expect(ai.noViableCandidateTerminalizationFallbackUsed).toBe(false);
    expect(ai.synthesisAttempted).toBe(false);
    expect(ai.synthesisStatus).toBe("skipped_with_reason");
    expect(ai.synthesisSkippedReason).toBe("NO_VIABLE_PHASE_CANDIDATES");
  });
});
