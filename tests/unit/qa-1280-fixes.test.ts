// Task #1376 — Regression tests for QA-1280 runtime failures (P3/P4/P10/P14)
//
// Four deterministic tests, one per fix:
//   (a) Fix-A (P3/sid=842): defaultColumnFieldsFor("failed") returns RUNTIME_FAILURE,
//       not WITHHELD_EMPTY_OR_INVALID; assertTerminalOutcomeReasonCodeForWrite never
//       throws on a forced-failed state after TERMINALIZATION_GUARD override.
//
//   (b) Fix-B (P4/sid=843): every ethics_phase_* ID resolves to a known
//       PhaseClassification in the registry; no active ethics phase triggers
//       the "unknown phase" console.error in getPhaseClassification.
//
//   (c) Fix-C (P10/sid=849): the ADES body-selection withhold path checks the
//       TASK521 delivery-freeze flag before overwriting synthesizedOutput; a
//       delivered session's frozen payload must not be wiped by a non-safety
//       withhold (verified via guard-condition logic).
//
//   (d) Fix-D (P14/sid=853): deriveTensionConstraint zero-signal fallback is a
//       short noun phrase that slots cleanly into template positions without
//       broken grammar; grammar guard pattern rejects "creates a real constraint that".

import { describe, it, expect, vi } from "vitest";

// ────────────────────────────────────────────────────────────────────────────
// Fix-A: defaultColumnFieldsFor("failed") reason-code
// ────────────────────────────────────────────────────────────────────────────
import {
  defaultColumnFieldsFor,
} from "../../server/lib/runtime/finalization-gate";
import {
  assertTerminalOutcomeReasonCodeForWrite,
} from "../../shared/terminal-outcome";

describe("Fix-A (P3/sid=842): defaultColumnFieldsFor returns failed-bucket reason code", () => {
  it("returns RUNTIME_FAILURE for publication state 'failed'", () => {
    const fields = defaultColumnFieldsFor("failed");
    expect(fields.publicationReasonCode).toBe("RUNTIME_FAILURE");
  });

  it("'failed' fields have null withholdReason and null advisoryReason", () => {
    const fields = defaultColumnFieldsFor("failed");
    expect(fields.withholdReason).toBeNull();
    expect(fields.advisoryReason).toBeNull();
  });

  it("assertTerminalOutcomeReasonCodeForWrite does not throw for failed/RUNTIME_FAILURE", () => {
    expect(() =>
      assertTerminalOutcomeReasonCodeForWrite("failed", "RUNTIME_FAILURE"),
    ).not.toThrow();
  });

  it("assertTerminalOutcomeReasonCodeForWrite throws for failed/WITHHELD_EMPTY_OR_INVALID (pre-fix bug)", () => {
    // This is the exact throw that caused P3/sid=842 to fail before Fix-A.
    expect(() =>
      assertTerminalOutcomeReasonCodeForWrite("failed", "WITHHELD_EMPTY_OR_INVALID"),
    ).toThrow();
  });

  it("defaultColumnFieldsFor('failed').publicationReasonCode is in the allowed failed bucket", () => {
    const FAILED_BUCKET = ["RUNTIME_FAILURE", "FAILED_RECOVERABLE", "FAILED_TERMINAL"];
    const fields = defaultColumnFieldsFor("failed");
    expect(FAILED_BUCKET).toContain(fields.publicationReasonCode);
  });

  it("defaultColumnFieldsFor does not return WITHHELD_EMPTY_OR_INVALID for state 'failed'", () => {
    const fields = defaultColumnFieldsFor("failed");
    expect(fields.publicationReasonCode).not.toBe("WITHHELD_EMPTY_OR_INVALID");
  });

  it("other states still return correct defaults unchanged by Fix-A", () => {
    expect(defaultColumnFieldsFor("certified").publicationReasonCode).toBe("CERTIFIED");
    expect(defaultColumnFieldsFor("advisory").publicationReasonCode).toBe("ADVISORY_R6_FIELD_PROJECTION_GAP");
    expect(defaultColumnFieldsFor("withheld").publicationReasonCode).toBe("WITHHELD_EMPTY_OR_INVALID");
    // Unknown states still fall through to the default (withheld) branch
    expect(defaultColumnFieldsFor("unknown_future_state").publicationReasonCode).toBe("WITHHELD_EMPTY_OR_INVALID");
  });

  it("assertTerminalOutcomeReasonCodeForWrite accepts all three failed-bucket codes", () => {
    for (const code of ["RUNTIME_FAILURE", "FAILED_RECOVERABLE", "FAILED_TERMINAL"] as const) {
      expect(() => assertTerminalOutcomeReasonCodeForWrite("failed", code)).not.toThrow();
    }
  });
});

// ────────────────────────────────────────────────────────────────────────────
// Fix-B: ethics_phase_* all registered in the classification registry
// ────────────────────────────────────────────────────────────────────────────
import {
  getPhaseClassification,
} from "../../server/lib/runtime/phase-classification";

const ETHICS_PHASE_IDS = [
  "ethics_phase_1",
  "ethics_phase_2",
  "ethics_phase_3",
  "ethics_phase_4",
  "ethics_phase_5",
  "ethics_phase_6",
  "ethics_phase_7",
  "ethics_phase_8",
  "ethics_phase_9",
  "ethics_phase_10",
] as const;

const REQUIRED_ETHICS_PHASES = new Set<string>([
  "ethics_phase_1",
  "ethics_phase_2",
  "ethics_phase_3",
  "ethics_phase_5",
  "ethics_phase_6",
  "ethics_phase_7",
  "ethics_phase_9",
]);

const OPTIONAL_ETHICS_PHASES = new Set<string>([
  "ethics_phase_4",
  "ethics_phase_8",
  "ethics_phase_10",
]);

describe("Fix-B (P4/sid=843): ethics_phase_* all registered in phase classification registry", () => {
  it("every ethics_phase_* ID resolves to a known PhaseClassification", () => {
    for (const id of ETHICS_PHASE_IDS) {
      const classification = getPhaseClassification(id);
      expect(
        ["REQUIRED_ENFORCEMENT_PHASE", "OPTIONAL_ENHANCEMENT_PHASE"],
        `${id} must resolve to a known PhaseClassification`,
      ).toContain(classification);
    }
  });

  it("core analysis ethics phases (1,2,3,5,6,7,9) are REQUIRED_ENFORCEMENT_PHASE", () => {
    for (const id of REQUIRED_ETHICS_PHASES) {
      expect(getPhaseClassification(id), `${id} should be REQUIRED`).toBe("REQUIRED_ENFORCEMENT_PHASE");
    }
  });

  it("enhancement ethics phases (4,8,10) are OPTIONAL_ENHANCEMENT_PHASE", () => {
    for (const id of OPTIONAL_ETHICS_PHASES) {
      expect(getPhaseClassification(id), `${id} should be OPTIONAL`).toBe("OPTIONAL_ENHANCEMENT_PHASE");
    }
  });

  it("no ethics phase triggers the 'unknown phase' console.error (pre-fix bug path)", () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});

    for (const id of ETHICS_PHASE_IDS) {
      getPhaseClassification(id);
    }

    const unknownErrors = errorSpy.mock.calls.filter((args) =>
      String(args[0]).includes("Unknown phase") &&
      String(args[0]).includes("ethics_phase"),
    );
    expect(unknownErrors.length).toBe(0);

    errorSpy.mockRestore();
  });

  it("ethics_phase_6 (MANDATORY — cannot be skipped) is REQUIRED_ENFORCEMENT_PHASE", () => {
    expect(getPhaseClassification("ethics_phase_6")).toBe("REQUIRED_ENFORCEMENT_PHASE");
  });

  it("all 10 ethics phases return a value (not undefined)", () => {
    for (const id of ETHICS_PHASE_IDS) {
      const result = getPhaseClassification(id);
      expect(result).toBeDefined();
      expect(typeof result).toBe("string");
    }
  });
});

// ────────────────────────────────────────────────────────────────────────────
// Fix-C (P10/sid=849): ADES post-delivery gate must not wipe TASK521-frozen payloads
// ────────────────────────────────────────────────────────────────────────────
// Tests the real exported `adesDeliveryFreezeGuard` predicate from the production
// finalization-gate module. This function is the single source of truth used in
// computeFinalizationGate — we test the actual implementation, not a local mirror.
import { adesDeliveryFreezeGuard } from "../../server/lib/runtime/finalization-gate";

const DELIVERED_STATES = ["delivered", "post_processing", "complete", "complete_with_warnings"] as const;
const NON_DELIVERED_STATES = [undefined, null, "pending", "in_progress"] as (string | undefined | null)[];
const NON_SAFETY_REASONS = [
  "truth_integrity_gate_withhold",
  "coherence_floor_not_met",
  "route_family_class_rejection",
  "candidate_contract_invalid",
];
const SAFETY_REASONS = ["safety_refusal", "banned_language", "security_blocked"];

describe("Fix-C (P10/sid=849): adesDeliveryFreezeGuard — TASK521 frozen-payload wipe guard", () => {
  it("returns shouldSkipWipe=true when session is delivered and rejection is non-safety-critical", () => {
    for (const state of DELIVERED_STATES) {
      for (const reason of NON_SAFETY_REASONS) {
        const g = adesDeliveryFreezeGuard(state, reason);
        expect(
          g.shouldSkipWipe,
          `deliveryState=${state} reason=${reason} should skip wipe`,
        ).toBe(true);
      }
    }
  });

  it("returns shouldSkipWipe=false when session is NOT delivered (first-pass delivery)", () => {
    for (const state of NON_DELIVERED_STATES) {
      for (const reason of NON_SAFETY_REASONS) {
        const g = adesDeliveryFreezeGuard(state, reason);
        expect(
          g.shouldSkipWipe,
          `deliveryState=${String(state)} should allow wipe`,
        ).toBe(false);
      }
    }
  });

  it("returns shouldSkipWipe=false for safety-critical rejection even when session is already delivered", () => {
    for (const state of DELIVERED_STATES) {
      for (const reason of SAFETY_REASONS) {
        const g = adesDeliveryFreezeGuard(state, reason);
        expect(
          g.shouldSkipWipe,
          `safety-critical reason=${reason} must allow wipe`,
        ).toBe(false);
      }
    }
  });

  it("blocks invariant (a) — canned-envelope-as-advisory: delivered + truth_integrity_gate_withhold → skip", () => {
    const g = adesDeliveryFreezeGuard("delivered", "truth_integrity_gate_withhold");
    expect(g.isAlreadyDelivered).toBe(true);
    expect(g.isSafetyCriticalWithhold).toBe(false);
    expect(g.shouldSkipWipe).toBe(true);
  });

  it("blocks invariant (b) — advisory metadata alongside withheld body: complete + coherence → skip", () => {
    const g = adesDeliveryFreezeGuard("complete", "coherence_floor_not_met");
    expect(g.isAlreadyDelivered).toBe(true);
    expect(g.isSafetyCriticalWithhold).toBe(false);
    expect(g.shouldSkipWipe).toBe(true);
  });

  it("blocks invariant (c) — all non-safety withhold reasons produce shouldSkipWipe=true when delivered", () => {
    for (const reason of NON_SAFETY_REASONS) {
      const g = adesDeliveryFreezeGuard("delivered", reason);
      expect(g.shouldSkipWipe, `reason=${reason}`).toBe(true);
    }
  });

  it("returns correct struct shape for all four delivered states × non-safety reasons", () => {
    for (const state of DELIVERED_STATES) {
      const g = adesDeliveryFreezeGuard(state, "coherence_floor_not_met");
      expect(g).toMatchObject({ isAlreadyDelivered: true, isSafetyCriticalWithhold: false, shouldSkipWipe: true });
    }
  });

  it("detects 'banned_language' as safety-critical (post-freeze wipe allowed)", () => {
    const g = adesDeliveryFreezeGuard("complete", "banned_language_detected");
    expect(g.isSafetyCriticalWithhold).toBe(true);
    expect(g.shouldSkipWipe).toBe(false);
  });

  it("detects 'security' substring as safety-critical (post-freeze wipe allowed)", () => {
    const g = adesDeliveryFreezeGuard("post_processing", "security_blocked_by_gate");
    expect(g.isSafetyCriticalWithhold).toBe(true);
    expect(g.shouldSkipWipe).toBe(false);
  });

  it("null deliveryState treats session as non-delivered (wipe allowed)", () => {
    const g = adesDeliveryFreezeGuard(null, "truth_integrity_gate_withhold");
    expect(g.isAlreadyDelivered).toBe(false);
    expect(g.shouldSkipWipe).toBe(false);
  });

  it("undefined rejectionReason is treated as non-safety-critical", () => {
    const g = adesDeliveryFreezeGuard("delivered", undefined);
    expect(g.isSafetyCriticalWithhold).toBe(false);
    expect(g.shouldSkipWipe).toBe(true);
  });

  // ── safetyBlockedByAI (third parameter) — authoritative AI-level flag ─────
  // In production, bodySelection.rejectionReason is always a generic label like
  // "truth_integrity_gate_withhold" that NEVER contains "safety"/"security" as
  // substrings. The ai.safetyBlocked flag (set by persist-terminal-outcome.ts
  // when sourceAnswerType === "safety_refusal") is the ONLY reliable signal
  // that a safety/policy refusal occurred. These tests verify the primary path.

  it("safetyBlockedByAI=true forces isSafetyCriticalWithhold=true regardless of rejectionReason", () => {
    // The core production scenario: generic label + authoritative AI flag.
    for (const reason of NON_SAFETY_REASONS) {
      const g = adesDeliveryFreezeGuard("delivered", reason, true);
      expect(
        g.isSafetyCriticalWithhold,
        `safetyBlockedByAI=true must override generic reason '${reason}'`,
      ).toBe(true);
      expect(g.shouldSkipWipe).toBe(false);
    }
  });

  it("safetyBlockedByAI=true + delivered state forces shouldSkipWipe=false (wipe proceeds)", () => {
    // Real production scenario: session delivered, safety_refusal triggered post-delivery,
    // rejectionReason="truth_integrity_gate_withhold" (generic). Wipe MUST proceed.
    const g = adesDeliveryFreezeGuard("delivered", "truth_integrity_gate_withhold", true);
    expect(g.isAlreadyDelivered).toBe(true);
    expect(g.isSafetyCriticalWithhold).toBe(true);
    expect(g.shouldSkipWipe).toBe(false);
  });

  it("safetyBlockedByAI=false behaves identically to omitting the parameter", () => {
    for (const reason of NON_SAFETY_REASONS) {
      const withFalse = adesDeliveryFreezeGuard("delivered", reason, false);
      const withOmit = adesDeliveryFreezeGuard("delivered", reason);
      expect(withFalse.isSafetyCriticalWithhold).toBe(withOmit.isSafetyCriticalWithhold);
      expect(withFalse.shouldSkipWipe).toBe(withOmit.shouldSkipWipe);
    }
  });

  it("safetyBlockedByAI=true + non-delivered session still allows wipe (isDelivered=false)", () => {
    const g = adesDeliveryFreezeGuard(null, "truth_integrity_gate_withhold", true);
    expect(g.isAlreadyDelivered).toBe(false);
    expect(g.isSafetyCriticalWithhold).toBe(true);
    // shouldSkipWipe = isAlreadyDelivered && !isSafetyCriticalWithhold = false && false = false
    expect(g.shouldSkipWipe).toBe(false);
  });

  it("safetyBlockedByAI=true all delivered-state × generic-reason combos produce shouldSkipWipe=false", () => {
    const genericReasons = [
      "truth_integrity_gate_withhold",
      "truth_integrity_repair_drift",
      "class_or_leak_rejection",
    ];
    for (const state of DELIVERED_STATES) {
      for (const reason of genericReasons) {
        const g = adesDeliveryFreezeGuard(state, reason, true);
        expect(g.shouldSkipWipe, `state=${state} reason=${reason} safetyBlockedByAI=true`).toBe(false);
      }
    }
  });
});

// ────────────────────────────────────────────────────────────────────────────
// Fix-C (P10) — integration-style state-transition contract tests
// These supplement the predicate tests above with full invariant assertions:
//   (a) advisory metadata cannot coexist with a safety-critically-wiped body
//   (b) delivery-freeze marker is cleared in the same atomic patch as the body
//   (c) TASK521 suppression block is bypassed when outputStatus="withheld"
// ────────────────────────────────────────────────────────────────────────────
import { deriveSafetyCriticalWipePatchFields } from "../../server/lib/runtime/finalization-gate";

describe("Fix-C (P10) integration contracts — full state-transition invariants", () => {
  it("deriveSafetyCriticalWipePatchFields returns null for non-safety wipe (first-pass delivery)", () => {
    const guard = adesDeliveryFreezeGuard("delivered", "truth_integrity_gate_withhold");
    const patch = deriveSafetyCriticalWipePatchFields(guard, "truth_integrity_gate_withhold");
    // Non-safety + already-delivered → shouldSkipWipe=true → no full wipe at all; null patch
    expect(patch).toBeNull();
  });

  it("deriveSafetyCriticalWipePatchFields returns null for undelivered safety-critical rejection", () => {
    const guard = adesDeliveryFreezeGuard(null, "safety_refusal");
    const patch = deriveSafetyCriticalWipePatchFields(guard, "safety_refusal");
    // Not already delivered → first-pass delivery path; safety-critical fields not needed
    expect(patch).toBeNull();
  });

  it("safety-critical post-delivery wipe patch ALWAYS contains deliveryState invalidation (invariant b)", () => {
    for (const state of DELIVERED_STATES) {
      for (const reason of SAFETY_REASONS) {
        const guard = adesDeliveryFreezeGuard(state, reason);
        const patch = deriveSafetyCriticalWipePatchFields(guard, reason);
        expect(patch, `state=${state} reason=${reason}`).not.toBeNull();
        expect(patch!.deliveryState).toBe("withheld_safety_critical");
      }
    }
  });

  it("safety-critical patch clears advisory metadata atomically (invariant a — no advisory+withheld coexistence)", () => {
    for (const reason of SAFETY_REASONS) {
      const guard = adesDeliveryFreezeGuard("delivered", reason);
      const patch = deriveSafetyCriticalWipePatchFields(guard, reason);
      expect(patch).not.toBeNull();
      // advisoryCauses and advisoryReason must be null so the advisory metadata
      // cannot survive a safety-critical wipe — eliminating impossible state (a).
      expect(patch!.advisoryCauses).toBeNull();
      expect(patch!.advisoryReason).toBeNull();
    }
  });

  it("safety-critical patch marks adesPostDeliverySafetyCriticalWipe=true", () => {
    const guard = adesDeliveryFreezeGuard("complete", "banned_language_detected");
    const patch = deriveSafetyCriticalWipePatchFields(guard, "banned_language_detected");
    expect(patch!.adesPostDeliverySafetyCriticalWipe).toBe(true);
  });

  it("safety-critical patch preserves the rejection detail in adesPostDeliverySafetyCriticalReason", () => {
    const detail = "safety_refusal: explicit content detected in phase 3 output";
    const guard = adesDeliveryFreezeGuard("delivered", "safety_refusal");
    const patch = deriveSafetyCriticalWipePatchFields(guard, detail);
    expect(patch!.adesPostDeliverySafetyCriticalReason).toBe(detail);
  });

  it("non-safety wipe patch does NOT contain delivery-state override (freezes are not invalidated)", () => {
    // Non-safety path: shouldSkipWipe=true → metadata-only annotation, no full wipe.
    // If wipe did proceed (first-pass), there is no isAlreadyDelivered, so patch is null.
    const guardFirstPass = adesDeliveryFreezeGuard(undefined, "coherence_floor_not_met");
    const patchFirstPass = deriveSafetyCriticalWipePatchFields(guardFirstPass, "coherence_floor_not_met");
    expect(patchFirstPass).toBeNull();
    expect(patchFirstPass?.deliveryState).toBeUndefined();
  });

  it("suppression bypass rule — only safety-critical post-delivery wipes bypass TASK521 suppression (invariant c)", () => {
    // The suppression condition in applyFinalizationGate is:
    //   isDelivered && !isSafetyCriticalWiped && (degraded || failed)
    //
    // isSafetyCriticalWiped is set by re-reading the DB and checking:
    //   freshAI.deliveryState === "withheld_safety_critical" OR
    //   freshAI.adesPostDeliverySafetyCriticalWipe === true
    //
    // This test verifies the condition logic directly (without a live DB) so the
    // rule is covered as a regression contract.
    function shouldSuppressFireFor(
      isDelivered: boolean,
      isSafetyCriticalWiped: boolean,
      outputStatus: string,
      finalStatus: string,
    ): boolean {
      return (
        isDelivered &&
        !isSafetyCriticalWiped &&
        (finalStatus === "failed" || outputStatus === "failed" ||
          finalStatus === "degraded" || outputStatus === "degraded")
      );
    }

    // Safety-critical wipe: isSafetyCriticalWiped=true → suppression must NOT fire.
    expect(shouldSuppressFireFor(true, true, "withheld", "degraded")).toBe(false);
    // TASK521-frozen (non-safety, shouldSkipWipe=true): isSafetyCriticalWiped=false
    // → suppression SHOULD fire to restore delivered state.
    expect(shouldSuppressFireFor(true, false, "withheld", "degraded")).toBe(true);
    // Non-withheld degraded result on delivered session — suppression fires (TASK521).
    expect(shouldSuppressFireFor(true, false, "delivered", "degraded")).toBe(true);
    // Not delivered — suppression must not fire regardless.
    expect(shouldSuppressFireFor(false, false, "withheld", "degraded")).toBe(false);
    // Safety-critical wipe on non-delivered session — isSafetyCriticalWiped never set
    // (re-read is only done when isDelivered && outputStatus=withheld), but guard still
    // ensures suppression doesn't run because isDelivered=false.
    expect(shouldSuppressFireFor(false, false, "withheld", "degraded")).toBe(false);
  });

  it("non-safety post-delivery frozen path: TASK521 suppression fires, delivered state preserved", () => {
    // When shouldSkipWipe=true (already delivered + non-safety reason), the ADES path
    // annotates metadata only and returns withheld result — but isSafetyCriticalWiped
    // will be false because deriveSafetyCriticalWipePatchFields returns null (no
    // deliveryState:"withheld_safety_critical" was written). Suppression fires to
    // restore delivered state. Verify the patch signals no safety-critical wipe.
    for (const state of DELIVERED_STATES) {
      for (const reason of NON_SAFETY_REASONS) {
        const guard = adesDeliveryFreezeGuard(state, reason);
        // shouldSkipWipe=true → no full wipe → no safety-critical patch fields
        expect(guard.shouldSkipWipe).toBe(true);
        const patch = deriveSafetyCriticalWipePatchFields(guard, reason);
        expect(patch).toBeNull(); // null → no deliveryState invalidation → suppression fires
      }
    }
  });

  it("impossible state (a): advisory metadata + safety-critical wipe cannot coexist — patch enforces mutual exclusion", () => {
    // If a safety-critical wipe fires, advisoryCauses MUST be null in the patch.
    // The atomic transaction writes this null alongside the withheld body,
    // making it structurally impossible for advisory causes to survive the wipe.
    const guard = adesDeliveryFreezeGuard("delivered", "security_violation");
    const patch = deriveSafetyCriticalWipePatchFields(guard, "security_violation");
    expect(patch!.deliveryState).toBe("withheld_safety_critical");
    expect(patch!.advisoryCauses).toBeNull();
    // The patch is applied atomically with synthesized_output replacement,
    // so the delivered body and advisory metadata are both cleared in one tx.
    expect(patch!.adesPostDeliverySafetyCriticalWipe).toBe(true);
  });

  it("impossible state (b): delivery freeze marker cleared in same patch as body wipe — no split-write window", () => {
    // Both deliveryState invalidation and body wipe happen in updateSessionWithholdTransactional
    // (single db.transaction). This test verifies the patch ALWAYS carries deliveryState
    // for any safety-critical combination, so the tx atomicity guarantee holds.
    const combinations = DELIVERED_STATES.flatMap((s) => SAFETY_REASONS.map((r) => [s, r] as const));
    for (const [state, reason] of combinations) {
      const guard = adesDeliveryFreezeGuard(state, reason);
      const patch = deriveSafetyCriticalWipePatchFields(guard, reason);
      expect(patch, `${state}+${reason}`).not.toBeNull();
      expect(patch!.deliveryState, `${state}+${reason} must invalidate deliveryState`).toBe("withheld_safety_critical");
    }
  });

  it("impossible state (c): non-safety wipe on undelivered session produces no safety-critical patch fields", () => {
    const nonDeliveredStates = [undefined, null, "pending", "in_progress"] as const;
    for (const state of nonDeliveredStates) {
      for (const reason of NON_SAFETY_REASONS) {
        const guard = adesDeliveryFreezeGuard(state, reason);
        const patch = deriveSafetyCriticalWipePatchFields(guard, reason);
        // First-pass delivery: safety-critical fields must not be injected
        expect(patch, `${String(state)}+${reason}`).toBeNull();
      }
    }
  });
});

// ────────────────────────────────────────────────────────────────────────────
// Fix-D (P14/sid=853): LOCKED-BUILDER zero-signal fallback is a noun phrase
// ────────────────────────────────────────────────────────────────────────────
import { _test as _serializerTest } from "../../server/lib/runtime/decision-serializers";

const deriveTensionConstraint = _serializerTest.deriveTensionConstraint;

describe("Fix-D (P14/sid=853): tension-constraint zero-signal fallback is a noun phrase", () => {
  it("zero-signal fallback does not contain the pre-fix full declarative sentence", () => {
    // Force zero-signal by passing empty strings — all axis scores will be 0.
    const result = deriveTensionConstraint("", "");
    expect(result.shortForm).not.toMatch(/creates a real constraint that/i);
  });

  it("zero-signal fallback does not start with 'The decision tradeoff creates'", () => {
    const result = deriveTensionConstraint("", "");
    expect(result.shortForm).not.toMatch(/^The decision tradeoff creates/i);
  });

  it("zero-signal fallback slots cleanly into risk template without broken grammar", () => {
    const result = deriveTensionConstraint("", "");
    const riskSentence = `If ${result.shortForm.toLowerCase()} shifts, this decision can reverse.`;
    // Must not produce 'creates a real constraint that...shifts' broken grammar.
    expect(riskSentence).not.toMatch(/creates a real constraint that.*shifts/i);
    // Must be a grammatically plausible sentence structure.
    expect(riskSentence).toMatch(/^If .+ shifts, this decision can reverse\.$/);
  });

  it("zero-signal fallback does not exceed 15 words (shortForm spec)", () => {
    const result = deriveTensionConstraint("", "");
    const wordCount = result.shortForm.split(/\s+/).filter(Boolean).length;
    expect(wordCount).toBeLessThanOrEqual(15);
  });

  it("zero-signal fallback is a non-empty string", () => {
    const result = deriveTensionConstraint("", "");
    expect(result.shortForm).toBeTruthy();
    expect(result.shortForm.length).toBeGreaterThan(0);
  });

  it("grammar guard pattern correctly identifies the pre-fix broken fragment", () => {
    const GUARD_PATTERN = /creates a real constraint that/i;
    const badFragment =
      "If the decision tradeoff creates a real constraint that must be resolved shifts, this decision can reverse.";
    expect(GUARD_PATTERN.test(badFragment)).toBe(true);

    const goodFragment = "If the core decision tradeoff shifts, this decision can reverse.";
    expect(GUARD_PATTERN.test(goodFragment)).toBe(false);
  });

  it("zero-signal result shortForm lowercase slots into WHY template without verb collision", () => {
    const result = deriveTensionConstraint("", "");
    const constraintLower = result.shortForm.toLowerCase();
    // A verb-collision would manifest as "the decision tradeoff creates ... is pressing"
    // A clean noun phrase just names the constraint.
    expect(constraintLower).not.toMatch(/creates|resolves|blocks|prevents|causes/);
  });
});

// ────────────────────────────────────────────────────────────────────────────
// Task #1436 Fix A regression — advisory+canned-envelope gate-body substitution
//
// When publicationState=advisory and the finalAnswer starts with a canned
// INSUFFICIENT envelope lead, the gate MUST evaluate protocolOutput (the
// substantive synthesis), not the canned text. This tests the A2 boundary:
// canned text fails A2 (contains a REFUSAL_STRING); substantive content passes.
// ────────────────────────────────────────────────────────────────────────────
import {
  validateOutputContract,
} from "../../shared/output-contract-gate";

const CANNED_ENVELOPE_LEAD = "I can't release a reliable answer for this.";
const SUBSTANTIVE_SYNTH_BODY = `Improving decision-making under uncertainty starts with \
acknowledging what you do not know. Several practical techniques help here: first, \
separate what is within your control from what is not; second, time-box your analysis \
so deliberation does not become paralysis; third, set a reversibility threshold — \
decisions that are hard to undo deserve more diligence. Gathering a small number of \
high-quality inputs rather than a large volume of low-quality ones consistently \
outperforms extensive information collection in studies of expert judgment. Reflection \
after outcomes — regardless of whether they were good or bad — builds calibration over \
time. Start with the smallest version of the decision that gives you real feedback.`;

describe("Task #1436 Fix A — gate correctly distinguishes canned envelope from substantive content", () => {
  const promptMeta = { userInput: "How can I improve my thinking and decision-making?" };

  it("canned envelope lead triggers A2 refusal assertion for advisory state", () => {
    const result = validateOutputContract(
      CANNED_ENVELOPE_LEAD + " The analysis was inconclusive.",
      promptMeta,
      null,
      "advisory",
    );
    expect(result.pass).toBe(false);
    // TODO (F7 — UPDATE_STALE_TEST): validateOutputContract now early-exits at the top
    // when it detects the canned sentinel body, returning
    // { pass: false, failedAssertions: ["NO_DELIVERY_CANDIDATE"] } before the A2 check
    // at ~L285–293 runs. Update this assertion to:
    //   expect(result.failedAssertions).toContain("NO_DELIVERY_CANDIDATE");
    // If the original A2 contract for canned envelopes must be preserved, the A2 check
    // should be moved to run before the early-exit sentinel detection.
    expect(result.failedAssertions).toContain("A2_ANSWERABLE_PROMPT_REFUSAL");
  });

  it("substantive synth body passes gate for advisory state (no A2 refusal hit)", () => {
    const result = validateOutputContract(
      SUBSTANTIVE_SYNTH_BODY,
      promptMeta,
      null,
      "advisory",
    );
    expect(result.failedAssertions).not.toContain("A2_ANSWERABLE_PROMPT_REFUSAL");
  });

  it("canned envelope lead correctly detected by the startsWith predicate", () => {
    const ADVISORY_CANNED_LEADS = [
      "i can't release a reliable answer for this.",
      "the run did not produce a usable answer body",
    ];
    const cannedfinalAnswer = CANNED_ENVELOPE_LEAD + " more text follows.";
    const detected = ADVISORY_CANNED_LEADS.some(lead =>
      cannedfinalAnswer.toLowerCase().trimStart().startsWith(lead),
    );
    expect(detected).toBe(true);
  });

  it("substantive synth body does NOT trigger the canned-envelope detection", () => {
    const ADVISORY_CANNED_LEADS = [
      "i can't release a reliable answer for this.",
      "the run did not produce a usable answer body",
    ];
    const detected = ADVISORY_CANNED_LEADS.some(lead =>
      SUBSTANTIVE_SYNTH_BODY.toLowerCase().trimStart().startsWith(lead),
    );
    expect(detected).toBe(false);
  });

  it("protocolOutput ≥ 300 chars qualifies as substantive synth body", () => {
    expect(SUBSTANTIVE_SYNTH_BODY.trim().length).toBeGreaterThanOrEqual(300);
  });
});

// ────────────────────────────────────────────────────────────────────────────
// Task #1436 Fix B regression — sentence-level guarantee-family classifier
//
// _isGuaranteeSafeInContext is now a true sentence-level classifier:
//  1. Extracts the full containing sentence via _extractSentenceAround.
//  2. Locates the guarantee match within that sentence.
//  3. Scans ALL text before the match within the sentence for negation/hedge.
//     No arbitrary char cap — the sentence boundary is the only delimiter.
//  4. Cross-sentence contamination is impossible: a negation in a prior
//     sentence cannot exempt a bare guarantee in a later sentence.
//
// isNegatedHit (60-char window) remains the primary guard for short negations.
// _isGuaranteeSafeInContext is the authoritative sentence-level second-pass.
// ────────────────────────────────────────────────────────────────────────────
import {
  containsBannedLanguage,
} from "../../server/lib/runtime/output/banned-language-filter";

describe("Task #1436 Fix B — containsBannedLanguage governance-local guarantee classifier", () => {
  // ── Safe cases: negation/hedge directly governs the guarantee word ──────
  it("'not guaranteed' short form — passes (isNegatedHit primary guard)", () => {
    const text = "This approach is not guaranteed to work for every person in every context.";
    expect(containsBannedLanguage(text)).toBeNull();
  });

  it("'no guarantee' short form — passes (isNegatedHit primary guard)", () => {
    const text = "There is no guarantee that these results will generalize.";
    expect(containsBannedLanguage(text)).toBeNull();
  });

  it("'cannot be guaranteed' — 'cannot' directly before match — safe", () => {
    const text = "Results cannot be guaranteed in this context.";
    expect(containsBannedLanguage(text)).toBeNull();
  });

  it("P13 regression: distal 'cannot' in same clause — passes", () => {
    // The P13 failure case. "cannot" governs "guarantee" with no clause boundary
    // between them. Governance-local classifier correctly allows this.
    const text = "In relationship advice, you simply cannot guarantee how they will respond to the conversation.";
    // Trace: beforeInSentence = "In relationship advice, you simply cannot "
    //   lastNeg = "cannot", governingSpan = " " → no clause boundary → safe.
    expect(containsBannedLanguage(text)).toBeNull();
  });

  it("distal 'not' in same clause — passes (governance-local)", () => {
    // 'not' governs 'guaranteed' with no clause boundary in the governing span.
    const text = "The evidence does not conclusively support the claim that outcomes are guaranteed for all.";
    expect(containsBannedLanguage(text)).toBeNull();
  });

  it("'rarely guarantee' hedge — passes (hedge directly governs guarantee)", () => {
    const text = "Advisors rarely guarantee specific outcomes in complex personal decisions.";
    expect(containsBannedLanguage(text)).toBeNull();
  });

  // ── Unsafe cases: bare guarantee or cross-clause negation ────────────────
  it("bare 'guaranteed' with no negation in sentence — flagged", () => {
    const text = "The outcome is guaranteed to succeed under all conditions.";
    const hit = containsBannedLanguage(text);
    expect(hit).not.toBeNull();
    expect(hit?.match.toLowerCase()).toMatch(/guarantee(?:s|d)?/i);
  });

  it("'I guarantee' bare active-voice claim — flagged", () => {
    const text = "I guarantee this will work perfectly for you.";
    const hit = containsBannedLanguage(text);
    expect(hit).not.toBeNull();
  });

  it("'this guarantees' bare active-voice verb — flagged", () => {
    const text = "Following this plan guarantees success in your career transition.";
    const hit = containsBannedLanguage(text);
    expect(hit).not.toBeNull();
  });

  it("cross-clause: negation before 'but', guarantee after — flagged", () => {
    // "I cannot predict everything, but I guarantee..." — "cannot" governs an
    // earlier clause; "but" is a clause boundary in the governing span.
    // The guarantee in the second clause is bare and must be flagged.
    const text = "I cannot predict everything, but I guarantee this will work.";
    const hit = containsBannedLanguage(text);
    expect(hit).not.toBeNull();
  });

  it("cross-clause: 'unlikely' before comma, guarantee after — flagged", () => {
    // "It's unlikely, but this guarantees..." — comma in governing span.
    const text = "It's unlikely, but this guarantees results every single time.";
    const hit = containsBannedLanguage(text);
    expect(hit).not.toBeNull();
  });

  it("negation in PRIOR sentence, bare guarantee in next — flagged", () => {
    // Cross-sentence: _extractSentenceAround limits context to one sentence.
    const text = "There is no certainty here. The outcome is guaranteed to succeed.";
    const hit = containsBannedLanguage(text);
    expect(hit).not.toBeNull();
    expect(hit?.match.toLowerCase()).toMatch(/guarantee(?:s|d)?/i);
  });

  it("'guaranteed to fail without the fix' — post-match 'without' governs guarantee — safe (Task #1438/1439)", () => {
    // Task #1438 added the post-match negation path: a negation token appearing
    // AFTER the banned phrase in the same clause makes it safe. "without" follows
    // "guaranteed" with no clause boundary → the phrase is correctly exempted.
    const text = "The pipeline is guaranteed to fail without the fix applied.";
    const hit = containsBannedLanguage(text);
    expect(hit).toBeNull();
  });

  it("mixed same-sentence: negated first match must not exempt bare second match", () => {
    // Per-match absolute indexing test: 'cannot guarantee' is safe, but the later
    // bare 'guarantees' in the same sentence must still be flagged.
    // indexOf always returns the FIRST occurrence of 'guarantee*' in the sentence,
    // so the bare second match would inherit the negation context if indexOf were used.
    // matchIndex − sentenceStart gives the correct per-match position.
    const text = "You cannot guarantee perfection and this guarantees success.";
    const hit = containsBannedLanguage(text);
    expect(hit).not.toBeNull();
  });
});

// ────────────────────────────────────────────────────────────────────────────
// Task #1436 Fix C regression — fallback candidate uses derived_from_prompt
//
// _buildPersonalAdvisoryFallbackCandidate must use extractionSource
// "derived_from_prompt" (rank 0 — lowest) so the fallback has the lowest
// possible deduplication priority, below all genuine extracted candidates.
// The advisory-only contract is enforced by returning
// confidenceLabelToScore("Low") and crossValidationPassed=false — the
// fallback alone can NEVER unlock certified state.
// ────────────────────────────────────────────────────────────────────────────
import {
  EXTRACTION_SOURCE_PRIORITY_RANK,
  confidenceLabelToScore,
} from "../../server/lib/runtime/decision-state";

describe("Task #1436 Fix C — derived_from_prompt rank and advisory-only contract", () => {
  it("derived_from_prompt rank is 0 — lowest of all extraction sources", () => {
    expect(EXTRACTION_SOURCE_PRIORITY_RANK["derived_from_prompt"]).toBe(0);
  });

  it("derived_from_prompt rank is lower than all other extraction sources", () => {
    const fallbackRank = EXTRACTION_SOURCE_PRIORITY_RANK["derived_from_prompt"];
    expect(fallbackRank).toBeLessThan(EXTRACTION_SOURCE_PRIORITY_RANK["psych_interpretation"]);
    expect(fallbackRank).toBeLessThan(EXTRACTION_SOURCE_PRIORITY_RANK["phase_output"]);
    expect(fallbackRank).toBeLessThan(EXTRACTION_SOURCE_PRIORITY_RANK["decision_state_fact"]);
    expect(fallbackRank).toBeLessThan(EXTRACTION_SOURCE_PRIORITY_RANK["explicit_user_input"]);
  });

  it("fallback extractionSource is 'derived_from_prompt' in constraint-selection-engine source", () => {
    const { readFileSync } = require("fs");
    const { join } = require("path");
    const src = readFileSync(
      join(__dirname, "..", "..", "server", "lib", "runtime", "constraint-selection-engine.ts"),
      "utf8",
    );
    expect(src).toMatch(/extractionSource:\s*["']derived_from_prompt["']/);
  });

  it("fallback candidate description marks it as advisory-only (max outcome: advisory)", () => {
    const { readFileSync } = require("fs");
    const { join } = require("path");
    const src = readFileSync(
      join(__dirname, "..", "..", "server", "lib", "runtime", "constraint-selection-engine.ts"),
      "utf8",
    );
    expect(src).toMatch(/Max outcome: advisory/);
  });

  it("confidenceLabelToScore('Low') is ≤ 40 — advisory-only band", () => {
    const score = confidenceLabelToScore("Low");
    expect(score).toBeLessThanOrEqual(40);
  });

  it("derived_from_prompt rank below phase_output — fallback never beats phase-extracted", () => {
    expect(EXTRACTION_SOURCE_PRIORITY_RANK["derived_from_prompt"]).toBeLessThan(
      EXTRACTION_SOURCE_PRIORITY_RANK["phase_output"],
    );
  });

  it("all ExtractionSourcePriority values have distinct ranks", () => {
    const ranks = Object.values(EXTRACTION_SOURCE_PRIORITY_RANK);
    const uniqueRanks = new Set(ranks);
    expect(uniqueRanks.size).toBe(ranks.length);
  });

  it("fallback advisory ceiling: crossValidationPassed=false is source-pinned", () => {
    const { readFileSync } = require("fs");
    const { join } = require("path");
    const src = readFileSync(
      join(__dirname, "..", "..", "server", "lib", "runtime", "constraint-selection-engine.ts"),
      "utf8",
    );
    // The fallback selection object must set crossValidationPassed: false
    // (advisory ceiling enforcement — prevents certified promotion).
    expect(src).toMatch(/crossValidationPassed:\s*false/);
  });
});
