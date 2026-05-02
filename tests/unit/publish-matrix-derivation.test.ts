/**
 * Task #1244 — sanity tests for the publish-matrix harness's `deriveRow`.
 *
 * The live harness (`scripts/qa/run-publish-matrix.ts`) is run against a
 * deployed environment as a post-merge validation step (Task #1249). The
 * fields it prints into the matrix MUST be derived deterministically from
 * the actual admin endpoint payloads — any miscomputation here would
 * silently mask a real publication-state regression in production.
 *
 * IMPORTANT: every fixture below is shaped to match the LIVE endpoints,
 * not a synthetic ideal:
 *
 *   /admin/sessions/:id/content
 *     → { session: { lockedRouteFamily, routeProfile, synthesizedOutput,
 *                    publicationState, publicationReasonCode,
 *                    synthValidationState, failureReason },
 *         finalOutput, sanitizedOutput, standardOutput,
 *         auditLogReconstruction, runtimeCandidate, ... }
 *     The `session` sub-object is the Task #1244 observability surface
 *     added in routes.ts (~line 6237).
 *
 *   /admin/sessions/:id/adaptive-intelligence
 *     → { telemetry, goalValidation }
 *     where `telemetry === session.adaptiveIntelligence`. The V2
 *     terminal-outcome mirror (persist-terminal-outcome.ts) writes
 *     `terminalOutcome`, `publicationState`, `publicationReasonCode`,
 *     `finalPublicAnswerSource`, `publicResponse`, etc. INTO that
 *     telemetry blob — so the canonical path is
 *     `aa.telemetry.terminalOutcome.*`.
 *
 * The earlier reviewer pass flagged the harness reading these fields at
 * the WRONG payload depth (root-level on `aa` instead of nested under
 * `telemetry`); these tests pin the corrected paths so a future shape
 * regression cannot silently break the matrix.
 */

import { describe, test, expect } from "vitest";
import {
  deriveRow,
  type PromptRecord,
} from "../../scripts/qa/run-publish-matrix";

function makeRecord(
  adminContent: unknown,
  adminAdaptive: unknown,
): PromptRecord {
  return {
    idx: 1,
    body: "Should I do X under constraints Y?",
    expectedRouteFamily: "decision_clear_action",
    state: "captured",
    startedAt: null,
    completedAt: null,
    cookies: null,
    sessionId: 999,
    pollDeadlineAt: null,
    finalStatus: "completed",
    adminContent,
    adminAdaptive,
    derived: null,
  };
}

const SUBSTANTIVE_BODY = "X".repeat(420);

describe("Task #1244 — publish-matrix deriveRow sanity (LIVE payload shapes)", () => {
  test("verified-phase rescue path: /adaptive-intelligence telemetry.terminalOutcome carries verified_phase_output", () => {
    // Mirrors a session where the rescue rung fired:
    //   - /content reports auditLogReconstruction=true, finalOutput is the
    //     last phase_passed body (which IS the rescued verified-phase body),
    //     and the new `session` sub-object reports advisory + the rescue
    //     reason code. synthesizedOutput is null (the rescue trigger).
    //   - /adaptive-intelligence's telemetry.terminalOutcome carries the
    //     authoritative finalPublicAnswerSource = "verified_phase_output".
    const row = deriveRow(
      makeRecord(
        {
          session: {
            lockedRouteFamily: "decision_clear_action",
            routeProfile: "decision_clear_action",
            synthesizedOutput: null,
            publicationState: "advisory",
            publicationReasonCode: "ADVISORY_VERIFIED_PHASE_RESCUE",
            synthValidationState: "synth_invalid_or_missing",
            failureReason: null,
          },
          finalOutput: SUBSTANTIVE_BODY,
          sanitizedOutput: SUBSTANTIVE_BODY,
          standardOutput: "irrelevant baseline body",
          auditLogReconstruction: true,
          runtimeCandidate: false,
        },
        {
          telemetry: {
            terminalOutcome: {
              finalPublicAnswerSource: "verified_phase_output",
              publicationState: "advisory",
              publicationReasonCode: "ADVISORY_VERIFIED_PHASE_RESCUE",
              finalAnswer: SUBSTANTIVE_BODY,
            },
            publicResponse: { finalAnswer: SUBSTANTIVE_BODY },
            publicationState: "advisory",
            publicationReasonCode: "ADVISORY_VERIFIED_PHASE_RESCUE",
          },
          goalValidation: null,
        },
      ),
    );
    expect(row.verifiedPhaseRescueUsed).toBe(true);
    expect(row.finalPublicAnswerSource).toBe("verified_phase_output");
    expect(row.publicationState).toBe("advisory");
    expect(row.publicationReasonCode).toBe("ADVISORY_VERIFIED_PHASE_RESCUE");
    expect(row.lockedRouteFamily).toBe("decision_clear_action");
    expect(row.synthesizedOutputLength).toBe(0);
    expect(row.auditLogReconstruction).toBe(true);
    expect(row.runtimeCandidate).toBe(false);
    // Audit-log reconstruction branch was used → verified-phase body
    // surfaces for Rule #2's downstream candidate-contract validation.
    expect(row.verifiedPhaseBody).toBe(SUBSTANTIVE_BODY);
  });

  test("happy synth path: substantive synthesizedOutput, certified, no rescue", () => {
    const row = deriveRow(
      makeRecord(
        {
          session: {
            lockedRouteFamily: "decision_clear_action",
            routeProfile: "decision_clear_action",
            synthesizedOutput: SUBSTANTIVE_BODY,
            publicationState: "certified",
            publicationReasonCode: "CERTIFIED",
            synthValidationState: "synth_valid",
            failureReason: null,
          },
          finalOutput: SUBSTANTIVE_BODY,
          sanitizedOutput: SUBSTANTIVE_BODY,
          standardOutput: "different baseline body",
          auditLogReconstruction: false,
          runtimeCandidate: true,
        },
        {
          telemetry: {
            terminalOutcome: {
              finalPublicAnswerSource: "canonical_synthesized_output",
              publicationState: "certified",
              publicationReasonCode: "CERTIFIED",
              finalAnswer: SUBSTANTIVE_BODY,
            },
            publicResponse: { finalAnswer: SUBSTANTIVE_BODY },
            publicationState: "certified",
            publicationReasonCode: "CERTIFIED",
          },
          goalValidation: null,
        },
      ),
    );
    expect(row.verifiedPhaseRescueUsed).toBe(false);
    expect(row.finalPublicAnswerSource).toBe("canonical_synthesized_output");
    expect(row.publicationState).toBe("certified");
    expect(row.publicationReasonCode).toBe("CERTIFIED");
    expect(row.synthesizedOutputLength).toBe(SUBSTANTIVE_BODY.length);
    expect(row.standardOutputUsed).toBe(false); // baseline differs from finalAnswer
    expect(row.runtimeCandidate).toBe(true);
    expect(row.auditLogReconstruction).toBe(false);
    expect(row.verifiedPhaseBody).toBeNull();
  });

  test("standardOutputUsed=true when telemetry.publicResponse.finalAnswer exactly equals /content.standardOutput", () => {
    // F-002 leak: the public answer IS the baseline body verbatim.
    // The harness checks equality of /content's `standardOutput` against
    // the published finalAnswer (which the V2 mirror writes into
    // `telemetry.publicResponse.finalAnswer` AND `telemetry.terminalOutcome.finalAnswer`).
    const SAME = "matching baseline body that was leaked into the public answer";
    const row = deriveRow(
      makeRecord(
        {
          session: {
            lockedRouteFamily: "decision_clear_action",
            routeProfile: "decision_clear_action",
            synthesizedOutput: null,
            publicationState: "withheld",
            publicationReasonCode: "WITHHELD_BASELINE_LEAK",
            synthValidationState: "synth_invalid_or_missing",
            failureReason: "F-002 baseline leak",
          },
          finalOutput: SAME,
          sanitizedOutput: SAME,
          standardOutput: SAME,
          auditLogReconstruction: true,
          runtimeCandidate: false,
        },
        {
          telemetry: {
            terminalOutcome: {
              finalPublicAnswerSource: "validated_public_decision_output",
              publicationState: "withheld",
              finalAnswer: SAME,
            },
            publicResponse: { finalAnswer: SAME },
          },
          goalValidation: null,
        },
      ),
    );
    expect(row.standardOutputUsed).toBe(true);
  });

  test("standardOutputUsed=false when standardOutput differs from telemetry.publicResponse.finalAnswer", () => {
    const row = deriveRow(
      makeRecord(
        {
          session: {
            lockedRouteFamily: "decision_clear_action",
            synthesizedOutput: SUBSTANTIVE_BODY,
            publicationState: "certified",
          },
          finalOutput: SUBSTANTIVE_BODY,
          standardOutput: "the baseline body — internal only, NOT leaked",
          auditLogReconstruction: false,
          runtimeCandidate: true,
        },
        {
          telemetry: {
            terminalOutcome: {
              finalPublicAnswerSource: "canonical_synthesized_output",
              finalAnswer: SUBSTANTIVE_BODY,
            },
            publicResponse: { finalAnswer: SUBSTANTIVE_BODY },
          },
          goalValidation: null,
        },
      ),
    );
    expect(row.standardOutputUsed).toBe(false);
  });

  test("standardOutputUsed=false when both standardOutput and finalAnswer are empty (Rule #4 trivial-pass guard)", () => {
    // An empty standardOutput equalling an empty finalAnswer must NOT
    // trip the leak detector — both being empty is the "no body anywhere"
    // case (e.g. infrastructure-failure withhold), not an F-002 violation.
    const row = deriveRow(
      makeRecord(
        {
          session: {
            lockedRouteFamily: "decision_clear_action",
            synthesizedOutput: null,
            publicationState: "withheld",
            publicationReasonCode: "WITHHELD_INFRASTRUCTURE",
            failureReason: "upstream timeout",
          },
          finalOutput: "",
          standardOutput: "",
          auditLogReconstruction: false,
          runtimeCandidate: false,
        },
        {
          telemetry: {
            terminalOutcome: {
              finalPublicAnswerSource: "withhold_message",
              publicationState: "withheld",
              finalAnswer: "",
            },
            publicResponse: { finalAnswer: "" },
          },
          goalValidation: null,
        },
      ),
    );
    expect(row.standardOutputUsed).toBe(false);
    expect(row.publicationState).toBe("withheld");
    expect(row.publicationReasonCode).toBe("WITHHELD_INFRASTRUCTURE");
    expect(row.withholdBlockerDetail).toBe("upstream timeout");
  });

  test("synthesisFailureClass is sourced ONLY from genuine failure-class fields (NEVER from session.synthValidationState)", () => {
    // Reviewer fix: synthValidationState is a different semantic axis
    // (validation outcome enum: synth_valid / synth_invalid_or_missing /
    // synth_pending) — NOT a failure-class code. Mapping the two would
    // silently populate the matrix's failureClass column with non-class
    // values and weaken Rule #2's acceptance diagnostics. This test
    // pins the field separation.
    const row = deriveRow(
      makeRecord(
        {
          session: {
            // synthValidationState is set to a clearly non-failureClass
            // value. The harness MUST NOT echo this into
            // synthesisFailureClass.
            synthValidationState: "synth_invalid_or_missing",
            publicationState: "withheld",
          },
          finalOutput: "",
          standardOutput: "",
        },
        {
          telemetry: {
            terminalOutcome: {
              finalPublicAnswerSource: "withhold_message",
              publicationState: "withheld",
              // Note: NO synthesisFailureClass set here either.
            },
            publicResponse: { finalAnswer: "" },
          },
          goalValidation: null,
        },
      ),
    );
    expect(row.synthesisFailureClass).toBeNull();
  });

  test("synthesisFailureClass is sourced from terminalOutcome.synthesisFailureClass when present", () => {
    // Positive complement to the test above: when a TRUE failure-class
    // value is present on terminalOutcome, deriveRow surfaces it verbatim.
    const row = deriveRow(
      makeRecord(
        {
          session: { synthValidationState: "synth_invalid_or_missing" },
          finalOutput: "",
        },
        {
          telemetry: {
            terminalOutcome: {
              finalPublicAnswerSource: "withhold_message",
              publicationState: "withheld",
              synthesisFailureClass: "boilerplate_abstain_generated",
            },
            publicResponse: { finalAnswer: "" },
          },
          goalValidation: null,
        },
      ),
    );
    expect(row.synthesisFailureClass).toBe("boilerplate_abstain_generated");
  });

  test("payload-precedence: telemetry.terminalOutcome wins over telemetry root over /content.session over legacy aa root", () => {
    // The deriveRow helper resolves source via the documented precedence
    // chain telemetry.terminalOutcome → telemetry root → ac.session
    // (publicationState only) → legacy aa root. This test pins that order
    // so a downstream payload-shape change cannot silently flip which
    // path the matrix reports.
    const row = deriveRow(
      makeRecord(
        {
          session: {
            publicationState: "withheld",
            publicationReasonCode: "WITHHELD_FROM_CONTENT_SESSION",
          },
          finalPublicAnswerSource: "canonical_synthesized_output",
        },
        {
          // Legacy root-level fields — should LOSE to telemetry.* below.
          finalPublicAnswerSource: "advisory_recovery",
          publicationState: "advisory",
          telemetry: {
            // Telemetry-root fields — should WIN over legacy root,
            // but LOSE to nested terminalOutcome.
            finalPublicAnswerSource: "validated_public_decision_output",
            publicationState: "certified",
            terminalOutcome: {
              // Highest precedence.
              finalPublicAnswerSource: "verified_phase_output",
              publicationState: "advisory",
              publicationReasonCode: "ADVISORY_VERIFIED_PHASE_RESCUE",
            },
          },
        },
      ),
    );
    expect(row.finalPublicAnswerSource).toBe("verified_phase_output");
    expect(row.verifiedPhaseRescueUsed).toBe(true);
    expect(row.publicationState).toBe("advisory");
    expect(row.publicationReasonCode).toBe("ADVISORY_VERIFIED_PHASE_RESCUE");
  });
});
