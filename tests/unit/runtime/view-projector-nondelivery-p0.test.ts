import { describe, expect, it } from "vitest";
import { projectTerminalOutcomeForView } from "../../../server/lib/runtime/terminal-outcome/view-projector";
import type { TerminalOutcome } from "../../../shared/terminal-outcome";

function terminalEnvelope(publicationState: "withheld" | "failed"): TerminalOutcome {
  return {
    schemaVersion: "v2",
    publicationState,
    publicationReasonCode: publicationState === "withheld" ? "genuine_knowledge_gap" : "infrastructure_failure",
    finalAnswer: null,
    standardOutput: "STALE STANDARD ANSWER MUST NOT LEAK",
    protocolOutput: "STALE PROTOCOL ANSWER MUST NOT LEAK",
    integrityScore: null,
    proofHash: null,
    advisoryCauses: [],
    withheldCauses: publicationState === "withheld" ? ["genuine_knowledge_gap"] : [],
    failureCause: publicationState === "failed" ? "infrastructure_failure" : null,
    debugTraceId: "trace-p0",
  };
}

describe("V2 public view non-delivery authority", () => {
  for (const publicationState of ["withheld", "failed"] as const) {
    it(`never resurrects stale answer fields for ${publicationState}`, () => {
      const projected = projectTerminalOutcomeForView({
        sessionId: 45602,
        status: publicationState === "withheld" ? "knowledge_gap" : "failed",
        publicationState,
        publicationReasonCode: publicationState === "withheld" ? "genuine_knowledge_gap" : "infrastructure_failure",
        synthesizedOutput: "STALE SYNTHESIZED ANSWER MUST NOT LEAK",
        standardOutput: "STALE INPUT STANDARD MUST NOT LEAK",
        protocolOutput: "STALE INPUT PROTOCOL MUST NOT LEAK",
        adaptiveIntelligence: { terminalOutcome: terminalEnvelope(publicationState) },
        terminalOutcome: terminalEnvelope(publicationState),
      });

      expect(projected.publicResponse.finalAnswer).toBe("");
      expect(projected.standardOutput).toBe("");
      expect(projected.protocolOutput).toBeNull();
      expect(JSON.stringify(projected)).not.toContain("STALE");
    });
  }
});
