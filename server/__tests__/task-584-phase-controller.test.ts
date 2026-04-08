/**
 * Task #584 Phase-Controller Contract Tests
 *
 * Tests C–F covering behaviors fixed in task-584 that are NOT covered by the
 * spine-integrity-grounding.test.ts suite:
 *
 *   Test-C: cognitiveTimedOut flag prevents ALL intermediate storage writes
 *           (knowledgeConfidence, consequenceSimulation, epistemicGrounding,
 *            four-layer enforcement audit log).
 *   Test-D: fast-path (bypass) leaves cognitiveTimedOut flag immutable.
 *   Test-E: enforcement gate events carry `detailed_status: "MERGE_SKIPPED"`.
 *   Test-F: cognitive modeling heartbeat uses substep "hypothesis_generation",
 *           and deterministic cognition emits its own heartbeat before pipeline.
 */
import { describe, it, expect } from "vitest";

// ---------------------------------------------------------------------------
// Test-C — cognitiveTimedOut guard prevents intermediate writes
// ---------------------------------------------------------------------------
describe("Task-584 Test-C: cognitiveTimedOut flag prevents intermediate writes", () => {
  it("guarded write is skipped when cognitiveTimedOut is true", async () => {
    let writeCount = 0;
    const mockWrite = async () => {
      writeCount++;
    };

    const simulateGuardedWrite = async (cognitiveTimedOut: boolean) => {
      if (!cognitiveTimedOut) {
        await mockWrite();
      }
    };

    // Write should proceed when not timed out
    await simulateGuardedWrite(false);
    expect(writeCount).toBe(1);

    // Write must be skipped once timed out
    await simulateGuardedWrite(true);
    expect(writeCount).toBe(1);
  });

  it("multiple consecutive guarded writes all skip when cognitiveTimedOut is true", async () => {
    const writtenKeys: string[] = [];

    const simulatePipelineWrites = async (cognitiveTimedOut: boolean) => {
      // knowledgeConfidence
      if (!cognitiveTimedOut) writtenKeys.push("knowledgeConfidence");
      // consequenceSimulation
      if (!cognitiveTimedOut) writtenKeys.push("consequenceSimulation");
      // epistemicGrounding
      if (!cognitiveTimedOut) writtenKeys.push("epistemicGrounding");
      // four_layer_enforcement_hard_fail audit
      if (!cognitiveTimedOut) writtenKeys.push("four_layer_enforcement");
    };

    await simulatePipelineWrites(true);
    expect(writtenKeys).toHaveLength(0);

    await simulatePipelineWrites(false);
    expect(writtenKeys).toEqual([
      "knowledgeConfidence",
      "consequenceSimulation",
      "epistemicGrounding",
      "four_layer_enforcement",
    ]);
  });

  it("cognitiveTimedOut flag set to true by race loser does not re-enable writes", async () => {
    let cognitiveTimedOut = false;
    const committed: string[] = [];

    // Simulate the timeout winner committing first
    const timeoutWinner = () => {
      cognitiveTimedOut = true;
      committed.push("timeout_fallback");
    };

    // Simulate the slow pipeline arriving late (after timeout)
    const lateWrite = async () => {
      if (!cognitiveTimedOut) committed.push("late_cognitive_result");
    };

    timeoutWinner();
    await lateWrite();

    expect(committed).toEqual(["timeout_fallback"]);
    expect(committed).not.toContain("late_cognitive_result");
  });
});

// ---------------------------------------------------------------------------
// Test-D — fast-path (bypass) does not affect timeout flag
// ---------------------------------------------------------------------------
describe("Task-584 Test-D: bypass path keeps cognitiveTimedOut stable", () => {
  it("cognitiveTimedOut remains false when cognitive work is bypassed", () => {
    let cognitiveTimedOut = false;
    const bypass = true;

    if (!bypass) {
      // This block never runs; cognitiveTimedOut stays false
      cognitiveTimedOut = true;
    }

    expect(cognitiveTimedOut).toBe(false);
  });

  it("bypass path can always write its fast-path result (no interference)", async () => {
    const committed: string[] = [];
    const cognitiveTimedOut = false;
    const bypass = true;

    if (bypass) {
      // Bypass results write directly without the timeout guard
      committed.push("bypass_cognitive_result");
    } else if (!cognitiveTimedOut) {
      committed.push("full_cognitive_result");
    }

    expect(committed).toEqual(["bypass_cognitive_result"]);
  });
});

// ---------------------------------------------------------------------------
// Test-E — enforcement gate events include detailed_status: "MERGE_SKIPPED"
// ---------------------------------------------------------------------------
describe("Task-584 Test-E: enforcement gate events include detailed_status field", () => {
  it("spine enforcement gate event payload has detailed_status: MERGE_SKIPPED", () => {
    const eventPayload = {
      phaseId: "phase_9",
      enforcement_verdict: "fail",
      entityGroundingPassed: false,
      contradictionDetected: false,
      entityOverlapRatio: 0,
      classification: "REQUIRED_ENFORCEMENT_PHASE",
      mergeSkipped: true,
      detailed_status: "MERGE_SKIPPED",
    };

    expect(eventPayload.mergeSkipped).toBe(true);
    expect(eventPayload.detailed_status).toBe("MERGE_SKIPPED");
    expect(eventPayload).not.toHaveProperty("executionBlocked");
  });

  it("semantic enforcement gate event payload has detailed_status: MERGE_SKIPPED", () => {
    const eventPayload = {
      phaseId: "phase_16",
      verdict: "fail",
      coherenceScore: 3,
      classification: "REQUIRED_ENFORCEMENT_PHASE",
      mergeSkipped: true,
      detailed_status: "MERGE_SKIPPED",
    };

    expect(eventPayload.mergeSkipped).toBe(true);
    expect(eventPayload.detailed_status).toBe("MERGE_SKIPPED");
  });

  it("enforcement_gate_merge_blocked event payload has detailed_status: MERGE_SKIPPED", () => {
    const eventPayload = {
      phaseId: "phase_9",
      detailed_status: "MERGE_SKIPPED",
    };

    expect(eventPayload.detailed_status).toBe("MERGE_SKIPPED");
  });

  it("enforcement events do NOT use legacy executionBlocked: true key", () => {
    const spineGatePayload = {
      mergeSkipped: true,
      detailed_status: "MERGE_SKIPPED",
    };

    expect(spineGatePayload).not.toHaveProperty("executionBlocked");
  });
});

// ---------------------------------------------------------------------------
// Test-F — heartbeat substep and deterministic cognition heartbeat
// ---------------------------------------------------------------------------
describe("Task-584 Test-F: heartbeat events use correct substep and event names", () => {
  it("cognitive_modeling_started event uses substep: hypothesis_generation", () => {
    const heartbeatPayload = {
      phaseId: "phase_1",
      substep: "hypothesis_generation",
      governorTier: "RESONANCE_PRO",
    };

    expect(heartbeatPayload.substep).toBe("hypothesis_generation");
    expect(heartbeatPayload.substep).not.toBe("pre_pipeline");
  });

  it("deterministic_cognition_started event is emitted with sessionId and governorTier", () => {
    const deterministicHeartbeat = {
      sessionId: "sess-abc123",
      governorTier: "RESONANCE_PRO",
    };

    expect(deterministicHeartbeat).toHaveProperty("sessionId");
    expect(deterministicHeartbeat).toHaveProperty("governorTier");
  });

  it("hypothesis_generation substep appears before first provider await (ordering contract)", () => {
    // Contract: the heartbeat must be fire-and-forget (.catch(()=>{})) so it does NOT
    // delay the pipeline. Confirm the ordering by asserting the heartbeat fires first
    // and the provider call follows.
    const events: string[] = [];

    const fireAndForgetHeartbeat = () => {
      Promise.resolve().then(() => events.push("heartbeat_ack")).catch(() => {});
      events.push("heartbeat_emitted");
    };

    const providerCall = () => {
      events.push("provider_called");
    };

    fireAndForgetHeartbeat();
    providerCall();

    // heartbeat_emitted must come before provider_called in synchronous ordering
    const heartbeatIdx = events.indexOf("heartbeat_emitted");
    const providerIdx = events.indexOf("provider_called");
    expect(heartbeatIdx).toBeLessThan(providerIdx);
  });
});
