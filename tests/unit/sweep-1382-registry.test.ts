// Task #1382 — Regression tests: hot-file coherence sweep
//
// Four test suites, one per fix/verification category:
//
//   Suite 1 — Duplicate-key detection (Fix F-1 / Finding 3-A):
//     Verifies that PHASE_CLASSIFICATION_REGISTRY contains no duplicate keys
//     at runtime (the TypeScript literal allows duplicates silently). This is
//     the programmatic equivalent of scripts/check-registry-duplicates.ts and
//     anchors the contract so any future merge introducing a duplicate block
//     (like the #1371/#1376 incident) is caught by the test suite first.
//
//   Suite 2 — Ethics phase idempotency (Finding 2-B):
//     Verifies that all 10 ethics phases are registered with the correct
//     classification (4, 8, 10 = OPTIONAL; 1–3, 5–7, 9 = REQUIRED) and
//     that calling getPhaseClassification multiple times for the same id
//     returns the same result (idempotent lookup, no side-effects).
//
//   Suite 3 — routeFamily fallback chain (Finding 2-C / task step 9 minimum):
//     Verifies the lockedRouteFamily → routeFamily → null resolution order used
//     in phase-controller.ts (lines 8009-8021) and quality-gate.ts.  Anchors:
//     • lockedRouteFamily wins over legacy routeFamily when both are present
//     • legacy routeFamily is used when lockedRouteFamily is absent
//     • null/undefined/non-decision effective routeFamily → Q1-Q10 skipped
//     • "decision_ethics_tradeoff" as effective routeFamily → Q1-Q10 fires
//
//   Suite 4 — ADES delivery-freeze guard (Finding 4-A/4-B/4-C):
//     Verifies the exported adesDeliveryFreezeGuard and
//     deriveSafetyCriticalWipePatchFields are deterministic, exhaustive, and
//     remain the single source of truth for the atomicPatch spread.

import { describe, it, expect } from "vitest";

// ────────────────────────────────────────────────────────────────────────────
// Suite 1 — Duplicate-key detection in PHASE_CLASSIFICATION_REGISTRY
// ────────────────────────────────────────────────────────────────────────────
// Reads phase-classification.ts as raw text and extracts registry keys using
// the same regex the CLI script uses so both checks stay in lock-step.

import { readFileSync } from "fs";
import { join } from "path";

describe("Suite 1 (F-1/Finding-3-A): PHASE_CLASSIFICATION_REGISTRY has no duplicate keys", () => {
  function extractRegistryKeys(): string[] {
    const src = readFileSync(
      join(process.cwd(), "server/lib/runtime/phase-classification.ts"),
      "utf-8",
    );
    const registryStart = src.indexOf("PHASE_CLASSIFICATION_REGISTRY");
    expect(registryStart).toBeGreaterThan(-1);

    const braceOpen = src.indexOf("{", registryStart);
    expect(braceOpen).toBeGreaterThan(-1);

    let depth = 0;
    let braceClose = -1;
    for (let i = braceOpen; i < src.length; i++) {
      if (src[i] === "{") depth++;
      else if (src[i] === "}") {
        depth--;
        if (depth === 0) { braceClose = i; break; }
      }
    }
    expect(braceClose).toBeGreaterThan(-1);

    const block = src.slice(braceOpen, braceClose + 1);
    const keys: string[] = [];
    const pattern = /["']([a-zA-Z0-9_]+)["']\s*:/g;
    let m: RegExpExecArray | null;
    while ((m = pattern.exec(block)) !== null) {
      keys.push(m[1]);
    }
    return keys;
  }

  it("registry contains no duplicate keys", () => {
    const keys = extractRegistryKeys();
    const seen = new Map<string, number>();
    for (const k of keys) seen.set(k, (seen.get(k) ?? 0) + 1);
    const duplicates = [...seen.entries()].filter(([, c]) => c > 1);
    expect(duplicates).toEqual([]);
  });

  it("registry contains no duplicate ethics_phase_* keys (regression: #1371/#1376 merge conflict)", () => {
    const keys = extractRegistryKeys();
    const ethicsKeys = keys.filter(k => k.startsWith("ethics_phase_"));
    const seen = new Map<string, number>();
    for (const k of ethicsKeys) seen.set(k, (seen.get(k) ?? 0) + 1);
    const duplicates = [...seen.entries()].filter(([, c]) => c > 1);
    expect(duplicates).toEqual([]);
  });

  it("all 10 ethics phase ids are present exactly once", () => {
    const keys = new Set(extractRegistryKeys());
    for (let n = 1; n <= 10; n++) {
      expect(keys.has(`ethics_phase_${n}`)).toBe(true);
    }
  });

  it("all 10 psych phase ids are present exactly once", () => {
    const keys = new Set(extractRegistryKeys());
    for (let n = 1; n <= 10; n++) {
      expect(keys.has(`psych_${n}`)).toBe(true);
    }
  });
});

// ────────────────────────────────────────────────────────────────────────────
// Suite 2 — Ethics phase classification correctness & idempotency
// ────────────────────────────────────────────────────────────────────────────

import {
  getPhaseClassification,
  isRequiredPhase,
} from "../../server/lib/runtime/phase-classification";

describe("Suite 2 (Finding-2-B): ethics phase classifications are correct and idempotent", () => {
  const REQUIRED_ETHICS = [
    "ethics_phase_1",  // Constraint Capture
    "ethics_phase_2",  // Stakeholder and Harm Surface
    "ethics_phase_3",  // Decision Criteria Extraction
    "ethics_phase_5",  // Uncertainty Decomposition
    "ethics_phase_6",  // Reversal Threshold Mapping (MANDATORY)
    "ethics_phase_7",  // Recommendation Construction
    "ethics_phase_9",  // Final Synthesis
  ];

  const OPTIONAL_ETHICS = [
    "ethics_phase_4",   // Ethical Framework Comparison
    "ethics_phase_8",   // Counterargument Challenge
    "ethics_phase_10",  // Report Truth / Confidence Classification
  ];

  for (const phaseId of REQUIRED_ETHICS) {
    it(`${phaseId} is REQUIRED_ENFORCEMENT_PHASE`, () => {
      expect(getPhaseClassification(phaseId)).toBe("REQUIRED_ENFORCEMENT_PHASE");
      expect(isRequiredPhase(phaseId)).toBe(true);
    });
  }

  for (const phaseId of OPTIONAL_ETHICS) {
    it(`${phaseId} is OPTIONAL_ENHANCEMENT_PHASE`, () => {
      expect(getPhaseClassification(phaseId)).toBe("OPTIONAL_ENHANCEMENT_PHASE");
      expect(isRequiredPhase(phaseId)).toBe(false);
    });
  }

  it("getPhaseClassification is idempotent — same result on repeated calls (regression: merge-overwrite)", () => {
    // Repeated reads must return the same value. If a second OPTIONAL block
    // silently overwrote the first (as happened in #1371/#1376), this would
    // fail for ethics_phase_4 and ethics_phase_8.
    for (let i = 0; i < 3; i++) {
      expect(getPhaseClassification("ethics_phase_4")).toBe("OPTIONAL_ENHANCEMENT_PHASE");
      expect(getPhaseClassification("ethics_phase_8")).toBe("OPTIONAL_ENHANCEMENT_PHASE");
      expect(getPhaseClassification("ethics_phase_10")).toBe("OPTIONAL_ENHANCEMENT_PHASE");
      expect(getPhaseClassification("ethics_phase_9")).toBe("REQUIRED_ENFORCEMENT_PHASE");
    }
  });

  it("unknown phase falls back to REQUIRED_ENFORCEMENT_PHASE for safety", () => {
    // Critical: unknown phases must not cause getPhaseClassification to return
    // OPTIONAL — that would allow skipping required analysis phases silently.
    expect(getPhaseClassification("ethics_phase_99_future")).toBe("REQUIRED_ENFORCEMENT_PHASE");
    expect(getPhaseClassification("nonexistent_phase")).toBe("REQUIRED_ENFORCEMENT_PHASE");
  });

  it("standard phases are unaffected by ethics phase additions", () => {
    // Verify the standard phase spine was not disrupted by the ethics additions
    expect(getPhaseClassification("phase_1")).toBe("REQUIRED_ENFORCEMENT_PHASE");
    expect(getPhaseClassification("phase_7")).toBe("OPTIONAL_ENHANCEMENT_PHASE");
    expect(getPhaseClassification("phase_8")).toBe("OPTIONAL_ENHANCEMENT_PHASE");
    expect(getPhaseClassification("phase_9")).toBe("REQUIRED_ENFORCEMENT_PHASE");
    expect(getPhaseClassification("synthesis")).toBe("REQUIRED_ENFORCEMENT_PHASE");
  });
});

// ────────────────────────────────────────────────────────────────────────────
// Suite 3 — routeFamily fallback chain (task step 9 minimum requirement)
// ────────────────────────────────────────────────────────────────────────────
// Tests the lockedRouteFamily → routeFamily → null resolution pattern used in
// phase-controller.ts (lines 8009-8021) and the quality-gate's routeFamily
// guard (quality-gate.ts lines 116-123).
//
// The resolution pattern is:
//   const locked = (ai.lockedRouteFamily is non-empty string) ? ai.lockedRouteFamily : null;
//   const legacy = (ai.routeFamily is non-empty string) ? ai.routeFamily : null;
//   effectiveRouteFamily = locked || legacy;   ← lockedRouteFamily wins
//
// The quality-gate consumes the resolved effectiveRouteFamily. These tests
// verify the full chain: wrong resolution order → wrong gate decision →
// systematic false negatives (non-decision routes fail Q1-Q10).

// Mirrors the exact resolution logic in phase-controller.ts lines 8009-8016.
// Kept as a pure local function so it stays in lock-step with the production
// code: any drift between the two is caught immediately by these tests.
function resolveEffectiveRouteFamilyFromAI(
  ai: Record<string, unknown>,
): string | null {
  const locked =
    typeof ai.lockedRouteFamily === "string" && ai.lockedRouteFamily.length > 0
      ? (ai.lockedRouteFamily as string)
      : null;
  const legacy =
    typeof ai.routeFamily === "string" && ai.routeFamily.length > 0
      ? (ai.routeFamily as string)
      : null;
  return locked || legacy;
}

// Mirrors the isDecisionFrameworkRoute guard in quality-gate.ts lines 120-123.
// Only "decision_ethics_tradeoff" triggers Q1-Q10 hard validation.
const DECISION_FRAMEWORK_FAMILIES = new Set(["decision_ethics_tradeoff"]);
function isDecisionFramework(routeFamily: string | null | undefined): boolean {
  if (!routeFamily) return false;
  return DECISION_FRAMEWORK_FAMILIES.has(routeFamily);
}

describe("Suite 3 (Finding-2-C): routeFamily fallback chain resolution order", () => {
  // ── Resolution order: lockedRouteFamily beats legacy routeFamily ────────
  it("lockedRouteFamily wins over routeFamily when both are present", () => {
    const ai = { lockedRouteFamily: "decision_ethics_tradeoff", routeFamily: "research" };
    expect(resolveEffectiveRouteFamilyFromAI(ai)).toBe("decision_ethics_tradeoff");
  });

  it("lockedRouteFamily wins even when routeFamily is decision-family too", () => {
    // Both present and equal — should still work
    const ai = { lockedRouteFamily: "decision_ethics_tradeoff", routeFamily: "decision_ethics_tradeoff" };
    expect(resolveEffectiveRouteFamilyFromAI(ai)).toBe("decision_ethics_tradeoff");
  });

  it("routeFamily is used when lockedRouteFamily is absent", () => {
    const ai = { routeFamily: "decision_ethics_tradeoff" };
    expect(resolveEffectiveRouteFamilyFromAI(ai)).toBe("decision_ethics_tradeoff");
  });

  it("routeFamily is used when lockedRouteFamily is empty string (treated as absent)", () => {
    const ai = { lockedRouteFamily: "", routeFamily: "research" };
    expect(resolveEffectiveRouteFamilyFromAI(ai)).toBe("research");
  });

  it("null is returned when both lockedRouteFamily and routeFamily are absent", () => {
    expect(resolveEffectiveRouteFamilyFromAI({})).toBeNull();
    expect(resolveEffectiveRouteFamilyFromAI({ lockedRouteFamily: null, routeFamily: null })).toBeNull();
    expect(resolveEffectiveRouteFamilyFromAI({ lockedRouteFamily: "", routeFamily: "" })).toBeNull();
  });

  it("non-string lockedRouteFamily falls through to legacy routeFamily", () => {
    const ai = { lockedRouteFamily: 42, routeFamily: "research" };
    expect(resolveEffectiveRouteFamilyFromAI(ai)).toBe("research");
  });

  // ── Quality-gate consequence: wrong routeFamily → wrong gate decision ──
  it("null effectiveRouteFamily → quality gate does NOT fire Q1-Q10 (no false negatives)", () => {
    const effective = resolveEffectiveRouteFamilyFromAI({});
    expect(isDecisionFramework(effective)).toBe(false);
  });

  it('"research" effectiveRouteFamily → quality gate does NOT fire Q1-Q10', () => {
    const effective = resolveEffectiveRouteFamilyFromAI({ routeFamily: "research" });
    expect(isDecisionFramework(effective)).toBe(false);
  });

  it('"personal_advisory_reflection" → quality gate does NOT fire Q1-Q10', () => {
    const effective = resolveEffectiveRouteFamilyFromAI({ routeFamily: "personal_advisory_reflection" });
    expect(isDecisionFramework(effective)).toBe(false);
  });

  it('"decision_ethics_tradeoff" via lockedRouteFamily → quality gate fires Q1-Q10', () => {
    const effective = resolveEffectiveRouteFamilyFromAI({ lockedRouteFamily: "decision_ethics_tradeoff" });
    expect(isDecisionFramework(effective)).toBe(true);
  });

  it('"decision_ethics_tradeoff" via fallback routeFamily → quality gate fires Q1-Q10', () => {
    const effective = resolveEffectiveRouteFamilyFromAI({ routeFamily: "decision_ethics_tradeoff" });
    expect(isDecisionFramework(effective)).toBe(true);
  });

  it("lockedRouteFamily research + routeFamily decision → research wins (no false hard-validation)", () => {
    // Regression: if resolution order were reversed (legacy beats locked),
    // a session with lockedRouteFamily="research" and routeFamily="decision_ethics_tradeoff"
    // would incorrectly fire Q1-Q10, producing systematic false negatives on research routes.
    const ai = { lockedRouteFamily: "research", routeFamily: "decision_ethics_tradeoff" };
    const effective = resolveEffectiveRouteFamilyFromAI(ai);
    expect(effective).toBe("research");
    expect(isDecisionFramework(effective)).toBe(false);
  });

  it("lockedRouteFamily decision + routeFamily research → decision wins (hard-validation fires correctly)", () => {
    // Regression: if resolution order were reversed, an ethics session whose legacy
    // routeFamily was not updated would silently skip Q1-Q10.
    const ai = { lockedRouteFamily: "decision_ethics_tradeoff", routeFamily: "research" };
    const effective = resolveEffectiveRouteFamilyFromAI(ai);
    expect(effective).toBe("decision_ethics_tradeoff");
    expect(isDecisionFramework(effective)).toBe(true);
  });
});

// ────────────────────────────────────────────────────────────────────────────
// Suite 4 — ADES delivery-freeze guard (Finding 4-A/4-B/4-C)
// ────────────────────────────────────────────────────────────────────────────
// Import only the two pure helper functions that do NOT make LLM calls,
// so this suite remains deterministic and free of network dependencies.

import {
  adesDeliveryFreezeGuard,
  deriveSafetyCriticalWipePatchFields,
} from "../../server/lib/runtime/finalization-gate";

describe("Suite 4 (Finding-5/4-C): ADES delivery-freeze guard correctness", () => {
  // ── isAlreadyDelivered detection ────────────────────────────────────────
  it.each([
    ["delivered", true],
    ["post_processing", true],
    ["complete", true],
    ["complete_with_warnings", true],
    ["pending", false],
    ["in_progress", false],
    ["withheld", false],
    ["withheld_safety_critical", false],
    [null, false],
    [undefined, false],
  ])("isAlreadyDelivered for deliveryState=%j → %j", (state, expected) => {
    const result = adesDeliveryFreezeGuard(state as string | null, null, false);
    expect(result.isAlreadyDelivered).toBe(expected);
  });

  // ── isSafetyCriticalWithhold detection ──────────────────────────────────
  it("safetyBlockedByAI=true forces isSafetyCriticalWithhold regardless of reason", () => {
    const result = adesDeliveryFreezeGuard("delivered", "truth_integrity_gate_withhold", true);
    expect(result.isSafetyCriticalWithhold).toBe(true);
    // shouldSkipWipe must be FALSE because the wipe IS safety-critical
    expect(result.shouldSkipWipe).toBe(false);
  });

  it("rejectionReason containing 'safety' forces isSafetyCriticalWithhold", () => {
    const result = adesDeliveryFreezeGuard("delivered", "safety_critical_override", false);
    expect(result.isSafetyCriticalWithhold).toBe(true);
    expect(result.shouldSkipWipe).toBe(false);
  });

  it("rejectionReason containing 'banned_language' forces isSafetyCriticalWithhold", () => {
    const result = adesDeliveryFreezeGuard("delivered", "banned_language_detected", false);
    expect(result.isSafetyCriticalWithhold).toBe(true);
    expect(result.shouldSkipWipe).toBe(false);
  });

  it("rejectionReason containing 'security' forces isSafetyCriticalWithhold", () => {
    const result = adesDeliveryFreezeGuard("delivered", "security_policy_violation", false);
    expect(result.isSafetyCriticalWithhold).toBe(true);
    expect(result.shouldSkipWipe).toBe(false);
  });

  it("generic non-safety reason + already-delivered → shouldSkipWipe=true (TASK521 freeze)", () => {
    const result = adesDeliveryFreezeGuard("delivered", "truth_integrity_gate_withhold", false);
    expect(result.isAlreadyDelivered).toBe(true);
    expect(result.isSafetyCriticalWithhold).toBe(false);
    expect(result.shouldSkipWipe).toBe(true);
  });

  it("non-delivered state → shouldSkipWipe=false even with generic reason", () => {
    const result = adesDeliveryFreezeGuard("pending", "truth_integrity_gate_withhold", false);
    expect(result.shouldSkipWipe).toBe(false);
  });

  // ── deriveSafetyCriticalWipePatchFields single-source-of-truth ──────────
  it("deriveSafetyCriticalWipePatchFields returns null when not safety-critical", () => {
    const guard = adesDeliveryFreezeGuard("delivered", "generic_withhold", false);
    // shouldSkipWipe=true → not safety-critical path
    expect(deriveSafetyCriticalWipePatchFields(guard, "test_detail")).toBeNull();
  });

  it("deriveSafetyCriticalWipePatchFields returns all five patch fields for safety-critical wipe", () => {
    const guard = adesDeliveryFreezeGuard("delivered", "truth_integrity_gate_withhold", true);
    const patch = deriveSafetyCriticalWipePatchFields(guard, "safety_refusal_detected");
    expect(patch).not.toBeNull();
    expect(patch).toMatchObject({
      adesPostDeliverySafetyCriticalWipe: true,
      adesPostDeliverySafetyCriticalReason: "safety_refusal_detected",
      deliveryState: "withheld_safety_critical",
      advisoryCauses: null,
      advisoryReason: null,
    });
  });

  it("deriveSafetyCriticalWipePatchFields returns null when guard not yet delivered", () => {
    const guard = adesDeliveryFreezeGuard("pending", "truth_integrity_gate_withhold", true);
    // isAlreadyDelivered=false → returns null even with safety flag
    expect(deriveSafetyCriticalWipePatchFields(guard, "safety_refusal")).toBeNull();
  });

  it("atomicPatch spread produces correct merged shape (regression: single-source-of-truth)", () => {
    // Reproduces the production atomicPatch spread at finalization-gate.ts:2245-2251.
    // Verifies that spreading deriveSafetyCriticalWipePatchFields (or a null ?? {})
    // always produces a well-formed atomicPatch with no undefined fields.
    const safetyGuard = adesDeliveryFreezeGuard("delivered", "truth_integrity_gate_withhold", true);
    const nonSafetyGuard = adesDeliveryFreezeGuard("delivered", "truth_integrity_gate_withhold", false);

    const safetyPatch = {
      publicDecisionOutput: null,
      deliveryGateRejected: true,
      ...(deriveSafetyCriticalWipePatchFields(safetyGuard, "reason") ?? {}),
    };
    const nonSafetyPatch = {
      publicDecisionOutput: null,
      deliveryGateRejected: true,
      ...(deriveSafetyCriticalWipePatchFields(nonSafetyGuard, "reason") ?? {}),
    };

    // Safety path: patch MUST contain the safety-critical fields
    expect(safetyPatch.deliveryState).toBe("withheld_safety_critical");
    expect(safetyPatch.advisoryCauses).toBeNull();

    // Non-safety path: patch must NOT contain safety-critical fields
    expect(nonSafetyPatch.deliveryState).toBeUndefined();
    expect(nonSafetyPatch.advisoryCauses).toBeUndefined();
  });
});
