import { describe, it, expect } from "vitest";

/**
 * Verifies that every synthesisStatus:"skipped_with_reason" patch in the runtime
 * also includes synthesisMs:0. Missing synthesisMs causes the terminalization guard
 * to fail-close the session unnecessarily (treating it as a "synthesis never ran"
 * session rather than a legitimately-skipped one).
 *
 * This test is a structural proof: it scans the source files for the pattern and
 * verifies the invariant holds across all occurrences.
 */

import fs from "node:fs";
import path from "node:path";

const PC_PATH = path.resolve(
  __dirname,
  "../../server/lib/runtime/phase-controller.ts",
);

function extractSynthesisStatusPatches(src: string): Array<{
  lineNo: number;
  hasSynthesisMs: boolean;
  snippet: string;
}> {
  const lines = src.split("\n");
  const results: Array<{ lineNo: number; hasSynthesisMs: boolean; snippet: string }> = [];

  for (let i = 0; i < lines.length; i++) {
    if (
      lines[i].includes('synthesisStatus: "skipped_with_reason"') ||
      lines[i].includes("synthesisStatus: 'skipped_with_reason'")
    ) {
      // Look within ±15 lines for synthesisMs
      const window = lines.slice(Math.max(0, i - 15), Math.min(lines.length, i + 15)).join("\n");
      const hasSynthesisMs = window.includes("synthesisMs:");
      results.push({
        lineNo: i + 1,
        hasSynthesisMs,
        snippet: lines[i].trim().slice(0, 80),
      });
    }
  }
  return results;
}

describe("synthesis-skip contract: every skipped_with_reason site must include synthesisMs", () => {
  it("all synthesisStatus:skipped_with_reason patches in phase-controller.ts include synthesisMs", () => {
    const src = fs.readFileSync(PC_PATH, "utf8");
    const patches = extractSynthesisStatusPatches(src);

    expect(patches.length).toBeGreaterThan(0);

    const missing = patches.filter((p) => !p.hasSynthesisMs);
    const report = missing
      .map((p) => `  Line ${p.lineNo}: ${p.snippet}`)
      .join("\n");

    expect(
      missing.length,
      `synthesisStatus:"skipped_with_reason" sites missing synthesisMs:0 — ` +
        `terminalization guard will fail-close these sessions:\n${report}`,
    ).toBe(0);
  });
});

// ── mapSynthesisSkipReasonToState allowlist contract ─────────────────────────
//
// These tests guard the Task #2763 fail-closed fix.  Any NEW skip reason string
// introduced in the runtime must be explicitly added to mapSynthesisSkipReasonToState
// in canonical-publication-decision.ts; otherwise the tests below will catch the
// missing registration.
//
// Known-safe reason → expected synthesisState:
//
//   par_prompt_grounded_advisory_generated       → "not_required"
//   no_phase_outputs*                            → "not_required"
//   all_phases_timed_out*                        → "not_required"
//   synthesized_output_already_present (trusted) → "completed"
//   synthesized_output_already_present (untrust) → "failed"
//   synthesis_threw_before_completion*           → "failed"
//   <any unrecognized string>                    → "failed"  (fail-closed)

import { mapSynthesisSkipReasonToState } from "../../server/lib/runtime/terminal-outcome/canonical-publication-decision";

// A minimal valid trusted-completion ai blob.
const TRUSTED_AI: Record<string, unknown> = {
  synthesisFinishedAt: "2026-01-01T00:00:00.000Z",
  synthesisMs: 1234,
  synthesisOutputChars: 500,
};

// An ai blob that has NO trusted-completion metadata.
const UNTRUSTED_AI: Record<string, unknown> = {};

describe("mapSynthesisSkipReasonToState — known-safe reason allowlist", () => {
  // ── not_required reasons ──────────────────────────────────────────────────

  it("par_prompt_grounded_advisory_generated → not_required", () => {
    expect(mapSynthesisSkipReasonToState("par_prompt_grounded_advisory_generated", {})).toBe(
      "not_required",
    );
  });

  it("no_phase_outputs (exact) → not_required", () => {
    expect(mapSynthesisSkipReasonToState("no_phase_outputs", {})).toBe("not_required");
  });

  it("no_phase_outputs_with_suffix → not_required (startsWith match)", () => {
    expect(mapSynthesisSkipReasonToState("no_phase_outputs_at_synthesis_time", {})).toBe(
      "not_required",
    );
  });

  it("all_phases_timed_out (exact) → not_required", () => {
    expect(mapSynthesisSkipReasonToState("all_phases_timed_out", {})).toBe("not_required");
  });

  it("all_phases_timed_out_with_suffix → not_required (startsWith match)", () => {
    expect(mapSynthesisSkipReasonToState("all_phases_timed_out_before_window", {})).toBe(
      "not_required",
    );
  });

  // ── synthesized_output_already_present — metadata-dependent ──────────────

  it("synthesized_output_already_present + trusted metadata → completed", () => {
    expect(
      mapSynthesisSkipReasonToState("synthesized_output_already_present", TRUSTED_AI),
    ).toBe("completed");
  });

  it("synthesized_output_already_present + missing metadata → failed", () => {
    expect(
      mapSynthesisSkipReasonToState("synthesized_output_already_present", UNTRUSTED_AI),
    ).toBe("failed");
  });

  it("synthesized_output_already_present + partial metadata (no synthesisFinishedAt) → failed", () => {
    expect(
      mapSynthesisSkipReasonToState("synthesized_output_already_present", {
        synthesisMs: 500,
        synthesisOutputChars: 300,
        // synthesisFinishedAt intentionally absent
      }),
    ).toBe("failed");
  });

  it("synthesized_output_already_present + chars below 150 → failed", () => {
    expect(
      mapSynthesisSkipReasonToState("synthesized_output_already_present", {
        synthesisFinishedAt: "2026-01-01T00:00:00.000Z",
        synthesisMs: 100,
        synthesisOutputChars: 50, // below the 150 floor
      }),
    ).toBe("failed");
  });

  // ── synthesis_threw_before_completion reasons ─────────────────────────────

  it("synthesis_threw_before_completion (exact) → failed", () => {
    expect(mapSynthesisSkipReasonToState("synthesis_threw_before_completion", {})).toBe("failed");
  });

  it("synthesis_threw_before_completion_with_suffix → failed (startsWith match)", () => {
    expect(
      mapSynthesisSkipReasonToState("synthesis_threw_before_completion_phase_7", {}),
    ).toBe("failed");
  });

  // ── Fail-closed contract for any unrecognized reason ─────────────────────
  //
  // This is the core guard: an invented / future reason MUST produce "failed",
  // not "not_required".  If it produced "not_required" the rescue path would be
  // bypassed silently for any session written with the new reason before the
  // allowlist was updated.

  it("unknown reason → failed (fail-closed)", () => {
    expect(mapSynthesisSkipReasonToState("some_future_reason_not_yet_registered", {})).toBe(
      "failed",
    );
  });

  it("empty string → failed (fail-closed)", () => {
    expect(mapSynthesisSkipReasonToState("", {})).toBe("failed");
  });

  it("whitespace-only string → failed (fail-closed)", () => {
    expect(mapSynthesisSkipReasonToState("   ", {})).toBe("failed");
  });

  it("near-miss typo of a known safe reason → failed (fail-closed)", () => {
    // 'par_grounded' is a plausible future abbreviation but is NOT in the allowlist
    expect(mapSynthesisSkipReasonToState("par_grounded", {})).toBe("failed");
  });

  it("prefixed variant of a known reason → failed when prefix changes (fail-closed)", () => {
    // Exact prefix guard: 'not_required_because_no_phase_outputs' does NOT
    // start with 'no_phase_outputs', so it must not be treated as safe.
    expect(
      mapSynthesisSkipReasonToState("not_required_because_no_phase_outputs", {}),
    ).toBe("failed");
  });
});
