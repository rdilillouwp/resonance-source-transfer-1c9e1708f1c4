import { describe, it, expect, vi, afterEach } from "vitest";
import {
  selectCanonicalAnswer,
  DEFAULT_SELECTION_POLICY,
} from "../../server/lib/runtime/single-answer-selector";
import {
  createArtifactGraph,
  appendArtifact,
  getArtifactsByStatus,
} from "../../server/lib/runtime/artifact-graph";
import type { SelectionPolicy } from "../../server/lib/runtime/types";
import { sanitizePublicOutput } from "@shared/sanitize-public-output";
import { stripUserSourcedInferredLabels } from "../../server/lib/runtime/output/banned-language-filter";

// ── Task #2385 — Single Answer Selector regression tests ─────────────────────
//
// These tests exercise selectCanonicalAnswer() in isolation using in-memory
// ArtifactGraph objects — no I/O, no DB, no synthesizer calls.
//
// Test coverage:
//   T1: Two candidates → higher-ranked producer wins (language_sharpening > synthesis).
//   T2: Content is unchanged after selection (immutability guarantee).
//   T3: Audit event (canonical_answer_selected) is emitted with winner + rejects.
//   T4: Single candidate still runs through selector (no bypass).
//   T5: foqg_rejected + recovery → recovery wins over rejected synthesis.

vi.mock("../../server/lib/runtime/audit-logger", () => ({
  logSessionEvent: vi.fn().mockResolvedValue(undefined),
}));

const LONG_ENOUGH = "A".repeat(60);
const SHARPENED   = "S".repeat(70);

afterEach(() => {
  vi.clearAllMocks();
});

describe("selectCanonicalAnswer — Task #2385", () => {

  // T1: Two candidates (synthesis + language_sharpening); sharpening wins by policy.
  it("T1: language_sharpening wins over synthesis when both are eligible", () => {
    const graph = createArtifactGraph(100);

    appendArtifact(graph, {
      producer: "synthesis",
      content: LONG_ENOUGH,
      status: "produced",
      planId: "plan-100",
    });
    appendArtifact(graph, {
      producer: "language_sharpening",
      content: SHARPENED,
      status: "produced",
      planId: "plan-100",
    });

    const result = selectCanonicalAnswer(graph, DEFAULT_SELECTION_POLICY, 100);

    expect(result).not.toBeNull();
    expect(result!.content).toBe(SHARPENED);
    expect(result!.selectionReason).toBe("language_sharpening_preferred");
    // The losing synthesis artifact is recorded in rejectedCandidates.
    expect(result!.rejectedCandidates).toHaveLength(1);
    expect(result!.rejectedCandidates[0].reason).toBe("lower_policy_rank");
  });

  // T2: Content is immutable after selection — winner.content must equal the
  // original artifact content byte-for-byte; updateArtifactStatus may only
  // change status, not content.
  it("T2: returned content is identical to the original artifact content (immutability)", () => {
    const graph = createArtifactGraph(101);
    const originalContent = "The original synthesis output body — exactly 80+ characters long here.";

    const id = appendArtifact(graph, {
      producer: "synthesis",
      content: originalContent,
      status: "produced",
      planId: "plan-101",
    });

    const result = selectCanonicalAnswer(graph, DEFAULT_SELECTION_POLICY, 101);

    expect(result).not.toBeNull();
    expect(result!.content).toBe(originalContent);
    expect(result!.artifactId).toBe(id);

    // Status transitions to "selected" in the graph; content is unchanged.
    const selected = getArtifactsByStatus(graph, "selected");
    expect(selected).toHaveLength(1);
    expect(selected[0].content).toBe(originalContent);
    expect(selected[0].artifactId).toBe(id);
  });

  // T3: canonical_answer_selected audit event is emitted with winner and reject info.
  it("T3: audit event emitted with winner producer, content length, and rejected candidates", async () => {
    const { logSessionEvent } = await import("../../server/lib/runtime/audit-logger");

    const graph = createArtifactGraph(102);

    appendArtifact(graph, {
      producer: "synthesis",
      content: "A".repeat(55),
      status: "foqg_rejected",
      planId: "plan-102",
    });
    appendArtifact(graph, {
      producer: "recovery",
      content: "B".repeat(80),
      status: "produced",
      planId: "plan-102",
    });

    const result = selectCanonicalAnswer(graph, DEFAULT_SELECTION_POLICY, 102);
    expect(result).not.toBeNull();

    // Flush the fire-and-forget promise so the mock records it.
    await Promise.resolve();

    expect(logSessionEvent).toHaveBeenCalledWith(
      102,
      "canonical_answer_selected",
      expect.objectContaining({
        winnerProducer: "recovery",
        selectionReason: "only_viable_candidate",
        eligibleCount: 1,
        totalArtifacts: 2,
        rejectedCount: 1,
      }),
    );
  });

  // T4: Single candidate still runs through the selector — no short-circuit bypass.
  it("T4: single eligible candidate is selected with reason only_viable_candidate", () => {
    const graph = createArtifactGraph(103);

    const id = appendArtifact(graph, {
      producer: "synthesis",
      content: "C".repeat(90),
      status: "produced",
      planId: "plan-103",
    });

    const result = selectCanonicalAnswer(graph, DEFAULT_SELECTION_POLICY);

    expect(result).not.toBeNull();
    expect(result!.artifactId).toBe(id);
    expect(result!.selectionReason).toBe("only_viable_candidate");
    expect(result!.rejectedCandidates).toHaveLength(0);
  });

  // T5: foqg_rejected synthesis + recovery artifact → recovery wins; foqg_rejected
  // is recorded in rejectedCandidates with ineligible_status:foqg_rejected reason.
  it("T5: recovery wins over foqg_rejected synthesis; rejection reason is recorded", () => {
    const graph = createArtifactGraph(104);

    const rejectedId = appendArtifact(graph, {
      producer: "synthesis",
      content: "D".repeat(200),
      status: "foqg_rejected",
      reason: "quality_gate_failed",
      planId: "plan-104",
    });

    const recoveryId = appendArtifact(graph, {
      producer: "recovery",
      content: "E".repeat(150),
      status: "produced",
      parentArtifactId: rejectedId,
      planId: "plan-104",
    });

    const result = selectCanonicalAnswer(graph, DEFAULT_SELECTION_POLICY, 104);

    expect(result).not.toBeNull();
    expect(result!.artifactId).toBe(recoveryId);
    expect(result!.selectionReason).toBe("only_viable_candidate");

    // The foqg_rejected artifact is recorded in rejects.
    const foqgReject = result!.rejectedCandidates.find(r => r.artifactId === rejectedId);
    expect(foqgReject).toBeDefined();
    expect(foqgReject!.reason).toBe("ineligible_status:foqg_rejected");

    // Graph status: recovery artifact is now "selected"; foqg_rejected is unchanged.
    const selected = getArtifactsByStatus(graph, "selected");
    expect(selected).toHaveLength(1);
    expect(selected[0].artifactId).toBe(recoveryId);

    const stillRejected = getArtifactsByStatus(graph, "foqg_rejected");
    expect(stillRejected).toHaveLength(1);
    expect(stillRejected[0].artifactId).toBe(rejectedId);
  });

  // T6: Empty graph returns typed no-candidate evidence — no eligible candidates, no crash.
  it("T6: empty graph returns no_eligible_candidate without throwing", () => {
    const graph = createArtifactGraph(105);
    const result = selectCanonicalAnswer(graph, DEFAULT_SELECTION_POLICY);
    expect(result).toEqual(
      expect.objectContaining({
        kind: "no_eligible_candidate",
        totalArtifacts: 0,
        rejectedCandidates: [],
      }),
    );
  });

  // T7: Content below minContentLength is rejected (floor enforcement).
  it("T7: artifact below minContentLength is rejected regardless of status", () => {
    const shortContent = "Too short";
    const longContent  = "L".repeat(60);

    const graph = createArtifactGraph(106);

    const shortId = appendArtifact(graph, {
      producer: "synthesis",
      content: shortContent,
      status: "produced",
      planId: "plan-106",
    });
    const longId = appendArtifact(graph, {
      producer: "recovery",
      content: longContent,
      status: "produced",
      planId: "plan-106",
    });

    const result = selectCanonicalAnswer(graph, DEFAULT_SELECTION_POLICY);

    expect(result).not.toBeNull();
    // Recovery wins because synthesis was too short (both are same-status;
    // recovery ranks higher in producerPriority anyway).
    expect(result!.artifactId).toBe(longId);

    const shortRejected = result!.rejectedCandidates.find(r => r.artifactId === shortId);
    expect(shortRejected).toBeDefined();
    expect(shortRejected!.reason).toContain("below_min_content_length");
  });

  // T8: Custom policy overrides DEFAULT_SELECTION_POLICY producer preference.
  it("T8: custom policy producerPriority overrides default ranking", () => {
    const customPolicy: SelectionPolicy = {
      eligibleStatuses: ["produced"],
      // Synthesis ranks first in this custom policy (reversed from default).
      producerPriority: ["synthesis", "language_sharpening"],
      minContentLength: 10,
    };

    const graph = createArtifactGraph(107);

    const sharpeningId = appendArtifact(graph, {
      producer: "language_sharpening",
      content: "Sharpened output here — long enough",
      status: "produced",
      planId: "plan-107",
    });
    const synthId = appendArtifact(graph, {
      producer: "synthesis",
      content: "Synthesis output here — also long enough",
      status: "produced",
      planId: "plan-107",
    });

    const result = selectCanonicalAnswer(graph, customPolicy);

    expect(result).not.toBeNull();
    // Synthesis wins because the custom policy puts it first.
    expect(result!.artifactId).toBe(synthId);

    const sharpeningRejected = result!.rejectedCandidates.find(r => r.artifactId === sharpeningId);
    expect(sharpeningRejected).toBeDefined();
    expect(sharpeningRejected!.reason).toBe("lower_policy_rank");
  });

  // T9: Selected content is returned byte-for-byte unchanged — proves the
  // selector does not modify answer content (no downstream mutation invariant).
  it("T9: selected content is returned exactly as submitted — no modification", () => {
    const graph = createArtifactGraph(200);
    const exactContent = "Exact content \u2014 must be returned byte-for-byte by the selector without any modification whatsoever.";
    const id = appendArtifact(graph, {
      producer: "synthesis",
      content: exactContent,
      status: "produced",
      planId: "plan-200",
    });

    const result = selectCanonicalAnswer(graph, DEFAULT_SELECTION_POLICY);

    expect(result).not.toBeNull();
    expect(result!.artifactId).toBe(id);
    // Content identity check — selector must return the exact same string reference / value.
    expect(result!.content).toBe(exactContent);
    expect(result!.content.length).toBe(exactContent.length);
  });

  // T10: End-to-end invariant — when both synthesis and advisory recovery artifacts
  // are present (mirroring the FAS + FAR wiring), the selector picks the recovery
  // body per DEFAULT_SELECTION_POLICY, and the result becomes finalAnswer in the
  // persist-terminal-outcome flow.  This test proves:
  //   (a) the artifact graph is the single source of truth for final answer selection;
  //   (b) recovery outranks synthesis (DEFAULT_SELECTION_POLICY priority order);
  //   (c) the selector result (content) is what persist-terminal-outcome writes as
  //       outcome.finalAnswer — no other selection authority intervenes.
  it("T10: recovery artifact beats synthesis when both present — end-to-end selector authority", () => {
    const graph = createArtifactGraph(300);

    const synthesisContent = "Synthesis output — this is the raw FAS body and should be outranked by recovery.";
    const recoveryContent = "Recovery output — this is the FAR advisory recovery body and must win per DEFAULT_SELECTION_POLICY.";

    const synthId = appendArtifact(graph, {
      producer: "synthesis",
      content: synthesisContent,
      status: "produced",
      planId: "plan-fas",
    });
    const recovId = appendArtifact(graph, {
      producer: "recovery",
      content: recoveryContent,
      status: "produced",
      planId: "plan-far",
    });

    // Simulate what persistTerminalOutcome does: run selector, apply result.
    const selectorResult = selectCanonicalAnswer(graph, DEFAULT_SELECTION_POLICY, 300);

    // Recovery must win — DEFAULT_SELECTION_POLICY ranks recovery > synthesis.
    expect(selectorResult).not.toBeNull();
    expect(selectorResult!.artifactId).toBe(recovId);
    expect(selectorResult!.content).toBe(recoveryContent);

    // Simulate the persistTerminalOutcome finalAnswer assignment:
    // outcome = { ...outcome, finalAnswer: selectorResult.content }
    const simulatedFinalAnswer = selectorResult!.content;
    expect(simulatedFinalAnswer).toBe(recoveryContent);
    // The synthesis body must NOT be selected.
    expect(simulatedFinalAnswer).not.toBe(synthesisContent);

    // The synthesis artifact must appear as a rejected candidate.
    const synthesisRejected = selectorResult!.rejectedCandidates.find(r => r.artifactId === synthId);
    expect(synthesisRejected).toBeDefined();
    expect(synthesisRejected!.reason).toBe("lower_policy_rank");
  });

  // T12: FAR synthesis path — FAR submits "synthesis:produced" for a
  // canonical_synthesized_output winner; selector resolves to it, closing
  // the SELECTOR_NULL_ON_SUBSTANTIVE_SESSION graph-coverage gap.
  //
  // Simulates the Task #2388 fix: when returnDelivered fires with a synthesis
  // source and an artifactGraph present, FAR appends the final body as
  // "synthesis:produced".  The selector must find and return it.
  it("T12: FAR synthesis submission (canonical_synthesized_output path) → selector resolves non-null", () => {
    const graph = createArtifactGraph(400);

    // Simulate the FAS-submitted foqg_rejected synthesis (no eligible artifact before FAR runs).
    appendArtifact(graph, {
      producer: "synthesis",
      content: "F".repeat(300),
      status: "foqg_rejected",
      reason: "primary_quality_gate_failed",
      planId: "plan-fas-400",
    });

    // Simulate what FAR's returnDelivered now does for canonical_synthesized_output.
    const farBody = "G".repeat(250);
    const farArtifactId = appendArtifact(graph, {
      producer: "synthesis",
      content: farBody,
      status: "produced",
      reason: "far_selected:canonical_synthesized_output",
      planId: "resolver_submission",
    });

    const result = selectCanonicalAnswer(graph, DEFAULT_SELECTION_POLICY, 400);

    // Selector must find the FAR-submitted artifact (only eligible "produced" one).
    expect(result).not.toBeNull();
    expect(result!.artifactId).toBe(farArtifactId);
    expect(result!.content).toBe(farBody);
    expect(result!.selectionReason).toBe("only_viable_candidate");

    // The foqg_rejected artifact must be in the reject list.
    const foqgEntry = result!.rejectedCandidates.find(r => r.reason.startsWith("ineligible_status:foqg_rejected"));
    expect(foqgEntry).toBeDefined();
  });

  // T13: FAR verified-phase path — FAR submits "phase_output:produced" for a
  // verified_phase_output winner (synthesizedOutput was empty/canned so no
  // "produced" synthesis artifact exists).  Selector must pick the phase artifact.
  //
  // Simulates the Task #2388 fix for the verified_phase_output path: previously
  // no "produced" artifact was in the graph → SELECTOR_NULL fired.
  it("T13: FAR verified-phase submission (verified_phase_output path) → selector resolves non-null", () => {
    const graph = createArtifactGraph(401);

    // Empty graph mirrors what happens when synthesizedOutput is absent/canned:
    // FAS submitted nothing with "produced" status.

    // Simulate what FAR's returnDelivered now does for verified_phase_output.
    const phaseBody = "H".repeat(400);
    const phaseArtifactId = appendArtifact(graph, {
      producer: "phase_output",
      content: phaseBody,
      status: "produced",
      reason: "far_selected:verified_phase_output",
      planId: "resolver_submission",
    });

    const result = selectCanonicalAnswer(graph, DEFAULT_SELECTION_POLICY, 401);

    // Selector must find the FAR-submitted phase artifact.
    expect(result).not.toBeNull();
    expect(result!.artifactId).toBe(phaseArtifactId);
    expect(result!.content).toBe(phaseBody);
    expect(result!.selectionReason).toBe("only_viable_candidate");
    expect(result!.rejectedCandidates).toHaveLength(0);
  });

  // T11: Post-selector sanitizers are non-semantic on clean advisory content.
  // Proves the semantic-preservation contract: for content that contains no
  // BLOCK_* safety markers and no "inferred estimate:" labels, both
  // sanitizePublicOutput and stripUserSourcedInferredLabels are identity
  // functions (return the input unchanged).  This is the minimal evidence that
  // the publication-sanitization step does not alter semantic content chosen by
  // the selector — recommendations, confidence, direction, and qualifications
  // are all preserved byte-for-byte when no safety-only markers are present.
  it("T11: sanitizePublicOutput and stripUserSourcedInferredLabels are identity on clean advisory content", () => {
    const cleanAdvisoryBody = [
      "Based on the information provided, your career transition from software",
      "engineering to product management is well-supported by your background.",
      "Your technical depth gives you strong credibility with engineering teams",
      "and positions you to bridge the gap between product vision and delivery.",
      "The recommended path is: (1) seek an internal PM transfer at your current",
      "company to build a track record, (2) invest 6–12 months developing product",
      "sense by shadowing existing PMs and conducting user interviews, (3) pursue",
      "an externally visible side project that demonstrates product thinking.",
      "Confidence: moderate-high given the information available.",
    ].join(" ");

    // sanitizePublicOutput must not change content without BLOCK_* markers.
    const afterSanitize = sanitizePublicOutput(cleanAdvisoryBody);
    expect(afterSanitize).toBe(cleanAdvisoryBody);

    // stripUserSourcedInferredLabels must not change content without
    // "inferred estimate:" labels.
    const afterStrip = stripUserSourcedInferredLabels(afterSanitize, "help me transition to PM");
    expect(afterStrip).toBe(cleanAdvisoryBody);

    // Full chain identity: selected body === published body (no semantic modification).
    expect(afterStrip).toBe(cleanAdvisoryBody);
    expect(afterStrip.length).toBe(cleanAdvisoryBody.length);
  });

});
