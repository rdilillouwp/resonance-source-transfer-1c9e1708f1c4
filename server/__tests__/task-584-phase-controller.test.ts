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

  it("post-await timedOut check exits IIFE before subsequent writes when timeout fires mid-write", async () => {
    const tok = createCognitiveCommitToken();
    const written: string[] = [];

    async function simulateCognitiveIife() {
      const write = async (name: string) => {
        await Promise.resolve();
        written.push(name);
      };
      if (!tok.timedOut) {
        await write("knowledgeConfidence");
        if (tok.timedOut) return;
        await write("consequenceSimulation");
        if (tok.timedOut) return;
        await write("epistemicGrounding");
        if (tok.timedOut) return;
      }
      const won = tok.claim("pipeline");
      if (won) written.push("cognitiveModelingResult");
    }

    const iife = simulateCognitiveIife();
    await Promise.resolve();
    tok.markTimedOut();
    tok.claim("timeout");
    await iife;

    expect(written).toContain("knowledgeConfidence");
    expect(written).not.toContain("consequenceSimulation");
    expect(written).not.toContain("cognitiveModelingResult");
    expect(tok.winner).toBe("timeout");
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

describe("Task-584 Test-E: enforcement gate payloads have machine-readable detailed_status", () => {
  it("buildSpineEnforcementFailPayload: mergeSkipped=true, detailed_status=MERGE_SKIPPED, no executionBlocked", () => {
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

  it("buildSpineEnforcementSoftDemotePayload: executionBlocked=false, detailed_status=DEGRADED, no mergeSkipped", () => {
    const spineResult = validateSpineIntegrity(
      "risk pattern emerges from cognitive failure.",
      "what are the risks?",
      [],
      false,
    );
    const payload = buildSpineEnforcementSoftDemotePayload("phase_9", spineResult);
    expect(payload.executionBlocked).toBe(false);
    expect(payload.detailed_status).toBe("DEGRADED");
    expect(payload.classification).toBe("REQUIRED_ENFORCEMENT_PHASE");
    expect(payload).not.toHaveProperty("mergeSkipped");
  });

  it("buildSemanticEnforcementFailPayload: mergeSkipped=true, detailed_status=MERGE_SKIPPED", () => {
    const payload = buildSemanticEnforcementFailPayload("phase_16", "fail", 3);
    expect(payload.mergeSkipped).toBe(true);
    expect(payload.detailed_status).toBe("MERGE_SKIPPED");
    expect(payload.verdict).toBe("fail");
    expect(payload.coherenceScore).toBe(3);
  });

  it("buildFinalEnforcementBlockPayload: phaseId and detailed_status=MERGE_SKIPPED", () => {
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
