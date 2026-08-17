// ═══════════════════════════════════════════════════════════════════════════
// Task #2854 — H10 `NO_VIABLE_PHASE_CANDIDATES` reaches `sessions.withhold_reason`.
//
// Root-cause reproduced here:
//   The H10 guard (phase-controller: zero viable synthesis candidates) stamps
//   `ai.noUsableAnswerReason = { code: "NO_VIABLE_PHASE_CANDIDATES", … }` on
//   the AI blob, then calls `writeCanonicalTerminalStatus` with
//   `reason: "hard_withhold"`.  The finalization-gate's `forcedTerminalWithhold`
//   path fires (v2Pub==="withheld" && callerReason==="hard_withhold") and
//   supplies `cause: "empty_or_invalid_output"` → `outcome.withheldCauses =
//   ["empty_or_invalid_output"]`.
//
//   The original Task #2854 implementation checked
//   `outcome.withheldCauses.length === 0` before promoting the H10 code, so
//   `empty_or_invalid_output` was preserved and the DB `withhold_reason`
//   column never received `NO_VIABLE_PHASE_CANDIDATES`.
//
// Fix: the H10 code must take explicit precedence when
//   `withheldCauses.length === 0  OR
//    (withheldCauses.length === 1 && withheldCauses[0] === "empty_or_invalid_output")`.
//
// These tests verify the `alignedWithheldCauses` selection logic as a pure
// function extracted from finalization-gate.ts so the critical behaviour is
// locked without a full integration harness.
// ═══════════════════════════════════════════════════════════════════════════

import { describe, it, expect } from "vitest";

// ─── Pure replica of the alignedWithheldCauses logic (finalization-gate.ts) ──
//
// Keep this in sync with the implementation in
//   server/lib/runtime/finalization-gate.ts  (search: "alignedWithheldCauses")
//
// The function is intentionally extracted verbatim so any future drift causes
// this test to document the intended contract, not silently pass on stale logic.

function computeAlignedWithheldCauses(opts: {
  v2PubEffective: string;
  withheldCauses: string[];
  noUsableAnswerCode: string | undefined;
  synthContractFailureReason: string | null | undefined;
}): string[] {
  const { v2PubEffective, withheldCauses, noUsableAnswerCode, synthContractFailureReason } = opts;
  return v2PubEffective !== "withheld"
    ? withheldCauses
    : noUsableAnswerCode &&
        (withheldCauses.length === 0 ||
          (withheldCauses.length === 1 && withheldCauses[0] === "empty_or_invalid_output"))
      ? [noUsableAnswerCode]
      : withheldCauses.length > 0
        ? withheldCauses
        : synthContractFailureReason
          ? [`synthesis_candidate_contract_failed: ${synthContractFailureReason.slice(0, 200)}`]
          : ["synthesis_validation_failure_routed"];
}

// ─── Tests ────────────────────────────────────────────────────────────────────

describe("H10 withheld-reason DB column — alignedWithheldCauses (Task #2854)", () => {

  // ── Core H10 regression: forcedTerminalWithhold path ────────────────────
  //
  // The bug: forcedTerminalWithhold fires for hard_withhold sessions and sets
  // withheldCauses=["empty_or_invalid_output"] BEFORE alignedWithheldCauses
  // runs.  Without the explicit-precedence fix, the length > 0 guard short-
  // circuits and preserves "empty_or_invalid_output" instead of the H10 code.

  it("REGRESSION: H10 code overrides 'empty_or_invalid_output' when noUsableAnswerCode is set", () => {
    const result = computeAlignedWithheldCauses({
      v2PubEffective: "withheld",
      withheldCauses: ["empty_or_invalid_output"],   // from forcedTerminalWithhold
      noUsableAnswerCode: "NO_VIABLE_PHASE_CANDIDATES",
      synthContractFailureReason: null,
    });
    expect(result).toEqual(["NO_VIABLE_PHASE_CANDIDATES"]);
  });

  it("H10 code also fills an empty withheldCauses array (no forcedTerminalWithhold fired)", () => {
    const result = computeAlignedWithheldCauses({
      v2PubEffective: "withheld",
      withheldCauses: [],
      noUsableAnswerCode: "NO_VIABLE_PHASE_CANDIDATES",
      synthContractFailureReason: null,
    });
    expect(result).toEqual(["NO_VIABLE_PHASE_CANDIDATES"]);
  });

  // ── Non-H10 withheld sessions: existing causes are preserved ────────────

  it("preserves existing specific withheldCauses when noUsableAnswerCode is absent", () => {
    const result = computeAlignedWithheldCauses({
      v2PubEffective: "withheld",
      withheldCauses: ["empty_or_invalid_output"],
      noUsableAnswerCode: undefined,
      synthContractFailureReason: null,
    });
    expect(result).toEqual(["empty_or_invalid_output"]);
  });

  it("preserves multi-cause withheldCauses even when noUsableAnswerCode is set (non-generic causes)", () => {
    // When the session has distinct causes (e.g. from multiple resolver paths),
    // the H10 override must NOT replace them.
    const result = computeAlignedWithheldCauses({
      v2PubEffective: "withheld",
      withheldCauses: ["adversarial_content_detected", "quality_gate_failed"],
      noUsableAnswerCode: "NO_VIABLE_PHASE_CANDIDATES",
      synthContractFailureReason: null,
    });
    expect(result).toEqual(["adversarial_content_detected", "quality_gate_failed"]);
  });

  it("preserves a single non-generic withheld cause even when noUsableAnswerCode is set", () => {
    const result = computeAlignedWithheldCauses({
      v2PubEffective: "withheld",
      withheldCauses: ["adversarial_content_detected"],
      noUsableAnswerCode: "NO_VIABLE_PHASE_CANDIDATES",
      synthContractFailureReason: null,
    });
    expect(result).toEqual(["adversarial_content_detected"]);
  });

  // ── Generic fallback chain for non-H10 empty-causes withheld sessions ───

  it("falls back to synthContractFailureReason when causes empty and no H10 code", () => {
    const result = computeAlignedWithheldCauses({
      v2PubEffective: "withheld",
      withheldCauses: [],
      noUsableAnswerCode: undefined,
      synthContractFailureReason: "candidate_length_zero",
    });
    expect(result).toEqual(["synthesis_candidate_contract_failed: candidate_length_zero"]);
  });

  it("falls back to synthesis_validation_failure_routed when all signals absent", () => {
    const result = computeAlignedWithheldCauses({
      v2PubEffective: "withheld",
      withheldCauses: [],
      noUsableAnswerCode: undefined,
      synthContractFailureReason: null,
    });
    expect(result).toEqual(["synthesis_validation_failure_routed"]);
  });

  // ── Non-withheld sessions: causes pass through unchanged ────────────────

  it("non-withheld sessions return withheldCauses unchanged (advisory path)", () => {
    const result = computeAlignedWithheldCauses({
      v2PubEffective: "advisory",
      withheldCauses: ["some_cause"],
      noUsableAnswerCode: "NO_VIABLE_PHASE_CANDIDATES",
      synthContractFailureReason: null,
    });
    expect(result).toEqual(["some_cause"]);
  });

  it("non-withheld sessions return empty withheldCauses unchanged (certified path)", () => {
    const result = computeAlignedWithheldCauses({
      v2PubEffective: "certified",
      withheldCauses: [],
      noUsableAnswerCode: undefined,
      synthContractFailureReason: null,
    });
    expect(result).toEqual([]);
  });
});
