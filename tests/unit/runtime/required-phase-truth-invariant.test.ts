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

  // ── phase_9b dedicated path invocation — Task #2847 ──────────────────────
  //
  // The phase_9b block has an early return that bypasses the generic H8 call
  // site. Task #2847 added an explicit assertRequiredPhaseResultTruthful call
  // inside the phase_9b block before that early return. These tests mirror the
  // exact parameter patterns the phase_9b block computes so they directly
  // validate the new wiring rather than pre-existing invariant behavior.
  //
  // phase_9b wiring pattern:
  //   phaseStatus = ecreDegraded ? "degraded" : "passed"
  //   degradedReason = ecreDegraded ? ("ECRE_TIMEOUT"|"ECRE_ABORTED"|"ECRE_UNAVAILABLE") : null

  it("does NOT throw for ECRE-degraded required phase_9b — status='degraded' fast-paths the invariant", () => {
    // When ecreDegraded=true, the phase_9b block passes phaseStatus="degraded".
    // The invariant fast-paths on `phaseStatus !== "passed"` before reaching the
    // degradedReason check, so no false-positive throw occurs. This is the
    // primary false-positive prevention path described in the task title.
    expect(() =>
      assertRequiredPhaseResultTruthful({
        phaseId: "phase_9b",
        phaseStatus: "degraded",
        output: "Phase IX-B Evidence Credibility and Memory Safety\n\nEvidence Items Processed: 12\nClaims Decomposed: 8\nECRE Status: timed_out",
        required: true,
        degradedReason: "ECRE_TIMEOUT",
      }),
    ).not.toThrow();
  });

  it("does NOT throw for ECRE_ABORTED required phase_9b — status='degraded' fast-paths the invariant", () => {
    expect(() =>
      assertRequiredPhaseResultTruthful({
        phaseId: "phase_9b",
        phaseStatus: "degraded",
        output: "Phase IX-B Evidence Credibility and Memory Safety\n\nEvidence Items Processed: 5\nECRE Status: aborted",
        required: true,
        degradedReason: "ECRE_ABORTED",
      }),
    ).not.toThrow();
  });

  it("does NOT throw for ECRE_UNAVAILABLE required phase_9b — status='degraded' fast-paths the invariant", () => {
    expect(() =>
      assertRequiredPhaseResultTruthful({
        phaseId: "phase_9b",
        phaseStatus: "degraded",
        output: "Phase IX-B Evidence Credibility and Memory Safety\n\nEvidence Items Processed: 3\nECRE Status: unavailable",
        required: true,
        degradedReason: "ECRE_UNAVAILABLE",
      }),
    ).not.toThrow();
  });

  it("does NOT throw for non-degraded required phase_9b with substantive output — normal pass", () => {
    // When ecreDegraded=false, the phase_9b block passes phaseStatus="passed"
    // and degradedReason=null. The invariant runs its case-1 output check and
    // passes cleanly when the output is non-empty.
    expect(() =>
      assertRequiredPhaseResultTruthful({
        phaseId: "phase_9b",
        phaseStatus: "passed",
        output: "Phase IX-B Evidence Credibility and Memory Safety\n\nEvidence Items Processed: 14\nClaims Decomposed: 9\nConflicts Detected: 2\nECRE Conflict Pairs: 2, Resolved: 2, Unresolved: 0",
        required: true,
        degradedReason: null,
      }),
    ).not.toThrow();
  });

  it("throws [PHASE TRUTH INVARIANT] for non-degraded required phase_9b with empty output", () => {
    // When ecreDegraded=false and status="passed", an empty output is a gate
    // bypass — the invariant must fire (case 1). This mirrors the same case-1
    // protection applied to all other required phases at the generic call site.
    expect(() =>
      assertRequiredPhaseResultTruthful({
        phaseId: "phase_9b",
        phaseStatus: "passed",
        output: "",
        required: true,
        degradedReason: null,
      }),
    ).toThrow("[PHASE TRUTH INVARIANT]");
  });

  // ── required + passed + explicit ECRE stamp on degradedReason (case 2) ────
  //
  // If a future executor were to return status="passed" while also setting an
  // ECRE stamp as the degradedReason, the invariant must fire. This covers the
  // case where a phase simultaneously claims passing status and an ECRE failure
  // — a logical contradiction.

  it("throws [PHASE TRUTH INVARIANT] for a required phase that passed but carries ECRE_TIMEOUT degradedReason", () => {
    expect(() =>
      assertRequiredPhaseResultTruthful({
        phaseId: "phase_9b",
        phaseStatus: "passed",
        output: "Substantive evidence credibility output of meaningful length for the phase.",
        required: true,
        degradedReason: "ECRE_TIMEOUT",
      }),
    ).toThrow("[PHASE TRUTH INVARIANT]");
  });

  it("throws [PHASE TRUTH INVARIANT] for a required phase that passed but carries ECRE_ABORTED degradedReason", () => {
    expect(() =>
      assertRequiredPhaseResultTruthful({
        phaseId: "phase_9b",
        phaseStatus: "passed",
        output: "Substantive evidence credibility output of meaningful length for the phase.",
        required: true,
        degradedReason: "ECRE_ABORTED",
      }),
    ).toThrow("[PHASE TRUTH INVARIANT]");
  });

  it("throws [PHASE TRUTH INVARIANT] for a required phase that passed but carries ECRE_UNAVAILABLE degradedReason", () => {
    expect(() =>
      assertRequiredPhaseResultTruthful({
        phaseId: "phase_9b",
        phaseStatus: "passed",
        output: "Substantive evidence credibility output of meaningful length for the phase.",
        required: true,
        degradedReason: "ECRE_UNAVAILABLE",
      }),
    ).toThrow("[PHASE TRUTH INVARIANT]");
  });

  it("error message includes ECRE stamp value for diagnostic clarity when status='passed' with ECRE degradedReason", () => {
    let caughtMessage = "";
    try {
      assertRequiredPhaseResultTruthful({
        phaseId: "phase_9b",
        phaseStatus: "passed",
        output: "Substantive evidence credibility output of meaningful length for the phase.",
        required: true,
        degradedReason: "ECRE_TIMEOUT",
      });
    } catch (e: unknown) {
      caughtMessage = e instanceof Error ? e.message : String(e);
    }
    expect(caughtMessage).toContain("ECRE_TIMEOUT");
    expect(caughtMessage).toContain("phase_9b");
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
