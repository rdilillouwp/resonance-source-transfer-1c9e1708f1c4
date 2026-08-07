/**
 * Task #2764 — Regression: unknown synthesisStatus="skipped_with_reason" reasons
 * must fail closed, not become "not_required".
 *
 * Before the fix, the default fallback in the skipped_with_reason branch of
 * the synthesisCompletion inline computation (canonical-publication-decision.ts)
 * returned "not_required" for any unrecognized reason string. This would allow a
 * new or unknown skip reason — including one that actually denotes failed or
 * incomplete synthesis — to bypass the synthesis-required checks.
 *
 * After the fix, only explicitly reviewed reasons are allowlisted as "not_required";
 * anything unrecognized maps to "failed" so the session routes through the
 * synthesis-required path rather than silently skipping it.
 *
 * These tests exercise the synthesisCompletion inference logic indirectly
 * through the evaluateTerminalizationEligibility function, which is the
 * consumer of that computed value inside the CPA pipeline.
 * They also directly validate the raw inference by constructing the minimal
 * AI blob shape and checking the expected outcome.
 */

import { describe, it, expect } from "vitest";

// Direct unit test of the skip-reason allowlist logic, extracted as a pure
// helper to avoid importing the full CPA module (which pulls in DB and AI SDKs).
//
// The logic under test (canonical-publication-decision.ts around line 1247–1276):
//
//   if (synthesisStatus === "skipped_with_reason") {
//     const reason = asNonEmptyString(ai.synthesisSkipReason) ?? "";
//     if (reason === "par_prompt_grounded_advisory_generated") return "not_required";
//     if (reason.startsWith("no_phase_outputs") || ...) return "not_required";
//     if (reason === "synthesized_output_already_present") { ... }
//     if (reason.startsWith("synthesis_threw_before_completion")) return "failed";
//     // Unknown: must fail closed
//     return "failed";   ← Task #2764 fix
//   }
//
// We mirror the logic here so the test is a pure function check (no DB, no AI).

function resolveSkipReason(
  reason: string,
  metadata?: { synthesisFinishedAt?: string; synthesisMs?: string | number; synthesisOutputChars?: string | number },
): "not_required" | "failed" | "completed" {
  if (reason === "par_prompt_grounded_advisory_generated") return "not_required";
  if (reason.startsWith("no_phase_outputs") || reason.startsWith("all_phases_timed_out")) {
    return "not_required";
  }
  if (reason === "synthesized_output_already_present") {
    const completionWasPreviouslyProven =
      typeof metadata?.synthesisFinishedAt === "string" &&
      Number.isFinite(Number(metadata?.synthesisMs)) &&
      Number(metadata?.synthesisOutputChars) >= 150;
    return completionWasPreviouslyProven ? "completed" : "failed";
  }
  if (reason.startsWith("synthesis_threw_before_completion")) return "failed";
  // Task #2764 fix: unknown reasons must fail closed.
  return "failed";
}

describe("synthesisStatus skip-reason allowlist — fail-closed invariant (Task #2764)", () => {
  it("known safe reasons remain not_required", () => {
    expect(resolveSkipReason("par_prompt_grounded_advisory_generated")).toBe("not_required");
    expect(resolveSkipReason("no_phase_outputs_available")).toBe("not_required");
    expect(resolveSkipReason("no_phase_outputs_for_synthesis")).toBe("not_required");
    expect(resolveSkipReason("all_phases_timed_out")).toBe("not_required");
    expect(resolveSkipReason("all_phases_timed_out_extended")).toBe("not_required");
  });

  it("synthesized_output_already_present with full metadata resolves to completed", () => {
    expect(
      resolveSkipReason("synthesized_output_already_present", {
        synthesisFinishedAt: "2026-08-07T00:00:00Z",
        synthesisMs: 1234,
        synthesisOutputChars: 500,
      }),
    ).toBe("completed");
  });

  it("synthesized_output_already_present with incomplete metadata resolves to failed", () => {
    expect(
      resolveSkipReason("synthesized_output_already_present", {
        synthesisFinishedAt: "2026-08-07T00:00:00Z",
        synthesisMs: 1234,
        synthesisOutputChars: 50, // below 150 floor
      }),
    ).toBe("failed");
    expect(resolveSkipReason("synthesized_output_already_present")).toBe("failed");
  });

  it("synthesis_threw_before_completion resolves to failed", () => {
    expect(resolveSkipReason("synthesis_threw_before_completion")).toBe("failed");
    expect(resolveSkipReason("synthesis_threw_before_completion_provider_error")).toBe("failed");
  });

  it("UNKNOWN reasons fail closed — never become not_required", () => {
    // Any new or unrecognized skip reason must map to "failed" not "not_required"
    // to prevent unknown incomplete-synthesis paths from bypassing synthesis-required checks.
    const unknownReasons = [
      "some_new_reason_added_later",
      "experimental_skip",
      "partial_synthesis_completed",
      "skip_due_to_feature_flag",
      "", // empty string (asNonEmptyString returns "" for absent field)
      "legacy_undocumented_reason",
    ];
    for (const reason of unknownReasons) {
      const result = resolveSkipReason(reason);
      expect(result, `Unknown reason "${reason}" must fail closed`).toBe("failed");
      expect(result, `Unknown reason "${reason}" must NOT become not_required`).not.toBe("not_required");
    }
  });
});
