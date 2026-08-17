import { describe, it, expect } from "vitest";
import {
  createArtifactGraph,
  appendArtifact,
  updateArtifactStatus,
  getArtifactsByStatus,
  getArtifactById,
  getArtifactLineage,
  withArtifactGraphTracking,
  appendArtifactToCurrentGraph,
} from "../../server/lib/runtime/artifact-graph";

// ── Task #2384 — Session Artifact Graph regression tests ─────────────────────
//
// These tests exercise the pure helper functions in artifact-graph.ts.
// They do NOT invoke the synthesizer or any I/O — integration wiring in
// final-answer-synthesizer.ts and persist-terminal-outcome.ts is exercised
// by end-to-end integration tests elsewhere.

describe("Session Artifact Graph — Task #2384", () => {

  // T1: Synthesis produces an artifact; foqg_rejected status replaces the
  // legacy foqgRejectedSynthesisForRecovery field.
  it("T1: synthesis artifact created; foqg_rejected artifact replaces foqgRejectedSynthesisForRecovery", () => {
    const graph = createArtifactGraph(99);

    const synthId = appendArtifact(graph, {
      producer: "synthesis",
      content: "Primary synthesis output body",
      status: "produced",
      planId: "plan-001",
    });

    expect(getArtifactsByStatus(graph, "produced")).toHaveLength(1);
    expect(getArtifactsByStatus(graph, "foqg_rejected")).toHaveLength(0);

    updateArtifactStatus(graph, synthId, "foqg_rejected", "quality_gate_failed");

    const rejected = getArtifactsByStatus(graph, "foqg_rejected");
    expect(rejected).toHaveLength(1);
    expect(rejected[0].content).toBe("Primary synthesis output body");
    expect(rejected[0].status).toBe("foqg_rejected");
    expect(rejected[0].reason).toBe("quality_gate_failed");

    expect(getArtifactsByStatus(graph, "produced")).toHaveLength(0);
  });

  // T2: Recovery creates a derived artifact with parentArtifactId pointing to
  // the origin (replaces legacy foqgRejectedSynthesisForRecovery pointer).
  it("T2: recovery creates derived artifact with parentArtifactId", () => {
    const graph = createArtifactGraph(99);

    const originId = appendArtifact(graph, {
      producer: "synthesis",
      content: "Original synthesis that was rejected",
      status: "foqg_rejected",
      reason: "quality_gate_failed",
      planId: "plan-001",
    });

    const recoveryId = appendArtifact(graph, {
      producer: "recovery",
      content: "Recovery synthesis output",
      status: "produced",
      parentArtifactId: originId,
      planId: "plan-001",
    });

    const recovery = getArtifactById(graph, recoveryId);
    expect(recovery).not.toBeNull();
    expect(recovery!.parentArtifactId).toBe(originId);
    expect(recovery!.producer).toBe("recovery");
    expect(recovery!.content).toBe("Recovery synthesis output");

    const origin = getArtifactById(graph, originId);
    expect(origin!.producer).toBe("synthesis");
    expect(origin!.status).toBe("foqg_rejected");
  });

  // T3: Artifact content is never modified after creation.
  // updateArtifactStatus is the only permitted mutation — content stays sealed.
  it("T3: content is immutable after creation; only status and reason update", () => {
    const graph = createArtifactGraph(99);

    const id = appendArtifact(graph, {
      producer: "synthesis",
      content: "Original immutable content",
      status: "produced",
      planId: "plan-001",
    });

    const before = getArtifactById(graph, id)!;
    expect(before.content).toBe("Original immutable content");
    expect(before.status).toBe("produced");

    updateArtifactStatus(graph, id, "passed", "all_gates_passed");

    const after = getArtifactById(graph, id)!;
    expect(after.content).toBe("Original immutable content");
    expect(after.status).toBe("passed");
    expect(after.reason).toBe("all_gates_passed");

    updateArtifactStatus(graph, id, "published");

    const published = getArtifactById(graph, id)!;
    expect(published.content).toBe("Original immutable content");
    expect(published.status).toBe("published");
  });

  // T4: getArtifactLineage returns the full chain from root to leaf.
  it("T4: getArtifactLineage returns full chain ordered root-to-leaf", () => {
    const graph = createArtifactGraph(99);

    const rootId = appendArtifact(graph, {
      producer: "synthesis",
      content: "Root synthesis artifact",
      status: "foqg_rejected",
      planId: "plan-001",
    });

    const midId = appendArtifact(graph, {
      producer: "recovery",
      content: "Recovery artifact",
      status: "produced",
      parentArtifactId: rootId,
      planId: "plan-001",
    });

    const leafId = appendArtifact(graph, {
      producer: "language_sharpening",
      content: "Sharpened language artifact",
      status: "produced",
      parentArtifactId: midId,
      planId: "plan-001",
    });

    const lineage = getArtifactLineage(graph, leafId);
    expect(lineage).toHaveLength(3);
    expect(lineage[0].artifactId).toBe(rootId);
    expect(lineage[0].producer).toBe("synthesis");
    expect(lineage[1].artifactId).toBe(midId);
    expect(lineage[1].producer).toBe("recovery");
    expect(lineage[2].artifactId).toBe(leafId);
    expect(lineage[2].producer).toBe("language_sharpening");

    const rootLineage = getArtifactLineage(graph, rootId);
    expect(rootLineage).toHaveLength(1);
    expect(rootLineage[0].artifactId).toBe(rootId);

    const midLineage = getArtifactLineage(graph, midId);
    expect(midLineage).toHaveLength(2);
    expect(midLineage[0].artifactId).toBe(rootId);
    expect(midLineage[1].artifactId).toBe(midId);
  });

  // T5: getArtifactsByStatus("foqg_rejected") returns the same content previously
  // stored in foqgRejectedSynthesisForRecovery; confirms the replacement contract.
  it("T5: getArtifactsByStatus('foqg_rejected') is the structural replacement for foqgRejectedSynthesisForRecovery", () => {
    const graph = createArtifactGraph(99);

    const legacyContent = "Content that was stored in foqgRejectedSynthesisForRecovery";

    appendArtifact(graph, {
      producer: "synthesis",
      content: legacyContent,
      status: "foqg_rejected",
      reason: "quality_gate_failed",
      planId: "plan-001",
    });

    const foqgRejected = getArtifactsByStatus(graph, "foqg_rejected");
    expect(foqgRejected).toHaveLength(1);
    expect(foqgRejected[0].content).toBe(legacyContent);
    expect(foqgRejected[0].producer).toBe("synthesis");

    expect(getArtifactsByStatus(graph, "produced")).toHaveLength(0);
    expect(getArtifactsByStatus(graph, "published")).toHaveLength(0);
  });

  // T6: AsyncLocalStorage-backed withArtifactGraphTracking collects artifacts
  // from nested async calls without threading the graph through parameters.
  it("T6: withArtifactGraphTracking collects artifacts from nested calls", async () => {
    const { result, artifactGraph } = await withArtifactGraphTracking(42, async () => {
      appendArtifactToCurrentGraph({
        producer: "synthesis",
        content: "Tracked synthesis",
        status: "produced",
        planId: "plan-tracked",
      });
      appendArtifactToCurrentGraph({
        producer: "language_sharpening",
        content: "Tracked sharpening",
        status: "produced",
        planId: "plan-tracked",
      });
      return "done";
    });

    expect(result).toBe("done");
    expect(artifactGraph.sessionId).toBe(42);
    expect(artifactGraph.artifacts).toHaveLength(2);
    expect(artifactGraph.artifacts[0].producer).toBe("synthesis");
    expect(artifactGraph.artifacts[1].producer).toBe("language_sharpening");
    expect(getArtifactsByStatus(artifactGraph, "produced")).toHaveLength(2);
  });

  // T7: appendArtifactToCurrentGraph is a no-op outside a tracking context.
  it("T7: appendArtifactToCurrentGraph is no-op outside tracking context", () => {
    const result = appendArtifactToCurrentGraph({
      producer: "synthesis",
      content: "Should not be tracked",
      status: "produced",
      planId: "plan-noop",
    });
    expect(result).toBeNull();
  });

  // T9: Held-output flow — simulates the crossPhaseHeldOutputMessage write-site pattern.
  // Verifies that getArtifactsByStatus("held") returns the same content that
  // crossPhaseHeldOutputMessage would have carried, confirming structural equivalence.
  it("T9: held-output artifact is structural replacement for crossPhaseHeldOutputMessage", () => {
    const graph = createArtifactGraph(77);
    const SESSION_ID = 77;

    // Simulate synthesis producing output (would come from FAS via withArtifactGraphTracking).
    const synthId = appendArtifact(graph, {
      sessionId: SESSION_ID,
      producer: "synthesis",
      content: "Primary synthesis body — ready for delivery",
      status: "produced",
      planId: String(SESSION_ID),
    });

    // Simulate the cross-phase referee deciding to withhold: the held message text
    // is what would be stored in crossPhaseHeldOutputMessage in phase-controller.ts.
    const heldMessage = "Your request cannot be delivered because of a cross-phase contradiction (R1_RULE, R2_RULE).";
    appendArtifact(graph, {
      sessionId: SESSION_ID,
      producer: "synthesis",
      content: heldMessage,
      status: "held",
      reason: "R1_RULE, R2_RULE",
      planId: String(SESSION_ID),
    });

    // Verify: getArtifactsByStatus("held") is the canonical replacement read.
    const heldArtifacts = getArtifactsByStatus(graph, "held");
    expect(heldArtifacts).toHaveLength(1);
    expect(heldArtifacts[0].content).toBe(heldMessage);
    expect(heldArtifacts[0].reason).toBe("R1_RULE, R2_RULE");
    expect(heldArtifacts[0].producer).toBe("synthesis");

    // The primary synthesis artifact should still be "produced" — held is a separate node.
    expect(getArtifactsByStatus(graph, "produced")).toHaveLength(1);
    expect(getArtifactsByStatus(graph, "produced")[0].artifactId).toBe(synthId);
  });

  // T10: FOQG rejection + recovery lineage — simulates the foqgRejectedSynthesisForRecovery
  // write-site pattern. Verifies multi-step flow: synthesis → foqg_rejected → recovery,
  // with parentArtifactId linking the recovery artifact to the rejected ancestor.
  it("T10: foqg_rejected → recovery lineage is structural replacement for foqgRejectedSynthesisForRecovery", () => {
    const graph = createArtifactGraph(88);
    const SESSION_ID = 88;

    // Step 1: synthesis produces output.
    const initialSynthId = appendArtifact(graph, {
      sessionId: SESSION_ID,
      producer: "synthesis",
      content: "Initial synthesis body that failed the FOQG quality gate",
      status: "produced",
      planId: String(SESSION_ID),
    });

    // Step 2: FOQG delivery gate rejects the synthesis.
    // This mirrors the _foqgRejectedSynthCandidate write-site in phase-controller.ts.
    updateArtifactStatus(graph, initialSynthId, "foqg_rejected", "foqg_delivery_exclusion");

    // Confirm rejection is visible — this is what foqgRejectedSynthesisForRecovery carried.
    const rejectedArtifacts = getArtifactsByStatus(graph, "foqg_rejected");
    expect(rejectedArtifacts).toHaveLength(1);
    expect(rejectedArtifacts[0].content).toBe("Initial synthesis body that failed the FOQG quality gate");
    expect(rejectedArtifacts[0].reason).toBe("foqg_delivery_exclusion");

    // Step 3: recovery run produces a new artifact linked to the rejected ancestor.
    const recoveredContent = "Recovery synthesis body produced after FOQG rejection";
    const recoveryId = appendArtifact(graph, {
      sessionId: SESSION_ID,
      producer: "recovery",
      content: recoveredContent,
      status: "produced",
      parentArtifactId: initialSynthId,
      planId: String(SESSION_ID),
    });

    // Recovery artifact must link back to the rejected ancestor.
    const recovery = getArtifactById(graph, recoveryId);
    expect(recovery).not.toBeNull();
    expect(recovery!.parentArtifactId).toBe(initialSynthId);
    expect(recovery!.producer).toBe("recovery");
    expect(recovery!.content).toBe(recoveredContent);

    // Lineage chain: foqg_rejected root → recovery leaf, ordered root-first.
    const lineage = getArtifactLineage(graph, recoveryId);
    expect(lineage).toHaveLength(2);
    expect(lineage[0].artifactId).toBe(initialSynthId);
    expect(lineage[0].status).toBe("foqg_rejected");
    expect(lineage[1].artifactId).toBe(recoveryId);
    expect(lineage[1].status).toBe("produced");

    // Original rejected artifact content is still readable via lineage — no data loss.
    expect(lineage[0].content).toBe("Initial synthesis body that failed the FOQG quality gate");
  });

  // T11: Recovery → sharpening lineage — the language-sharpening parent resolution
  // must include recovery artifacts (producer: "recovery"), not only synthesis artifacts.
  // Mirrors the sharpening parent filter at final-answer-synthesizer.ts line ~9890.
  it("T11: sharpening parent resolution includes recovery artifacts for correct lineage", () => {
    const graph = createArtifactGraph(111);

    // Step 1: Initial synthesis fails FOQG — status updated in-place.
    const initialSynthId = appendArtifact(graph, {
      producer: "synthesis",
      content: "Initial synthesis output that failed FOQG quality gate",
      status: "produced",
      planId: "plan-111",
    });
    updateArtifactStatus(graph, initialSynthId, "foqg_rejected", "quality_gate_failed");

    // Step 2: Recovery produces a new artifact linked to the rejected ancestor.
    const recoveryId = appendArtifact(graph, {
      producer: "recovery",
      content: "Recovery synthesis output",
      status: "produced",
      parentArtifactId: initialSynthId,
      planId: "plan-111",
    });

    // Step 3: Language sharpening resolves its parent using the broadened filter
    // (producer: "synthesis" OR producer: "recovery") && status: "produced".
    // Without including "recovery", sharpeningParent would be undefined and
    // parentArtifactId would be undefined — breaking lineage on this path.
    const sharpeningParent = graph.artifacts
      .filter(a => (a.producer === "synthesis" || a.producer === "recovery") && a.status === "produced")
      .pop();

    expect(sharpeningParent).not.toBeUndefined();
    expect(sharpeningParent!.artifactId).toBe(recoveryId);
    expect(sharpeningParent!.producer).toBe("recovery");

    // Step 4: Sharpening artifact linked to the recovery parent.
    const sharpeningId = appendArtifact(graph, {
      producer: "language_sharpening",
      content: "Sharpened recovery output",
      status: "produced",
      parentArtifactId: sharpeningParent!.artifactId,
      planId: "plan-111",
    });

    // Lineage chain: foqg_rejected → recovery → language_sharpening (root-first).
    const lineage = getArtifactLineage(graph, sharpeningId);
    expect(lineage).toHaveLength(3);
    expect(lineage[0].artifactId).toBe(initialSynthId);
    expect(lineage[0].status).toBe("foqg_rejected");
    expect(lineage[1].artifactId).toBe(recoveryId);
    expect(lineage[1].producer).toBe("recovery");
    expect(lineage[2].artifactId).toBe(sharpeningId);
    expect(lineage[2].producer).toBe("language_sharpening");
  });

  // T12: FOQG delivery gate updates an existing produced artifact in-place — no duplicate node.
  // Mirrors the PC FOQG block: find most recent "produced", call updateArtifactStatus
  // instead of appending a fresh foqg_rejected node for the same content.
  it("T12: FOQG delivery gate updates existing produced artifact status without duplicate", () => {
    const graph = createArtifactGraph(112);

    // FAS synthesis produced this artifact (captured into _pc2384ArtifactGraph in PC).
    const synthId = appendArtifact(graph, {
      producer: "synthesis",
      content: "Synthesis output body ready for delivery",
      status: "produced",
      planId: "plan-112",
    });

    expect(getArtifactsByStatus(graph, "produced")).toHaveLength(1);
    expect(graph.artifacts).toHaveLength(1);

    // PC FOQG delivery block: find most recent "produced" artifact and update in-place.
    const existingProduced = graph.artifacts.filter(a => a.status === "produced").pop();
    expect(existingProduced).not.toBeUndefined();
    expect(existingProduced!.artifactId).toBe(synthId);

    updateArtifactStatus(graph, existingProduced!.artifactId, "foqg_rejected", "foqg_delivery_exclusion");

    // Status updated on the SAME node — no duplicate artifact appended.
    expect(graph.artifacts).toHaveLength(1);
    expect(getArtifactsByStatus(graph, "produced")).toHaveLength(0);
    const rejected = getArtifactsByStatus(graph, "foqg_rejected");
    expect(rejected).toHaveLength(1);
    expect(rejected[0].artifactId).toBe(synthId);
    expect(rejected[0].content).toBe("Synthesis output body ready for delivery");
    expect(rejected[0].reason).toBe("foqg_delivery_exclusion");
  });

  // T8: Cycle safety — getArtifactLineage guards against circular parentArtifactId refs.
  it("T8: getArtifactLineage is cycle-safe", () => {
    const graph = createArtifactGraph(99);

    const idA = appendArtifact(graph, {
      producer: "synthesis",
      content: "A",
      status: "produced",
      planId: "plan-001",
    });
    const idB = appendArtifact(graph, {
      producer: "recovery",
      content: "B",
      status: "produced",
      parentArtifactId: idA,
      planId: "plan-001",
    });

    const artifactA = graph.artifacts.find(a => a.artifactId === idA)!;
    // Manually create a cycle (not possible through the API) to test the guard.
    // @ts-expect-error — intentional mutation for testing the cycle-safety guard only.
    artifactA.parentArtifactId = idB;

    expect(() => getArtifactLineage(graph, idB)).not.toThrow();
    const lineage = getArtifactLineage(graph, idB);
    expect(lineage.length).toBeLessThanOrEqual(2);
  });

  // T13: Regression — "retry generated but not adopted" + FOQG rejection.
  // When a specificity retry ran but was NOT adopted (primary remains active),
  // only the primary artifact should be present. FOQG content-match must mark
  // the primary artifact as foqg_rejected, not any non-selected retry artifact.
  it("T13: FOQG content-match targets primary artifact when retry was not adopted", () => {
    const graph = createArtifactGraph(99);

    // Only the primary synthesis artifact exists (retry not adopted = not merged).
    const primaryId = appendArtifact(graph, {
      sessionId: 99,
      producer: "synthesis",
      content: "Primary output selected for delivery",
      status: "produced",
      planId: "plan-99",
    });

    // FOQG is rejecting the primary output — simulate content-match gate logic.
    const rejectedText = "Primary output selected for delivery";
    const targetArtifact =
      graph.artifacts.find(
        a => a.status === "produced" && a.content === rejectedText,
      ) ?? graph.artifacts.filter(a => a.status === "produced").pop();

    expect(targetArtifact).toBeDefined();
    expect(targetArtifact!.artifactId).toBe(primaryId);

    updateArtifactStatus(
      graph,
      targetArtifact!.artifactId,
      "foqg_rejected",
      "foqg_delivery_exclusion",
    );

    // Primary artifact transitioned; no produced artifacts remain.
    const rejected = getArtifactsByStatus(graph, "foqg_rejected");
    expect(rejected).toHaveLength(1);
    expect(rejected[0].artifactId).toBe(primaryId);
    expect(rejected[0].content).toBe(rejectedText);
    expect(graph.artifacts.filter(a => a.status === "produced")).toHaveLength(0);
  });

});
