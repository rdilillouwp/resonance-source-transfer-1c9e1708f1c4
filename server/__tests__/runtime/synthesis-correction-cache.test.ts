import { describe, it, expect, beforeEach } from "vitest";
import {
  applySynthesisCorrectionLayerMemoized,
  getSynthesisCorrectionCacheStats,
  resetSynthesisCorrectionCache,
} from "../../lib/runtime/synthesis-correction-cache";
import { applySynthesisCorrectionLayer } from "../../lib/runtime/synthesis-correction-layer";
import { createInitialDecisionState, type DecisionState } from "../../lib/runtime/decision-state";

function buildState(sessionId = 1): DecisionState {
  const s = createInitialDecisionState(sessionId, "Should we launch in Q4 given supply risk?", "decision");
  s.finalDecision = "Launch in Q4";
  s.primaryRisk = "Supply chain shortfall during peak demand";
  s.dominantConstraint = "Supply availability";
  s.activeConstraints = ["Supply availability", "Q4 demand window"];
  s.assumptionStatus.assumptions = [
    { id: "a1", text: "Suppliers can scale 30%", type: "operational", confidence: "medium", status: "holding", critical: true },
  ];
  s.stability.confidenceScore = 65;
  s.stability.reversalThreshold = "Supplier delivery slips by more than 14 days";
  s.execution.doThisNow = "Lock supplier capacity contracts this week";
  s.execution.commitmentVerdict = "executable";
  s.monitoring.requiredAction = "continue";
  return s;
}

describe("synthesis-correction-cache", () => {
  beforeEach(() => {
    resetSynthesisCorrectionCache();
  });

  it("returns the same result as the underlying layer on cache miss", () => {
    // Use independently-built states because the underlying layer mutates input.
    const direct = applySynthesisCorrectionLayer(buildState());
    const memoed = applySynthesisCorrectionLayerMemoized(buildState());
    expect(memoed.finalDecision).toBe(direct.finalDecision);
    expect(memoed.dominantConstraint).toBe(direct.dominantConstraint);
    expect(memoed.primaryRisk).toBe(direct.primaryRisk);
  });

  it("hits the cache on identical input", () => {
    // Fresh state per call because the layer mutates input nested fields,
    // which would otherwise change the cache key on subsequent calls.
    applySynthesisCorrectionLayerMemoized(buildState());
    applySynthesisCorrectionLayerMemoized(buildState());
    applySynthesisCorrectionLayerMemoized(buildState());
    const stats = getSynthesisCorrectionCacheStats();
    expect(stats.hits).toBe(2);
    expect(stats.misses).toBe(1);
    expect(stats.hitRate).toBeCloseTo(2 / 3, 5);
  });

  it("misses when a relevant field changes", () => {
    applySynthesisCorrectionLayerMemoized(buildState());
    const mutated = buildState();
    mutated.finalDecision = "Hold launch until Q1";
    applySynthesisCorrectionLayerMemoized(mutated);
    const stats = getSynthesisCorrectionCacheStats();
    expect(stats.misses).toBe(2);
    expect(stats.hits).toBe(0);
  });

  it("hits when an irrelevant field (sessionId/metadata) changes", () => {
    applySynthesisCorrectionLayerMemoized(buildState(1));
    const otherSession = buildState(9999);
    otherSession.metadata.phasesExecuted = 42;
    applySynthesisCorrectionLayerMemoized(otherSession);
    const stats = getSynthesisCorrectionCacheStats();
    expect(stats.hits).toBe(1);
    expect(stats.misses).toBe(1);
  });

  it("differentiates inevitable vs non-inevitable in cache key", () => {
    applySynthesisCorrectionLayerMemoized(buildState(), { decisionInevitable: false });
    applySynthesisCorrectionLayerMemoized(buildState(), { decisionInevitable: true });
    const stats = getSynthesisCorrectionCacheStats();
    expect(stats.misses).toBe(2);
  });

  it("evicts oldest entry when cache exceeds capacity", () => {
    // Generate 260 distinct states to exceed CACHE_MAX = 256.
    for (let i = 0; i < 260; i++) {
      const s = buildState();
      s.finalDecision = `Decision variant #${i}`;
      applySynthesisCorrectionLayerMemoized(s);
    }
    const stats = getSynthesisCorrectionCacheStats();
    expect(stats.size).toBeLessThanOrEqual(256);
    expect(stats.misses).toBe(260);
  });
});
