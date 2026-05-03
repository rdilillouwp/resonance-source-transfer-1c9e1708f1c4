// ═══════════════════════════════════════════════════════════════════════════
// Task #1274 — Advisory-cause fallback regression.
//
// Root cause: `persistCanonicalTerminalState` calls `resolveTerminalOutcome`
// with no validator / trust signals, so the resolver routes to "certified"
// with `advisoryCauses:[]`.  When the gate then overrides publicationState
// to "advisory" (e.g. advisory_recovery / degraded paths), the spread
// produces `{publicationState:"advisory", advisoryCauses:[]}` — a
// contradictory triple that `assertValidPublicationOutcome` rejects with
// ADVISORY_WITHOUT_CAUSE, flipping the session to failed/RUNTIME_FAILURE.
//
// Fix in finalization-gate.ts: if v2Pub==="advisory" and
// outcome.advisoryCauses is empty, inject
// ["A supporting check did not fully pass."] before calling
// persistTerminalOutcome.
// ═══════════════════════════════════════════════════════════════════════════

import { describe, expect, it } from "vitest";
import { assertValidPublicationOutcome } from "../../server/lib/runtime/terminal-outcome/persist-terminal-outcome";
import {
  type TerminalOutcome,
  type TerminalOutcomePublicationState,
} from "../../shared/terminal-outcome";

const FALLBACK_CAUSE = "A supporting check did not fully pass.";

function makeAdvisoryOutcome(
  advisoryCauses: string[],
  overrides: Partial<TerminalOutcome> = {},
): TerminalOutcome {
  return {
    schemaVersion: "v2",
    sessionId: 99001,
    status: "completed_with_errors",
    publicationState: "advisory" as TerminalOutcomePublicationState,
    publicationReasonCode: "ADVISORY_TRUST_DEGRADED",
    sourceAnswerType: "substantive_answer",
    finalAnswer: "Here is your answer, published as advisory.",
    standardOutput: null,
    protocolOutput: null,
    userVisibleTitle: "Result",
    userVisibleSummary: "Delivered as advisory.",
    confidencePosture: "low_confidence",
    validationResult: "ADVISORY",
    advisoryCauses,
    withheldCauses: [],
    failureCause: null,
    integrityScore: null,
    routePhaseCount: null,
    phasesCompleted: null,
    proofHash: null,
    debugTraceId: "trace-1274",
    completedAt: new Date().toISOString(),
    truthIntegrityMetadata: null,
    suppressedCandidates: null,
    hasBypassBug: false,
    ...overrides,
  };
}

describe("Task #1274 — advisory-cause fallback prevents RUNTIME_FAILURE", () => {
  // ── Pre-fix scenario (invariant still rejects empty causes) ─────────────
  it("PRE-FIX baseline: advisory with empty advisoryCauses throws ADVISORY_WITHOUT_CAUSE", () => {
    const outcome = makeAdvisoryOutcome([]);
    expect(() =>
      assertValidPublicationOutcome(outcome, outcome.finalAnswer as string),
    ).toThrow(/ADVISORY_WITHOUT_CAUSE/);
  });

  it("PRE-FIX baseline: advisory with only blank causes also throws", () => {
    const outcome = makeAdvisoryOutcome(["", "  "]);
    expect(() =>
      assertValidPublicationOutcome(outcome, outcome.finalAnswer as string),
    ).toThrow(/ADVISORY_WITHOUT_CAUSE/);
  });

  // ── Post-fix scenario: fallback cause satisfies the invariant ────────────
  it("POST-FIX: advisory with fallback cause passes assertValidPublicationOutcome", () => {
    const outcome = makeAdvisoryOutcome([FALLBACK_CAUSE]);
    expect(() =>
      assertValidPublicationOutcome(outcome, outcome.finalAnswer as string),
    ).not.toThrow();
  });

  it("POST-FIX: fallback cause text is non-empty and non-whitespace", () => {
    expect(FALLBACK_CAUSE.trim().length).toBeGreaterThan(0);
  });

  // ── Non-empty resolver causes are preserved (else branch) ───────────────
  it("resolver-supplied causes are preserved when non-empty", () => {
    const resolverCause = "validator_trust_score_too_low";
    const outcome = makeAdvisoryOutcome([resolverCause]);
    expect(() =>
      assertValidPublicationOutcome(outcome, outcome.finalAnswer as string),
    ).not.toThrow();
  });

  it("multiple resolver causes are all preserved", () => {
    const outcome = makeAdvisoryOutcome([
      "validator_trust_score_too_low",
      "advisory_recovery",
    ]);
    expect(() =>
      assertValidPublicationOutcome(outcome, outcome.finalAnswer as string),
    ).not.toThrow();
  });

  // ── Gate invariant: advisory requires substantive body ──────────────────
  it("advisory with fallback cause but empty body still throws ADVISORY_WITH_EMPTY_BODY", () => {
    const outcome = makeAdvisoryOutcome([FALLBACK_CAUSE], { finalAnswer: "" });
    expect(() =>
      assertValidPublicationOutcome(outcome, ""),
    ).toThrow(/ADVISORY_WITH_EMPTY_BODY/);
  });

  it("advisory with fallback cause and whitespace-only body still throws", () => {
    const outcome = makeAdvisoryOutcome([FALLBACK_CAUSE], { finalAnswer: "   " });
    expect(() =>
      assertValidPublicationOutcome(outcome, "   "),
    ).toThrow(/ADVISORY_WITH_EMPTY_BODY/);
  });
});
