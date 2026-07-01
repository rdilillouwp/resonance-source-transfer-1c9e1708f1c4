// Task #2227 (WS1 — "One official status") focused regression tests.
//
// Locks the two behavioural fixes that carry real branching logic:
//
//   Step 4 (shared/public-outcome.ts) — the legacy fallback no longer
//   promotes a missing publicationState to a certified label from the
//   delivery tier alone. A substantive body with an absent publication
//   state must resolve pessimistically to delivered_advisory, and a body
//   that is genuinely absent must still withhold.
//
//   Step 3 (view-projector.ts) — the read projector routes its publication
//   DECISION through the single canonical resolver. The common case (a
//   positive state WITH a body) is identity; a positive state whose body is
//   absent fail-safes to withheld, so an unearned positive label is never
//   surfaced on /view.

import { describe, it, expect } from "vitest";
import { resolvePublicOutcome } from "@shared/public-outcome";
import type { TerminalAssessment } from "@shared/delivery-tier";
import type { TerminalOutcome } from "@shared/terminal-outcome";
import {
  projectTerminalOutcomeForView,
  type TerminalOutcomeProjectionInput,
} from "../../server/lib/runtime/terminal-outcome/view-projector";

const SUBSTANTIVE_BODY = [
  "Recommendation: proceed with the smaller pilot in Q3, contingent on legal sign-off.",
  "The dominant constraint is the regulatory deadline; tradeoffs against ramp speed are explained below.",
  "If the pilot exceeds 200 users in week one, escalate to the steering committee within 48 hours.",
].join("\n");

const ASSESSMENT_CERTIFIED: TerminalAssessment = {
  usable_answer_exists: true,
  certification_passed: true,
  answer_critical_failures: [],
  non_answer_critical_failures: [],
  blocking_failures: [],
  delivery_tier: "certified",
};

describe("Task #2227 Step 4 — public-outcome fail-open removal", () => {
  it("missing publicationState + substantive body + certified tier resolves to advisory, NOT certified", () => {
    // Before the fix, `tier === "certified" && advisoryCauses.length === 0`
    // short-circuited to delivered_certified even though nothing ever
    // persisted a certified publication state. The pessimistic resolution
    // is delivered_advisory.
    const outcome = resolvePublicOutcome({
      publicationState: null,
      finalAnswerBody: SUBSTANTIVE_BODY,
      terminalAssessment: ASSESSMENT_CERTIFIED,
    });
    expect(outcome.kind).toBe("delivered_advisory");
  });

  it("missing publicationState + no body still withholds", () => {
    const outcome = resolvePublicOutcome({
      publicationState: null,
      finalAnswerBody: "",
    });
    expect(outcome.kind).toBe("withheld_refused");
  });

  it("persisted certified + body is unchanged (fix is scoped to the null fallback)", () => {
    const outcome = resolvePublicOutcome({
      publicationState: "certified",
      finalAnswerBody: SUBSTANTIVE_BODY,
    });
    expect(outcome.kind).toBe("delivered_certified");
  });
});

describe("Task #2227 Step 3 — view-projector converges on the canonical resolver", () => {
  function v2Envelope(overrides: Partial<TerminalOutcome> = {}): TerminalOutcome {
    return {
      schemaVersion: "v2",
      sessionId: 7,
      status: "completed",
      publicationState: "certified",
      publicationReasonCode: "CERTIFIED",
      sourceAnswerType: "substantive_answer",
      finalAnswer: SUBSTANTIVE_BODY,
      standardOutput: SUBSTANTIVE_BODY,
      protocolOutput: null,
      userVisibleTitle: "Verified analysis",
      userVisibleSummary: "This answer passed all release checks.",
      confidencePosture: "high_confidence",
      validationResult: "CERTIFIED",
      advisoryCauses: [],
      withheldCauses: [],
      failureCause: null,
      integrityScore: null,
      routePhaseCount: null,
      phasesCompleted: null,
      proofHash: null,
      debugTraceId: "trace-2227-test",
      completedAt: "2026-01-01T00:00:00.000Z",
      ...overrides,
    };
  }

  function projectorInput(
    overrides: Partial<TerminalOutcomeProjectionInput> = {},
  ): TerminalOutcomeProjectionInput {
    return {
      sessionId: 7,
      status: "completed",
      publicationState: "certified",
      publicationReasonCode: "CERTIFIED",
      synthesizedOutput: SUBSTANTIVE_BODY,
      standardOutput: SUBSTANTIVE_BODY,
      protocolOutput: null,
      adaptiveIntelligence: null,
      ...overrides,
    };
  }

  it("V2 certified WITH a body is identity (still certified on the wire)", () => {
    const view = projectTerminalOutcomeForView(
      projectorInput({ terminalOutcome: v2Envelope() }),
    );
    expect(view.publicationState).toBe("certified");
    expect(view.validationResult).toBe("CERTIFIED");
  });

  it("V2 certified with an ABSENT body fail-safes to withheld", () => {
    const view = projectTerminalOutcomeForView(
      projectorInput({
        synthesizedOutput: "",
        terminalOutcome: v2Envelope({ finalAnswer: "", standardOutput: "" }),
      }),
    );
    expect(view.publicationState).toBe("withheld");
    expect(view.validationResult).not.toBe("CERTIFIED");
  });

  it("V2 advisory with a body never reports a certified label", () => {
    const view = projectTerminalOutcomeForView(
      projectorInput({
        publicationState: "advisory",
        terminalOutcome: v2Envelope({
          publicationState: "advisory",
          validationResult: "ADVISORY",
        }),
      }),
    );
    expect(view.publicationState).toBe("advisory");
    expect(view.validationResult).not.toBe("CERTIFIED");
  });

  it("legacy projection: certified column with an ABSENT body fail-safes to withheld", () => {
    const view = projectTerminalOutcomeForView(
      projectorInput({
        synthesizedOutput: "",
        terminalOutcome: null,
        adaptiveIntelligence: null,
      }),
    );
    expect(view.publicationState).toBe("withheld");
    expect(view.validationResult).not.toBe("CERTIFIED");
  });
});
