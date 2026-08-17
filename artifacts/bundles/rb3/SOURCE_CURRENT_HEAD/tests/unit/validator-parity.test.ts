// ═══════════════════════════════════════════════════════════════════════════
// VALIDATOR PARITY — Task #1215 (F-001 — Protocol Parity Lock)
//
// Locks in the post-#1215 contract: `validatePhaseOutput` no longer
// accepts an `isAdminTestMode` lever. The completeness threshold for
// `phase_20` is 100 words in EVERY mode (user, admin, test, benchmark)
// because the option simply doesn't exist on the call surface anymore.
//
// Before #1215 the same fixture validated differently depending on who
// ran it: admin/test runs got a 50-word floor; user/benchmark runs got
// the real 100-word floor. This suite proves the divergence is closed
// at the only layer where it ever lived (the validator's options bag)
// and locks the boundary fixtures (49 / 50 / 99 / 100 / 101 words) so
// any future PR that re-introduces the lever fails this test before it
// can ship.
// ═══════════════════════════════════════════════════════════════════════════

import { describe, it, expect } from "vitest";
import { validatePhaseOutput } from "../../server/lib/runtime/validators";
import type { PhaseDefinition } from "../../server/lib/runtime/types";

// Synthetic phase fixture — `validatePhaseOutput` runs the completeness
// rule on every phase regardless of id, so this stand-in is sufficient
// to exercise the contract that used to differ by mode. The id matches
// the canonical `phase_20` slot the audit's F-001 finding called out.
const PHASE_20: PhaseDefinition = {
  id: "phase_20",
  name: "Synthesis",
  order: 20,
  description: "synth phase",
  requiredInputs: [],
  requiredOutputs: ["synthesis"],
  requiredHeadings: [],
  forbiddenPatterns: [],
  repassTriggers: [],
  retryLimit: 3,
  retryStrategy: "rehydrate_then_repair",
  moduleType: "cognition",
  moduleOwner: "model",
  retryPolicy: { maxAttempts: 3, strategy: "rehydrate_then_repair" },
  hardlockTriggers: [],
  validators: [],
  nextPhaseIds: [],
};

function bodyOfWords(n: number): string {
  // A neutral, banned-language-free, naked-estimate-free body of
  // exactly `n` words. The shielded-true path skips heading and other
  // structural rules so the only failing rule on too-short bodies is
  // the completeness rule under test.
  const word = "claim";
  return Array.from({ length: n }, () => word).join(" ");
}

function completenessFailure(out: ReturnType<typeof validatePhaseOutput>) {
  return out.rules.find((r) => r.ruleId === "completeness_validator" && !r.passed) ?? null;
}

describe("validatePhaseOutput — phase_20 100-word floor is uniform across all callers (Task #1215 F-001)", () => {
  // The shielded-true path runs only the forbidden-pattern + completeness
  // rules so we can isolate the threshold-under-test cleanly. The non-
  // shielded path runs the same completeness rule with the same threshold
  // (line 575 in validators/index.ts), so the parity proof carries.
  const SHIELDED = { shielded: true, userInput: undefined } as const;

  it("FAIL: 49 words triggers the completeness validator (boundary just below the floor)", () => {
    const r = validatePhaseOutput(bodyOfWords(49), PHASE_20, "factual", undefined, SHIELDED);
    const c = completenessFailure(r);
    expect(c, "completeness rule must fail at 49 words").not.toBeNull();
    expect(c!.message ?? "").toContain("Word count: 49");
    expect(c!.message ?? "").toContain("Minimum required: 100");
  });

  it("FAIL: 50 words STILL fails — the legacy admin/test 50-word floor is gone", () => {
    // This is the regression-lock fixture for F-001. Before #1215 a
    // 50-word body PASSED completeness in admin/test mode (the lever
    // dropped the floor to 50). Post-#1215 there is no such mode, so
    // 50 words must fail in every caller.
    const r = validatePhaseOutput(bodyOfWords(50), PHASE_20, "factual", undefined, SHIELDED);
    const c = completenessFailure(r);
    expect(c, "completeness rule must fail at 50 words after Task #1215").not.toBeNull();
    expect(c!.message ?? "").toContain("Word count: 50");
  });

  it("FAIL: 99 words — boundary fixture one below the floor", () => {
    const r = validatePhaseOutput(bodyOfWords(99), PHASE_20, "factual", undefined, SHIELDED);
    const c = completenessFailure(r);
    expect(c, "completeness rule must fail at 99 words").not.toBeNull();
    expect(c!.message ?? "").toContain("Word count: 99");
  });

  it("PASS: 100 words clears the floor (boundary at the floor exactly)", () => {
    const r = validatePhaseOutput(bodyOfWords(100), PHASE_20, "factual", undefined, SHIELDED);
    expect(completenessFailure(r), "completeness rule must pass at 100 words").toBeNull();
  });

  it("PASS: 101 words clears the floor (boundary one above the floor)", () => {
    const r = validatePhaseOutput(bodyOfWords(101), PHASE_20, "factual", undefined, SHIELDED);
    expect(completenessFailure(r), "completeness rule must pass at 101 words").toBeNull();
  });

  it("invariant: validator option type does not expose any mode lever", () => {
    // Type-level enforcement — if a future PR re-introduces an
    // `isAdminTestMode` (or any other mode) option on the call surface,
    // the @ts-expect-error block below stops compiling. This test
    // serves as the contract checkpoint without needing reflection at
    // runtime.
    // @ts-expect-error — `isAdminTestMode` was removed by Task #1215 (F-001).
    validatePhaseOutput(bodyOfWords(75), PHASE_20, "factual", undefined, { isAdminTestMode: true });
    expect(true).toBe(true);
  });
});
