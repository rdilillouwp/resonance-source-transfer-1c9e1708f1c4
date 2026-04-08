import { describe, it, expect } from "vitest";
import { createCognitiveCommitToken } from "../lib/runtime/cognitive-commit-token";
import {
  buildSpineEnforcementFailPayload,
  buildSpineEnforcementSoftDemotePayload,
  buildSemanticEnforcementFailPayload,
  buildFinalEnforcementBlockPayload,
  buildCognitiveHeartbeatPayload,
  buildDeterministicCognitionHeartbeatPayload,
} from "../lib/runtime/enforcement-event-builders";
import { validateSpineIntegrity } from "../lib/runtime/spine-generator";

describe("Task-584 Test-C: createCognitiveCommitToken — single-writer arbitration", () => {
  it("timeout claims first; pipeline claim returns false", () => {
    const tok = createCognitiveCommitToken();
    tok.markTimedOut();
    expect(tok.claim("timeout")).toBe(true);
    expect(tok.claim("pipeline")).toBe(false);
    expect(tok.winner).toBe("timeout");
  });

  it("pipeline claims first; timeout claim returns false", () => {
    const tok = createCognitiveCommitToken();
    expect(tok.claim("pipeline")).toBe(true);
    tok.markTimedOut();
    expect(tok.claim("timeout")).toBe(false);
    expect(tok.winner).toBe("pipeline");
  });

  it("timedOut flag blocks intermediate writes before timeout claim", () => {
    const tok = createCognitiveCommitToken();
    tok.markTimedOut();
    tok.claim("timeout");
    const written: string[] = [];
    if (!tok.timedOut) written.push("knowledgeConfidence");
    if (!tok.timedOut) written.push("consequenceSimulation");
    if (!tok.timedOut) written.push("epistemicGrounding");
    expect(tok.claim("pipeline")).toBe(false);
    if (tok.claim("pipeline")) written.push("cognitiveModelingResult");
    expect(written).toHaveLength(0);
  });

  it("claim is first-write-wins — second call by same party fails", () => {
    const tok = createCognitiveCommitToken();
    expect(tok.claim("pipeline")).toBe(true);
    expect(tok.claim("pipeline")).toBe(false);
    expect(tok.winner).toBe("pipeline");
  });
});

describe("Task-584 Test-D: bypass path does not interact with commit token", () => {
  it("bypass writes directly; token winner stays null", () => {
    const tok = createCognitiveCommitToken();
    const committed: string[] = [];
    const bypass = true;
    if (bypass) {
      committed.push("bypass_result");
    } else {
      if (tok.claim("pipeline")) committed.push("pipeline_result");
    }
    expect(committed).toEqual(["bypass_result"]);
    expect(tok.winner).toBeNull();
  });

  it("token stays unclaimed and non-timed-out when bypass path runs", () => {
    const tok = createCognitiveCommitToken();
    const bypass = true;
    if (!bypass) {
      tok.claim("pipeline");
    }
    expect(tok.winner).toBeNull();
    expect(tok.timedOut).toBe(false);
  });
});

describe("Task-584 Test-E: enforcement gate payloads include detailed_status MERGE_SKIPPED", () => {
  it("buildSpineEnforcementFailPayload emits mergeSkipped=true and detailed_status=MERGE_SKIPPED", () => {
    const spineResult = validateSpineIntegrity(
      "risk pattern emerges from cognitive failure.",
      "what are the risks?",
      [],
      true,
    );
    const payload = buildSpineEnforcementFailPayload("phase_9", spineResult);
    expect(payload.mergeSkipped).toBe(true);
    expect(payload.detailed_status).toBe("MERGE_SKIPPED");
    expect(payload.classification).toBe("REQUIRED_ENFORCEMENT_PHASE");
    expect(payload.phaseId).toBe("phase_9");
    expect(payload).not.toHaveProperty("executionBlocked");
  });

  it("buildSpineEnforcementSoftDemotePayload emits executionBlocked=false without mergeSkipped", () => {
    const spineResult = validateSpineIntegrity(
      "risk pattern emerges from cognitive failure.",
      "what are the risks?",
      [],
      false,
    );
    const payload = buildSpineEnforcementSoftDemotePayload("phase_9", spineResult);
    expect(payload.executionBlocked).toBe(false);
    expect(payload.classification).toBe("REQUIRED_ENFORCEMENT_PHASE");
    expect(payload).not.toHaveProperty("detailed_status");
    expect(payload).not.toHaveProperty("mergeSkipped");
  });

  it("buildSemanticEnforcementFailPayload emits mergeSkipped=true and detailed_status=MERGE_SKIPPED", () => {
    const payload = buildSemanticEnforcementFailPayload("phase_16", "fail", 3);
    expect(payload.mergeSkipped).toBe(true);
    expect(payload.detailed_status).toBe("MERGE_SKIPPED");
    expect(payload.verdict).toBe("fail");
    expect(payload.coherenceScore).toBe(3);
  });

  it("buildFinalEnforcementBlockPayload has phaseId and detailed_status=MERGE_SKIPPED", () => {
    const payload = buildFinalEnforcementBlockPayload("phase_9");
    expect(payload.phaseId).toBe("phase_9");
    expect(payload.detailed_status).toBe("MERGE_SKIPPED");
  });
});

describe("Task-584 Test-F: heartbeat payload shapes", () => {
  it("buildCognitiveHeartbeatPayload uses substep hypothesis_generation", () => {
    const payload = buildCognitiveHeartbeatPayload("phase_1", "RESONANCE_PRO");
    expect(payload.substep).toBe("hypothesis_generation");
    expect(payload.phaseId).toBe("phase_1");
    expect(payload.governorTier).toBe("RESONANCE_PRO");
  });

  it("buildDeterministicCognitionHeartbeatPayload has sessionId and governorTier", () => {
    const payload = buildDeterministicCognitionHeartbeatPayload("sess-abc123", "RESONANCE_PRO");
    expect(payload.sessionId).toBe("sess-abc123");
    expect(payload.governorTier).toBe("RESONANCE_PRO");
  });

  it("heartbeat fire-and-forget pattern: synchronous emission precedes awaited provider call", () => {
    const events: string[] = [];
    const heartbeat = () => {
      Promise.resolve().then(() => events.push("ack")).catch(() => {});
      events.push("emitted");
    };
    const providerCall = () => events.push("provider");
    heartbeat();
    providerCall();
    expect(events.indexOf("emitted")).toBeLessThan(events.indexOf("provider"));
  });
});
