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

});
