/**
 * Task #1244 — sanity tests for the publish-matrix harness's `deriveRow`.
 *
 * The live harness (`scripts/qa/run-publish-matrix.ts`) is run against a
 * deployed environment as a post-merge validation step (Task #1249). The
 * fields it prints into the matrix MUST be derived deterministically from
 * the admin /content + /adaptive payloads — any miscomputation here would
 * silently mask a real publication-state regression in production.
 *
 * These tests pin the two derivations Task #1244's reviewer flagged:
 *   - `verifiedPhaseRescueUsed` is true iff
 *     `finalPublicAnswerSource === "verified_phase_output"` regardless of
 *     which payload (terminalOutcome / aa root / ac root) carried it.
 *   - `standardOutputUsed` is true iff the admin payload's
 *     `standardOutput` exactly equals the published `finalAnswer` AND
 *     both are non-empty (the F-002 baseline-authority leak guard the
 *     resolver also enforces).
 *
 * The tests build synthetic admin payload shapes — they do NOT issue any
 * HTTP calls and do NOT depend on a running server.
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

describe("Task #1244 — publish-matrix deriveRow sanity", () => {
  test("verifiedPhaseRescueUsed=true when terminalOutcome.finalPublicAnswerSource is verified_phase_output", () => {
    const row = deriveRow(
      makeRecord(
        {
          session: { lockedRouteFamily: "decision_clear_action" },
          finalOutput: SUBSTANTIVE_BODY,
          auditLogReconstruction: true,
          runtimeCandidate: false,
        },
        {
          terminalOutcome: {
            finalPublicAnswerSource: "verified_phase_output",
            publicationState: "advisory",
            publicationReasonCode: "ADVISORY_VERIFIED_PHASE_RESCUE",
            finalAnswer: SUBSTANTIVE_BODY,
          },
        },
      ),
    );
    expect(row.verifiedPhaseRescueUsed).toBe(true);
    expect(row.finalPublicAnswerSource).toBe("verified_phase_output");
    expect(row.publicationState).toBe("advisory");
    expect(row.publicationReasonCode).toBe("ADVISORY_VERIFIED_PHASE_RESCUE");
    // Audit-log reconstruction branch was used → verified-phase body
    // surfaces for Rule #2's downstream candidate-contract validation.
    expect(row.verifiedPhaseBody).toBe(SUBSTANTIVE_BODY);
  });

  test("verifiedPhaseRescueUsed=false when source is canonical_synthesized_output (substantive synth)", () => {
    const row = deriveRow(
      makeRecord(
        {
          session: {
            lockedRouteFamily: "decision_clear_action",
            synthesizedOutput: SUBSTANTIVE_BODY,
          },
          finalOutput: SUBSTANTIVE_BODY,
          auditLogReconstruction: false,
          runtimeCandidate: true,
        },
        {
          terminalOutcome: {
            finalPublicAnswerSource: "canonical_synthesized_output",
            publicationState: "certified",
            publicationReasonCode: "CERTIFIED",
            finalAnswer: SUBSTANTIVE_BODY,
          },
        },
      ),
    );
    expect(row.verifiedPhaseRescueUsed).toBe(false);
    expect(row.synthesizedOutputLength).toBe(SUBSTANTIVE_BODY.length);
    // Runtime-synth branch → no audit-log reconstruction body to surface.
    expect(row.verifiedPhaseBody).toBeNull();
  });

  test("standardOutputUsed=true ONLY when standardOutput exactly equals finalAnswer (and both non-empty)", () => {
    const SAME = "matching baseline body that was leaked into the public answer";
    const row = deriveRow(
      makeRecord(
        {
          session: {
            lockedRouteFamily: "decision_clear_action",
            standardOutput: SAME,
          },
          finalOutput: SAME,
        },
        {
          terminalOutcome: {
            finalPublicAnswerSource: "validated_public_decision_output",
            finalAnswer: SAME,
          },
        },
      ),
    );
    expect(row.standardOutputUsed).toBe(true);
  });

  test("standardOutputUsed=false when standardOutput differs from finalAnswer (no leak)", () => {
    const row = deriveRow(
      makeRecord(
        {
          session: {
            lockedRouteFamily: "decision_clear_action",
            standardOutput: "the baseline body — internal only",
          },
          finalOutput: SUBSTANTIVE_BODY,
        },
        {
          terminalOutcome: {
            finalPublicAnswerSource: "canonical_synthesized_output",
            finalAnswer: SUBSTANTIVE_BODY,
          },
        },
      ),
    );
    expect(row.standardOutputUsed).toBe(false);
  });

  test("standardOutputUsed=false when standardOutput is empty (Rule #4 trivial-pass guard)", () => {
    // An empty standardOutput equalling an empty finalAnswer must NOT
    // trip the leak detector — both being empty is the "no body anywhere"
    // case, not an F-002 violation.
    const row = deriveRow(
      makeRecord(
        {
          session: {
            lockedRouteFamily: "decision_clear_action",
            standardOutput: "",
          },
          finalOutput: "",
        },
        {
          terminalOutcome: {
            finalPublicAnswerSource: "withhold_message",
            finalAnswer: "",
          },
        },
      ),
    );
    expect(row.standardOutputUsed).toBe(false);
  });

  test("payload-precedence: terminalOutcome.finalPublicAnswerSource wins over aa root and ac root", () => {
    // The deriveRow helper resolves source via the precedence chain
    // terminalOutcome → aa root → ac root. This test pins that order so
    // a downstream payload-shape change cannot silently flip which path
    // the matrix reports.
    const row = deriveRow(
      makeRecord(
        { finalPublicAnswerSource: "canonical_synthesized_output" },
        {
          finalPublicAnswerSource: "advisory_recovery",
          terminalOutcome: { finalPublicAnswerSource: "verified_phase_output" },
        },
      ),
    );
    expect(row.finalPublicAnswerSource).toBe("verified_phase_output");
    expect(row.verifiedPhaseRescueUsed).toBe(true);
  });
});
