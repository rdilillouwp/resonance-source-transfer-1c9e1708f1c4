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
 *
 * Task #1510 regression additions:
 *   (B) normalization failure after deferred routing → must not recurse into
 *       Candidate 1 or deliver as plain_text_synthesized_output.
 *   (C) single candidate → must emit exactly one FINAL_PUBLIC_ANSWER_RESOLVED
 *       telemetry event (no double-delivery).
 */

import { describe, test, expect, beforeEach, afterEach, vi } from "vitest";
import { resolveFinalPublicAnswer } from "../../server/lib/runtime/final-answer-resolver";
import { PLAIN_LANGUAGE_WITHHOLD_MESSAGE } from "../../server/lib/runtime/ades-containment";

const ORIGINAL_FLAG = process.env.SYNTHESIS_NORMALIZATION_V1;

function enableFlag() {
  process.env.SYNTHESIS_NORMALIZATION_V1 = "1";
}
// Task #2235: the flag is now DEFAULT ON (unset ⇒ active). "OFF" is therefore
// expressed via the explicit kill switch ("0"), not by deleting the env var.
function disableFlag() {
  process.env.SYNTHESIS_NORMALIZATION_V1 = "0";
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

// ── Task #1510 regression tests ────────────────────────────────────────────

describe("Task #1510 — (B) normalization failure: no recursion back into Candidate 1", () => {
  test("flag ON: synth ≥500 chars that fails normalization (missing reasoning field) falls to withhold/advisory, never plain_text_synthesized_output", () => {
    enableFlag();
    // Build a synth ≥500 chars that has canonical label style but omits the
    // required 'reasoning' / 'Why this is correct' field so normalization
    // extracts a CanonicalSynthesisOutput that fails isSubstantivelyValid.
    // Candidate 1 defers it (Task #1487 fix). The normalization block then
    // runs and must NOT loop back to deliver as plain_text_synthesized_output.
    const BASE = [
      "Decision: Proceed with option A over option B.",
      "Main Risk: the integration timeline could slip by two weeks if the team",
      "underestimates the migration window during the kickoff planning phase.",
      "What would change the answer: if vendor A fails the on-site test next",
      "week, or a P0 bug surfaces in the connector during pre-production canary.",
      "What to do next: sign the letter of intent on Friday and book the",
      "integration kickoff for the following Monday with all stakeholders.",
      "Confidence: 70",
      // Deliberately OMIT 'Why this is correct' / reasoning so normalization
      // yields a CanonicalSynthesisOutput with reasoning=undefined → fails.
    ].join("\n");
    // Pad to ≥500 chars to engage the Candidate 1 length gate.
    const normFailSynth =
      BASE.length >= 500 ? BASE : BASE + "\n" + "Additional context.".repeat(Math.ceil((500 - BASE.length) / 19));
    expect(normFailSynth.trim().length).toBeGreaterThanOrEqual(500);

    const result = resolveFinalPublicAnswer({
      synthesizedOutput: normFailSynth,
      publicDecisionOutput: null,
      standardOutput: null,
      routeProfile: "decision_action_choice",
      integrityScore: 100,
      passedPhaseCount: 6,
      totalRoutePhases: 6,
    });

    // The pre-regression code would have short-circuited here and returned
    // plain_text_synthesized_output before any governance layers executed.
    // Post-fix: that label must never appear.
    expect(result.finalPublicAnswerSource).not.toBe("plain_text_synthesized_output");

    // After normalization fails, control falls through to the governed paths
    // (advisory recovery on decision-shaped prompts, withhold otherwise) —
    // never re-entering Candidate 1.
    const GOVERNED: Array<string> = [
      "withhold_message",
      "advisory_recovery",
      "canonical_synthesized_output",
    ];
    expect(GOVERNED.includes(result.finalPublicAnswerSource as string)).toBe(
      true,
    );
  });
});

describe("Task #1510 — (C) double-delivery guard: single candidate emits exactly one FINAL_PUBLIC_ANSWER_RESOLVED event", () => {
  test("flag ON: valid canonical shell delivers exactly one FINAL_PUBLIC_ANSWER_RESOLVED telemetry event", () => {
    enableFlag();

    const logSpy = vi.spyOn(console, "log");
    logSpy.mockImplementation(() => {});

    try {
      resolveFinalPublicAnswer({
        synthesizedOutput: VALID_CANONICAL_SHELL,
        publicDecisionOutput: null,
        standardOutput: null,
        routeProfile: "decision_action_choice",
        integrityScore: 100,
        passedPhaseCount: 6,
        totalRoutePhases: 6,
      });

      // Count calls that JSON.parse to an object with event===FINAL_PUBLIC_ANSWER_RESOLVED.
      const resolvedEvents = logSpy.mock.calls.filter((args) => {
        try {
          const parsed = JSON.parse(String(args[0]));
          return parsed.event === "FINAL_PUBLIC_ANSWER_RESOLVED";
        } catch {
          return false;
        }
      });

      // Exactly one delivery event must be emitted — no double-attribution.
      expect(
        resolvedEvents,
        `Expected exactly 1 FINAL_PUBLIC_ANSWER_RESOLVED event but got ${resolvedEvents.length}`,
      ).toHaveLength(1);
    } finally {
      logSpy.mockRestore();
    }
  });

  test("flag ON: label-drift synth recovered via normalization also emits exactly one FINAL_PUBLIC_ANSWER_RESOLVED event and candidatesEvaluated=1", () => {
    enableFlag();

    const logSpy = vi.spyOn(console, "log");
    logSpy.mockImplementation(() => {});

    try {
      const result = resolveFinalPublicAnswer({
        synthesizedOutput: LABEL_DRIFT_OUTPUT,
        publicDecisionOutput: null,
        standardOutput: null,
        routeProfile: "decision_action_choice",
        integrityScore: 100,
        passedPhaseCount: 6,
        totalRoutePhases: 6,
      });

      const resolvedEvents = logSpy.mock.calls.filter((args) => {
        try {
          const parsed = JSON.parse(String(args[0]));
          return parsed.event === "FINAL_PUBLIC_ANSWER_RESOLVED";
        } catch {
          return false;
        }
      });

      // Normalization path must not fire Candidate 1 delivery AND then
      // normalization delivery — exactly one event, one source.
      expect(
        resolvedEvents,
        `Expected exactly 1 FINAL_PUBLIC_ANSWER_RESOLVED event but got ${resolvedEvents.length}`,
      ).toHaveLength(1);

      // The single event must attribute the canonical normalized delivery.
      const parsed = JSON.parse(String(resolvedEvents[0][0]));
      expect(parsed.chosenSource).toBe("canonical_synthesized_output");

      // Task #1510 Step 4 pin: the deferredToNormalization guard must
      // prevent Candidate 1's increment AND the normalization block's
      // increment from both firing. candidatesEvaluated must be exactly
      // 1 — Candidate 1 registered it, normalization skipped re-count.
      expect(
        result.candidatesEvaluated,
        `candidatesEvaluated must be 1 (Candidate 1 registered; normalization block guarded by deferredToNormalization). Got ${result.candidatesEvaluated}.`,
      ).toBe(1);
    } finally {
      logSpy.mockRestore();
    }
  });
});
