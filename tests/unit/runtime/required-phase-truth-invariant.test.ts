// ═══════════════════════════════════════════════════════════════════════════
// H8 — Required phase truth invariant unit tests
//
// Tests for assertRequiredPhaseResultTruthful exported from phase-controller.ts.
// ═══════════════════════════════════════════════════════════════════════════

import { describe, it, expect } from "vitest";
import { assertRequiredPhaseResultTruthful } from "../../../server/lib/runtime/phase-controller";

describe("assertRequiredPhaseResultTruthful", () => {
  // ── Case 1: required + passed + empty output → must throw ───────────────
  it("throws [PHASE TRUTH INVARIANT] for a required phase that passed with empty output", () => {
    expect(() =>
      assertRequiredPhaseResultTruthful({
        phaseId: "phase_3",
        phaseStatus: "passed",
        output: "",
        required: true,
        degradedReason: null,
      }),
    ).toThrow("[PHASE TRUTH INVARIANT]");
  });

  it("throws [PHASE TRUTH INVARIANT] for a required phase that passed with whitespace-only output", () => {
    expect(() =>
      assertRequiredPhaseResultTruthful({
        phaseId: "phase_3",
        phaseStatus: "passed",
        output: "   \n\t  ",
        required: true,
        degradedReason: null,
      }),
    ).toThrow("[PHASE TRUTH INVARIANT]");
  });

  it("throws [PHASE TRUTH INVARIANT] for a required phase that passed with null output", () => {
    expect(() =>
      assertRequiredPhaseResultTruthful({
        phaseId: "phase_5",
        phaseStatus: "passed",
        output: null,
        required: true,
        degradedReason: null,
      }),
    ).toThrow("[PHASE TRUTH INVARIANT]");
  });

  // ── Case 2: required + passed + degradedReason set → must throw ──────────
  it("throws [PHASE TRUTH INVARIANT] for a required phase that passed but carries a degradedReason", () => {
    expect(() =>
      assertRequiredPhaseResultTruthful({
        phaseId: "phase_7",
        phaseStatus: "passed",
        output: "Substantive analysis output of significant length for the phase result.",
        required: true,
        degradedReason: "ecre_timeout_degraded",
      }),
    ).toThrow("[PHASE TRUTH INVARIANT]");
  });

  // ── Case 3: non-required phase + empty output → must NOT throw ───────────
  it("does NOT throw for a non-required phase that passed with empty output", () => {
    expect(() =>
      assertRequiredPhaseResultTruthful({
        phaseId: "phase_12",
        phaseStatus: "passed",
        output: "",
        required: false,
        degradedReason: null,
      }),
    ).not.toThrow();
  });

  // ── Case 4: non-required phase + degradedReason → must NOT throw ─────────
  it("does NOT throw for a non-required phase that passed with a degradedReason", () => {
    expect(() =>
      assertRequiredPhaseResultTruthful({
        phaseId: "phase_12",
        phaseStatus: "passed",
        output: "Some output text.",
        required: false,
        degradedReason: "optional_phase_degraded",
      }),
    ).not.toThrow();
  });

  // ── Case 5: required + failed → must NOT throw (status already failed) ───
  it("does NOT throw for a required phase that already failed (status not passed)", () => {
    expect(() =>
      assertRequiredPhaseResultTruthful({
        phaseId: "phase_3",
        phaseStatus: "failed",
        output: "",
        required: true,
        degradedReason: null,
      }),
    ).not.toThrow();
  });

  it("does NOT throw for a required phase that timed out (status not passed)", () => {
    expect(() =>
      assertRequiredPhaseResultTruthful({
        phaseId: "phase_3",
        phaseStatus: "timed_out",
        output: "",
        required: true,
        degradedReason: null,
      }),
    ).not.toThrow();
  });

  // ── Case 6: required + passed + substantive output → must NOT throw ───────
  it("does NOT throw for a required phase that passed with substantive output", () => {
    expect(() =>
      assertRequiredPhaseResultTruthful({
        phaseId: "phase_3",
        phaseStatus: "passed",
        output:
          "This is a substantive phase output that contains meaningful analytical content " +
          "well above the minimum length threshold for synthesis eligibility.",
        required: true,
        degradedReason: null,
      }),
    ).not.toThrow();
  });

  // ── Error message content assertions ─────────────────────────────────────
  it("error message names the failing phaseId for empty output case", () => {
    let caughtMessage = "";
    try {
      assertRequiredPhaseResultTruthful({
        phaseId: "phase_9",
        phaseStatus: "passed",
        output: "",
        required: true,
        degradedReason: null,
      });
    } catch (e: unknown) {
      caughtMessage = e instanceof Error ? e.message : String(e);
    }
    expect(caughtMessage).toContain("phase_9");
  });

  it("error message names the failing phaseId for degradedReason case", () => {
    let caughtMessage = "";
    try {
      assertRequiredPhaseResultTruthful({
        phaseId: "phase_11",
        phaseStatus: "passed",
        output: "Substantive output that is long enough for the length check to pass cleanly.",
        required: true,
        degradedReason: "provider_failure",
      });
    } catch (e: unknown) {
      caughtMessage = e instanceof Error ? e.message : String(e);
    }
    expect(caughtMessage).toContain("phase_11");
    expect(caughtMessage).toContain("provider_failure");
  });
});
