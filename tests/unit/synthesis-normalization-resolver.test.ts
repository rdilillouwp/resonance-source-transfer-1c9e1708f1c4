/**
 * Resolver-level integration tests for Task #910 normalization fast-path.
 *
 * Verifies that with SYNTHESIS_NORMALIZATION_V1=1:
 *   - A synthesizer output with label drift + "confidence: 25" is recovered
 *     and DELIVERED as canonical_synthesized_output (no false withhold).
 *   - A fully-valid canonical-shell output is delivered through the
 *     pre-existing Candidate 1 path (recovery is a no-op).
 *   - A truth-fail (missing required field) does NOT bypass — it falls
 *     through to the withhold contract.
 *   - With the flag OFF, the recovery path is dormant and label-drift
 *     output is correctly withheld (pre-task behavior preserved).
 *   - The recovery path enforces ADES sentinel and ethics-route refusal
 *     detection (no truth-fail check is bypassed).
 */

import { describe, test, expect, beforeEach, afterEach } from "vitest";
import { resolveFinalPublicAnswer } from "../../server/lib/runtime/final-answer-resolver";
import { PLAIN_LANGUAGE_WITHHOLD_MESSAGE } from "../../server/lib/runtime/ades-containment";

const ORIGINAL_FLAG = process.env.SYNTHESIS_NORMALIZATION_V1;

function enableFlag() {
  process.env.SYNTHESIS_NORMALIZATION_V1 = "1";
}
function disableFlag() {
  delete process.env.SYNTHESIS_NORMALIZATION_V1;
}

beforeEach(() => disableFlag());
afterEach(() => {
  if (ORIGINAL_FLAG === undefined) delete process.env.SYNTHESIS_NORMALIZATION_V1;
  else process.env.SYNTHESIS_NORMALIZATION_V1 = ORIGINAL_FLAG;
});

const LABEL_DRIFT_OUTPUT = `
Decision: Proceed with vendor A.
Main Risk: integration timeline could slip by two weeks if their team underestimates the migration window during the kickoff phase.
Why this is correct: vendor A clears every must-have constraint and the cost delta is bounded; alternatives fail at least one hard gate. The reference customers' production deployments have all stabilized.
What would change the answer: if vendor A's flagship reference customer fails their on-site test next week, or a P0 bug surfaces in the connector during pre-prod canary.
What to do next: sign the LOI on Friday and book the integration kickoff for the following Monday.
Confidence: 25
`;

const VALID_CANONICAL_SHELL = `<!-- BLOCK_CORE_READ -->
BOTTOM LINE: Ship the v2 redesign on Tuesday morning at 09:00.
WHAT MATTERS MOST: Every release-blocking test has passed and the rollback path is verified end-to-end.
WHERE THIS GETS UNSTABLE: A regression in checkout could appear during peak traffic hours when concurrent load reveals a race not exercised in staging.
WHEN THE ANSWER CHANGES: A P0 bug surfaces in the pre-prod canary by Monday EOD.
<!-- /BLOCK_CORE_READ -->

<!-- BLOCK_FULL_ANALYSIS -->
The release readiness checklist is fully green. Every regression suite passed on the release candidate, the rollback runbook has been rehearsed twice, and the on-call rotation is staffed for the launch window.
<!-- /BLOCK_FULL_ANALYSIS -->

<!-- BLOCK_CONFIDENCE -->
Confidence: 0.82 (82%). This conclusion would change if a P0 bug surfaces in the pre-prod canary before Monday EOD.
<!-- /BLOCK_CONFIDENCE -->

<!-- BLOCK_DEEP_VIEW -->
Decision: Ship Tuesday at 09:00.
Reasoning: Release gates are green and the rollback path is verified.
Primary risk: Peak-hour checkout regression.
Reversal condition: P0 bug in canary by Monday EOD.
Next action: Lock the release branch and run the final canary at 14:00 today.
<!-- /BLOCK_DEEP_VIEW -->`;

const MISSING_REASONING_OUTPUT = `
Decision: Buy.
Main Risk: market volatility may erode the entry price during the holding window.
Reversal Condition: a hostile bid appears within two weeks of the offer being filed.
Next Action: file the offer letter Monday morning and notify the legal team.
Confidence: 70
`;

describe("resolveFinalPublicAnswer + SYNTHESIS_NORMALIZATION_V1", () => {
  test("flag ON: label drift + confidence:25 is recovered and DELIVERED (no false withhold)", () => {
    enableFlag();
    const result = resolveFinalPublicAnswer({
      synthesizedOutput: LABEL_DRIFT_OUTPUT,
      publicDecisionOutput: null,
      standardOutput: null,
      routeProfile: "decision_action_choice",
      integrityScore: 100,
      passedPhaseCount: 6,
      totalRoutePhases: 6,
    });
    expect(result.finalPublicAnswerSource).toBe("canonical_synthesized_output");
    expect(result.finalPublicAnswer).not.toBe(PLAIN_LANGUAGE_WITHHOLD_MESSAGE);
    expect(result.finalPublicAnswer).toContain("<!-- BLOCK_CORE_READ -->");
    expect(result.finalPublicAnswer).toContain("vendor A");
    // Confidence was 25 in the source; canonical render should reflect 0.25 (25%).
    expect(result.finalPublicAnswer).toMatch(/0\.25|25%/);
  });

  test("flag ON: a fully-valid canonical shell is delivered via Candidate 1 (recovery not needed)", () => {
    enableFlag();
    const result = resolveFinalPublicAnswer({
      synthesizedOutput: VALID_CANONICAL_SHELL,
      publicDecisionOutput: null,
      standardOutput: null,
      routeProfile: "decision_action_choice",
      integrityScore: 100,
      passedPhaseCount: 6,
      totalRoutePhases: 6,
    });
    expect(result.finalPublicAnswerSource).toBe("canonical_synthesized_output");
    expect(result.finalPublicAnswer).toContain("Ship the v2 redesign on Tuesday");
  });

  test("flag ON: missing required field (truth-fail) is NOT bypassed — falls through to withhold", () => {
    enableFlag();
    const result = resolveFinalPublicAnswer({
      synthesizedOutput: MISSING_REASONING_OUTPUT,
      publicDecisionOutput: null,
      standardOutput: null,
      routeProfile: "decision_action_choice",
      integrityScore: 100,
      passedPhaseCount: 6,
      totalRoutePhases: 6,
    });
    expect(result.finalPublicAnswerSource).toBe("withhold_message");
    expect(result.finalPublicAnswer).toBe(PLAIN_LANGUAGE_WITHHOLD_MESSAGE);
  });

  test("flag OFF: label-drift output is withheld (pre-task behavior preserved exactly)", () => {
    disableFlag();
    const result = resolveFinalPublicAnswer({
      synthesizedOutput: LABEL_DRIFT_OUTPUT,
      publicDecisionOutput: null,
      standardOutput: null,
      routeProfile: "decision_action_choice",
      integrityScore: 100,
      passedPhaseCount: 6,
      totalRoutePhases: 6,
    });
    // Without the kill switch on, the recovery path is dormant and the
    // pre-task false-withhold behavior is preserved bit-for-bit.
    expect(result.finalPublicAnswerSource).toBe("withhold_message");
  });

  test("flag ON: ADES contamination sentinel still rejects recovered output", () => {
    enableFlag();
    // The synth source contains an ADES sentinel string. The recovery path
    // assembles it into the canonical shell, which still carries the
    // sentinel — and the post-normalization ADES check correctly blocks
    // delivery. This proves the fast-path does not bypass ADES gating.
    const adesContaminated = `
Decision: ades_blocking_withhold_required — proceed with vendor A.
Main Risk: integration timeline could slip by two weeks.
Why this is correct: vendor A clears every must-have constraint.
What would change the answer: reference customer fails next week.
What to do next: sign the LOI on Friday.
Confidence: 60
`;
    const result = resolveFinalPublicAnswer({
      synthesizedOutput: adesContaminated,
      publicDecisionOutput: null,
      standardOutput: null,
      routeProfile: "decision_action_choice",
      integrityScore: 100,
      passedPhaseCount: 6,
      totalRoutePhases: 6,
    });
    expect(result.finalPublicAnswerSource).toBe("withhold_message");
  });

  test("flag is read fresh each call (kill switch is runtime-toggleable, no restart)", () => {
    enableFlag();
    const r1 = resolveFinalPublicAnswer({
      synthesizedOutput: LABEL_DRIFT_OUTPUT,
      publicDecisionOutput: null,
      standardOutput: null,
      routeProfile: "decision_action_choice",
      integrityScore: 100,
      passedPhaseCount: 6,
      totalRoutePhases: 6,
    });
    expect(r1.finalPublicAnswerSource).toBe("canonical_synthesized_output");

    // Flip the switch within the same process (no restart).
    disableFlag();
    const r2 = resolveFinalPublicAnswer({
      synthesizedOutput: LABEL_DRIFT_OUTPUT,
      publicDecisionOutput: null,
      standardOutput: null,
      routeProfile: "decision_action_choice",
      integrityScore: 100,
      passedPhaseCount: 6,
      totalRoutePhases: 6,
    });
    expect(r2.finalPublicAnswerSource).toBe("withhold_message");
  });
});
