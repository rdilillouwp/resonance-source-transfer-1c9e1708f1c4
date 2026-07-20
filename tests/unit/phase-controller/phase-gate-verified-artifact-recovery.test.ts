import { describe, expect, it } from "vitest";
import {
  selectHardGateRecoveryCandidateWithSource,
  selectHardGateVerifiedArtifact,
  validateVerifiedPhaseRecoveryArtifact,
} from "../../../server/lib/runtime/final-answer-resolver";
import {
  selectLatestEligiblePhaseCandidate,
  type PhaseCandidateMetadata,
  type PhasePassedAuditLog,
} from "../../../server/lib/runtime/phase-artifact-validity";

const PROMPT =
  "Should I accept the startup offer or stay in my current career role when income stability and family obligations matter?";

function deliverableAnswer(label: string): string {
  return [
    `Recommendation: ${label}. I recommend a bounded trial before making the career move permanent because the startup offer creates meaningful growth potential while the current role protects income stability and family obligations. The decision should turn on evidence from the actual offer, not excitement alone.`,
    `The strongest reason is that the current salary supports commitments that cannot be ignored, while the startup role may improve ownership and learning. This suggests negotiating a written compensation floor, a defined scope, and a decision date. Those details connect the opportunity to the concrete family and income constraints in the question.`,
    `However, the recommendation changes if the startup cannot document runway, benefits, and the authority attached to the role. If those facts remain weak, then staying in the current position is the better choice. If they are verified and the downside is covered by savings, the calculated move becomes reasonable.`,
    `Next step: ask for the complete offer, runway evidence, benefit costs, and references from two current employees. Compare the resulting monthly downside with the household reserve, then decide by a fixed date. That sequence produces a usable choice while preserving the option to walk away if the evidence does not support the promised upside.`,
  ].join("\n\n");
}

function metadata(output: string, overrides: Partial<PhaseCandidateMetadata> = {}): PhaseCandidateMetadata {
  return {
    auditLogId: 10,
    phaseId: "phase_1",
    output,
    action: "phase_passed",
    createdAt: "2026-07-19T12:00:00.000Z",
    status: "passed",
    phaseStatus: "passed",
    executionVerdict: "passed",
    synthesisEligible: true,
    ...overrides,
  };
}

const OPTIONS = {
  originalUserInput: PROMPT,
  routeFamily: "personal_advisory_reflection",
  minimumLength: 800,
} as const;

describe("hard phase-gate verified artifact recovery", () => {
  it("promotes a semantically deliverable phase artifact", () => {
    const body = deliverableAnswer("Take the offer only after the evidence-backed trial");
    expect(body.length).toBeGreaterThanOrEqual(800);
    expect(selectHardGateVerifiedArtifact(body, OPTIONS)).toBe(body);
  });

  it("rejects length-only garbage that previously passed", () => {
    const result = validateVerifiedPhaseRecoveryArtifact("x".repeat(800), OPTIONS);
    expect(result.valid).toBe(false);
    expect(result.rejectionReason).toContain("semantic candidate contract");
  });

  it("rejects internal prompt analysis even when it is long and answer-like", () => {
    const body = `## Prompt Analysis\n\n${deliverableAnswer("Draft a response after analyzing the request")}`;
    const result = validateVerifiedPhaseRecoveryArtifact(body, OPTIONS);
    expect(result.valid).toBe(false);
    expect(result.rejectionReason).toContain("internal phase-document header");
  });

  it("requires the central phase-artifact metadata gate", () => {
    const body = deliverableAnswer("Use a short diligence period before deciding");
    const result = validateVerifiedPhaseRecoveryArtifact(body, {
      ...OPTIONS,
      phaseCandidateMetadata: metadata(body, {
        retryExhausted: true,
        synthesisEligible: false,
      }),
    });
    expect(result.valid).toBe(false);
    expect(result.rejectionReason).toContain("RETRY_EXHAUSTED_ARTIFACT");
  });

  it("always ranks a valid synthesis above a valid phase fallback and preserves source", () => {
    const synthesis = deliverableAnswer("Accept only if the written offer clears the downside checks");
    const phase = deliverableAnswer("Remain in the current role");
    const selected = selectHardGateRecoveryCandidateWithSource(synthesis, phase, {
      ...OPTIONS,
      phaseCandidateMetadata: metadata(phase),
    });
    expect(selected).toEqual({
      body: synthesis,
      source: "plain_text_synthesized_output",
    });
  });

  it.each(["Prompt Analysis", "Internal Reasoning"])(
    "rejects a long synthesis-first %s document and uses the verified phase fallback",
    internalHeader => {
      const leakedSynthesis = `## ${internalHeader}\n\n${deliverableAnswer("Draft the internal response before publication")}`;
      const phase = deliverableAnswer("Remain in the current role while verifying the offer");

      const selected = selectHardGateRecoveryCandidateWithSource(leakedSynthesis, phase, {
        ...OPTIONS,
        phaseCandidateMetadata: metadata(phase),
      });

      expect(selected).toEqual({
        body: phase,
        source: "verified_phase_output",
      });
    },
  );

  it("selects the newest eligible phase from newest-first audit logs, never the oldest", () => {
    const oldest = deliverableAnswer("oldest answer");
    const newestEligible = deliverableAnswer("newest eligible answer");
    const newestInvalid = "[PHASE TIMED OUT] provider did not return a usable answer";
    const logs: PhasePassedAuditLog[] = [
      {
        id: 30,
        action: "phase_passed",
        output: newestInvalid,
        createdAt: "2026-07-19T12:03:00.000Z",
        details: { phaseId: "phase_3", status: "timed_out" },
      },
      {
        id: 20,
        action: "phase_passed",
        output: newestEligible,
        createdAt: "2026-07-19T12:02:00.000Z",
        details: { phaseId: "phase_2", status: "passed", synthesisEligible: true },
      },
      {
        id: 10,
        action: "phase_passed",
        output: oldest,
        createdAt: "2026-07-19T12:01:00.000Z",
        details: { phaseId: "phase_1", status: "passed", synthesisEligible: true },
      },
    ];

    const selected = selectLatestEligiblePhaseCandidate(logs, ["phase_1", "phase_2", "phase_3"]);
    expect(selected?.auditLogId).toBe(20);
    expect(selected?.output).toBe(newestEligible);
  });
});
