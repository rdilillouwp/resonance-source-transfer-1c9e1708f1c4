/**
 * Regression tests for Fix [1]: canonical canned no-usable-answer envelope
 * must be rejected at applySynthesisCandidateContract before it can be treated
 * as a successful synthesis result.
 *
 * Verified invariants:
 * 1. A result whose synthesizedOutput starts with CANNED_NO_USABLE_ANSWER_LEAD and
 *    includes the canonical WHY/NEED fragment is classified as boilerplate_abstain_generated
 *    with synthesizedOutput blanked and qualityPass=false.
 * 2. A body that starts with the lead but omits the WHY/NEED fragment is NOT detected
 *    by isCannedNoUsableAnswerEnvelope — the guard only fires on canonical envelopes.
 * 3. A genuine substantive answer does NOT receive synthesisFailureClass="boilerplate_abstain_generated".
 * 4. An empty synthesizedOutput returns the empty-body early-exit path (candidate_generation_empty),
 *    not the canned-envelope path.
 * 5. synthesisFailureReason is preserved from upstream when set; the fallback constant is
 *    set when no upstream reason was present.
 */

import { describe, it, expect, vi } from "vitest";
import {
  CANNED_NO_USABLE_ANSWER_LEAD,
  isCannedNoUsableAnswerEnvelope,
} from "../../../shared/source-precedence";

// Minimal stubs required to import the function under test without a full runtime.
vi.mock("../../../server/lib/runtime/providers/openai", () => ({ callOpenAI: vi.fn() }));
vi.mock("../../../server/lib/runtime/providers/anthropic", () => ({ callAnthropic: vi.fn() }));
vi.mock("../../../server/lib/runtime/providers/gemini", () => ({ callGemini: vi.fn() }));
vi.mock("../../../server/lib/runtime/mutation-tracer", () => ({
  isMutationTraceEnabled: vi.fn(() => false),
  recordMutationTrace: vi.fn(),
  diffSectionHeaders: vi.fn(() => ""),
}));
vi.mock("../../../server/lib/runtime/providers", () => ({
  PROVIDER_DEFAULT_MODELS: {},
  resolveServerApiKey: vi.fn(() => "key"),
  isRetryableProviderError: vi.fn(() => false),
}));
vi.mock("../../../server/lib/storage", () => ({ storage: { createAuditLog: vi.fn() } }));

import { applySynthesisCandidateContract } from "../../../server/lib/runtime/final-answer-synthesizer";

const BASE_INPUT = {
  originalUserInput: "Should I take this job offer?",
  sessionId: 99999,
  routeProfile: "PAR" as const,
  lockedRouteFamily: null,
};

const BASE_RESULT = {
  synthesizedOutput: "placeholder",
  qualityPass: true,
  resynthesized: false,
  synthesisFailureClass: null as null | string,
  synthesisFailureDetail: null as null | string,
  synthesisFailureReason: null as null | string,
  tokenUsage: null,
  synthesisModeUsed: "primary" as const,
  synthesisAttemptCount: 1,
};

// Build a canonical canned envelope that isCannedNoUsableAnswerEnvelope WILL detect.
// Must include CANNED_NO_USABLE_ANSWER_LEAD + at least one of the canonical fragments.
// The WHY fragment is "the run did not produce a usable answer body" (from source-precedence.ts).
// The NEED fragment is "successful re-run, or additional context".
// We make it long enough to exceed 200 chars so it doesn't hit the trivially-short gate
// in validateSynthesisCandidate *before* the canned-envelope guard fires. The guard at
// line 11507 runs BEFORE validateSynthesisCandidate, so any body ≥1 char that starts with
// the lead and includes the WHY/NEED fragment will be caught by Fix 1.
const CANONICAL_CANNED_BODY =
  `${CANNED_NO_USABLE_ANSWER_LEAD} Unfortunately, the run did not produce a usable answer body ` +
  `for this prompt. If this problem persists, a successful re-run, or additional context ` +
  `provided in the question, may allow the system to produce a reliable answer. ` +
  `Please consider rephrasing or narrowing the scope of the question.`;

describe("isCannedNoUsableAnswerEnvelope — detection precondition", () => {
  it("detects CANONICAL_CANNED_BODY used in tests below", () => {
    // Self-proving: verify the canonical body we use in subsequent tests IS detected.
    // Fails fast here if the test body was constructed incorrectly.
    expect(isCannedNoUsableAnswerEnvelope(CANONICAL_CANNED_BODY)).toBe(true);
  });

  it("does not detect a body that starts with the lead but has no WHY/NEED fragment", () => {
    const noFragment = `${CANNED_NO_USABLE_ANSWER_LEAD} This is some other explanation without the required fragments.`;
    expect(isCannedNoUsableAnswerEnvelope(noFragment)).toBe(false);
  });
});

describe("applySynthesisCandidateContract — canned envelope guard [Fix 1]", () => {
  it("blanks a canonical canned envelope and sets boilerplate_abstain_generated", () => {
    const result = applySynthesisCandidateContract(
      { ...BASE_RESULT, synthesizedOutput: CANONICAL_CANNED_BODY },
      BASE_INPUT,
    );
    expect(result.synthesizedOutput).toBe("");
    expect(result.qualityPass).toBe(false);
    expect(result.synthesisFailureClass).toBe("boilerplate_abstain_generated");
    expect(result.synthesisFailureDetail).toContain("canned no-usable-answer envelope");
  });

  it("fires before validateSynthesisCandidate — never returns qualityPass=true for canned envelope", () => {
    // Without Fix 1, isCannedNoUsableAnswerEnvelope was not checked here so the body
    // could reach validateSynthesisCandidate and potentially pass as qualityPass=true.
    // With Fix 1 it must always return qualityPass=false.
    const result = applySynthesisCandidateContract(
      { ...BASE_RESULT, synthesizedOutput: CANONICAL_CANNED_BODY, qualityPass: true },
      BASE_INPUT,
    );
    expect(result.qualityPass).toBe(false);
  });

  it("preserves synthesisFailureReason from upstream if already set", () => {
    const result = applySynthesisCandidateContract(
      {
        ...BASE_RESULT,
        synthesizedOutput: CANONICAL_CANNED_BODY,
        synthesisFailureReason: "upstream_reason",
      },
      BASE_INPUT,
    );
    expect(result.synthesisFailureReason).toBe("upstream_reason");
  });

  it("sets fallback synthesisFailureReason when upstream did not set one", () => {
    const result = applySynthesisCandidateContract(
      { ...BASE_RESULT, synthesizedOutput: CANONICAL_CANNED_BODY, synthesisFailureReason: null },
      BASE_INPUT,
    );
    expect(result.synthesisFailureReason).toBe(
      "canned_no_usable_answer_envelope_at_candidate_contract",
    );
  });

  it("does NOT set synthesisFailureClass=boilerplate_abstain_generated for a genuine body", () => {
    // validateSynthesisCandidate may still reject the body for contract reasons
    // (structural_candidate_invalid etc.) but the canned-envelope guard must not fire.
    const genuineBody =
      "Based on the factors you've described, this job offer appears worth taking. " +
      "The compensation is competitive, the role aligns with your stated career goals, " +
      "and the company has strong fundamentals. Here is the structured analysis: " +
      "the current salary represents a 22% increase, the equity vesting cliff is 12 months, " +
      "and the role title progression is consistent with your 5-year plan.";
    const result = applySynthesisCandidateContract(
      { ...BASE_RESULT, synthesizedOutput: genuineBody, qualityPass: true },
      BASE_INPUT,
    );
    // The canned-envelope guard must NOT have fired.
    expect(result.synthesisFailureClass).not.toBe("boilerplate_abstain_generated");
    // The output body must be unchanged by the canned-envelope guard (even if
    // validateSynthesisCandidate may subsequently blank it for other reasons).
    // We verify only that this specific guard did not blank it — i.e. if the body
    // was changed, it was not due to boilerplate_abstain_generated.
    if (result.synthesisFailureClass === "boilerplate_abstain_generated") {
      // Explicit re-assertion for clearer failure message
      expect(result.synthesisFailureClass).not.toBe("boilerplate_abstain_generated");
    }
  });

  it("empty synthesizedOutput triggers the empty-body guard, not the canned-envelope guard", () => {
    const result = applySynthesisCandidateContract(
      { ...BASE_RESULT, synthesizedOutput: "", qualityPass: false },
      BASE_INPUT,
    );
    // Must return candidate_generation_empty (the empty-body guard at line 11491),
    // not boilerplate_abstain_generated (the canned-envelope guard at line 11507).
    expect(result.synthesisFailureClass).toBe("candidate_generation_empty");
    expect(result.synthesizedOutput).toBe("");
    expect(result.synthesisFailureClass).not.toBe("boilerplate_abstain_generated");
  });
});
