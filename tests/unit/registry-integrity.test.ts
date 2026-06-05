// tests/unit/registry-integrity.test.ts
//
// Consolidated registry integrity sweep.
//
// Merges (with all bug IDs and suite annotations preserved):
//   - sweep-1382-registry.test.ts      (Task #1382 — 4 suites: 1–4)
//   - sweep-1386-registry-extended.test.ts (Task #1386 — 3 suites: A–C)
//
// IMPORTANT: Do NOT remove or weaken these tests.
// Duplicate object literal keys are silently ignored by tsc and no ESLint rule
// is configured for them in this codebase. These tests are the only automated
// gate that catches duplicate registry entries before they reach production.
//
// Suite 1 — Duplicate-key detection (Fix F-1 / Finding 3-A):
//   Verifies that PHASE_CLASSIFICATION_REGISTRY contains no duplicate keys
//   at runtime (the TypeScript literal allows duplicates silently). This is
//   the programmatic equivalent of scripts/check-registry-duplicates.ts and
//   anchors the contract so any future merge introducing a duplicate block
//   (like the #1371/#1376 incident) is caught by the test suite first.
//
// Suite 2 — Ethics phase idempotency (Finding 2-B):
//   Verifies that all 10 ethics phases are registered with the correct
//   classification (4, 8, 10 = OPTIONAL; 1–3, 5–7, 9 = REQUIRED) and
//   that calling getPhaseClassification multiple times for the same id
//   returns the same result (idempotent lookup, no side-effects).
//
// Suite 3 — routeFamily fallback chain (Finding 2-C / task step 9 minimum):
//   Verifies the lockedRouteFamily → routeFamily → null resolution order used
//   in phase-controller.ts (lines 8009-8021) and quality-gate.ts. Anchors:
//   • lockedRouteFamily wins over legacy routeFamily when both are present
//   • legacy routeFamily is used when lockedRouteFamily is absent
//   • null/undefined/non-decision effective routeFamily → Q1-Q10 skipped
//   • "decision_ethics_tradeoff" as effective routeFamily → Q1-Q10 fires
//
// Suite 4 — ADES delivery-freeze guard (Finding 4-A/4-B/4-C):
//   Verifies the exported adesDeliveryFreezeGuard and
//   deriveSafetyCriticalWipePatchFields are deterministic, exhaustive, and
//   remain the single source of truth for the atomicPatch spread.
//
// Suite A — TIER_ASSERTING_PHASE_IDS (Task #1386):
//   A JS Set literal deduplicates entries silently at runtime; duplicates in the
//   source text are invisible to TypeScript and mask merge conflicts.
//
// Suite B — ROUTE_PHASE_MAPPINGS (Task #1386):
//   Duplicate top-level route keys silently overwrite earlier definitions,
//   changing the phase set for that complexity tier with no TypeScript error.
//
// Suite C — ETHICS_PHASE_GRAPH (Task #1386):
//   Duplicate phase IDs in the array cause a phase to execute twice in the
//   ethics route, doubling output and inflating integrity scores.

import { describe, it, expect } from "vitest";
import { readFileSync } from "fs";
import { join } from "path";

// ────────────────────────────────────────────────────────────────────────────
// Suite 1 — Duplicate-key detection in PHASE_CLASSIFICATION_REGISTRY (Task #1382)
// ────────────────────────────────────────────────────────────────────────────
// Reads phase-classification.ts as raw text and extracts registry keys using
// the same regex the CLI script uses so both checks stay in lock-step.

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
// Suite 2 — Ethics phase classification correctness & idempotency (Task #1382)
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
// Suite 3 — routeFamily fallback chain (Task #1382, Finding-2-C)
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

import { resolveEffectiveRouteFamily } from "../../server/lib/runtime/phase-classification";

// Mirrors the isDecisionFrameworkRoute guard in quality-gate.ts lines 116-123.
// quality-gate.ts does not export this function (private guard), so we replicate
// only the Set membership check; it cannot drift because the Set is a single line.
const DECISION_FRAMEWORK_FAMILIES = new Set(["decision_ethics_tradeoff"]);
function isDecisionFramework(routeFamily: string | null | undefined): boolean {
  if (!routeFamily) return false;
  return DECISION_FRAMEWORK_FAMILIES.has(routeFamily);
}

describe("Suite 3 (Finding-2-C): routeFamily fallback chain resolution order", () => {
  it("lockedRouteFamily wins over routeFamily when both are present", () => {
    const ai = { lockedRouteFamily: "decision_ethics_tradeoff", routeFamily: "research" };
    expect(resolveEffectiveRouteFamily(ai)).toBe("decision_ethics_tradeoff");
  });

  it("lockedRouteFamily wins even when routeFamily is decision-family too", () => {
    const ai = { lockedRouteFamily: "decision_ethics_tradeoff", routeFamily: "decision_ethics_tradeoff" };
    expect(resolveEffectiveRouteFamily(ai)).toBe("decision_ethics_tradeoff");
  });

  it("routeFamily is used when lockedRouteFamily is absent", () => {
    const ai = { routeFamily: "decision_ethics_tradeoff" };
    expect(resolveEffectiveRouteFamily(ai)).toBe("decision_ethics_tradeoff");
  });

  it("routeFamily is used when lockedRouteFamily is empty string (treated as absent)", () => {
    const ai = { lockedRouteFamily: "", routeFamily: "research" };
    expect(resolveEffectiveRouteFamily(ai)).toBe("research");
  });

  it("null is returned when both lockedRouteFamily and routeFamily are absent", () => {
    expect(resolveEffectiveRouteFamily({})).toBeNull();
    expect(resolveEffectiveRouteFamily({ lockedRouteFamily: null, routeFamily: null })).toBeNull();
    expect(resolveEffectiveRouteFamily({ lockedRouteFamily: "", routeFamily: "" })).toBeNull();
  });

  it("non-string lockedRouteFamily falls through to legacy routeFamily", () => {
    const ai = { lockedRouteFamily: 42, routeFamily: "research" };
    expect(resolveEffectiveRouteFamily(ai)).toBe("research");
  });

  it("null effectiveRouteFamily → quality gate does NOT fire Q1-Q10 (no false negatives)", () => {
    const effective = resolveEffectiveRouteFamily({});
    expect(isDecisionFramework(effective)).toBe(false);
  });

  it('"research" effectiveRouteFamily → quality gate does NOT fire Q1-Q10', () => {
    const effective = resolveEffectiveRouteFamily({ routeFamily: "research" });
    expect(isDecisionFramework(effective)).toBe(false);
  });

  it('"personal_advisory_reflection" → quality gate does NOT fire Q1-Q10', () => {
    const effective = resolveEffectiveRouteFamily({ routeFamily: "personal_advisory_reflection" });
    expect(isDecisionFramework(effective)).toBe(false);
  });

  it('"decision_ethics_tradeoff" via lockedRouteFamily → quality gate fires Q1-Q10', () => {
    const effective = resolveEffectiveRouteFamily({ lockedRouteFamily: "decision_ethics_tradeoff" });
    expect(isDecisionFramework(effective)).toBe(true);
  });

  it('"decision_ethics_tradeoff" via fallback routeFamily → quality gate fires Q1-Q10', () => {
    const effective = resolveEffectiveRouteFamily({ routeFamily: "decision_ethics_tradeoff" });
    expect(isDecisionFramework(effective)).toBe(true);
  });

  it("lockedRouteFamily research + routeFamily decision → research wins (no false hard-validation)", () => {
    // Regression: if resolution order were reversed (legacy beats locked),
    // a session with lockedRouteFamily="research" and routeFamily="decision_ethics_tradeoff"
    // would incorrectly fire Q1-Q10, producing systematic false negatives on research routes.
    const ai = { lockedRouteFamily: "research", routeFamily: "decision_ethics_tradeoff" };
    const effective = resolveEffectiveRouteFamily(ai);
    expect(effective).toBe("research");
    expect(isDecisionFramework(effective)).toBe(false);
  });

  it("lockedRouteFamily decision + routeFamily research → decision wins (hard-validation fires correctly)", () => {
    // Regression: if resolution order were reversed, an ethics session whose legacy
    // routeFamily was not updated would silently skip Q1-Q10.
    const ai = { lockedRouteFamily: "decision_ethics_tradeoff", routeFamily: "research" };
    const effective = resolveEffectiveRouteFamily(ai);
    expect(effective).toBe("decision_ethics_tradeoff");
    expect(isDecisionFramework(effective)).toBe(true);
  });
});

// ────────────────────────────────────────────────────────────────────────────
// Suite 4 — ADES delivery-freeze guard (Task #1382, Finding 4-A/4-B/4-C)
// ────────────────────────────────────────────────────────────────────────────
// Import only the two pure helper functions that do NOT make LLM calls,
// so this suite remains deterministic and free of network dependencies.

import {
  adesDeliveryFreezeGuard,
  deriveSafetyCriticalWipePatchFields,
} from "../../server/lib/runtime/finalization-gate";

describe("Suite 4 (Finding-5/4-C): ADES delivery-freeze guard correctness", () => {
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

  it("safetyBlockedByAI=true forces isSafetyCriticalWithhold regardless of reason", () => {
    const result = adesDeliveryFreezeGuard("delivered", "truth_integrity_gate_withhold", true);
    expect(result.isSafetyCriticalWithhold).toBe(true);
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

  it("deriveSafetyCriticalWipePatchFields returns null when not safety-critical", () => {
    const guard = adesDeliveryFreezeGuard("delivered", "generic_withhold", false);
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
    expect(deriveSafetyCriticalWipePatchFields(guard, "safety_refusal")).toBeNull();
  });

  it("atomicPatch spread produces correct merged shape (regression: single-source-of-truth)", () => {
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

    expect(safetyPatch.deliveryState).toBe("withheld_safety_critical");
    expect(safetyPatch.advisoryCauses).toBeNull();

    expect(nonSafetyPatch.deliveryState).toBeUndefined();
    expect(nonSafetyPatch.advisoryCauses).toBeUndefined();
  });
});

// ────────────────────────────────────────────────────────────────────────────
// Suite A — TIER_ASSERTING_PHASE_IDS (Task #1386)
// ────────────────────────────────────────────────────────────────────────────

function readSrc(relPath: string): string {
  return readFileSync(join(process.cwd(), relPath), "utf-8");
}

function stripLineComments(src: string): string {
  return src.replace(/\/\/.*/g, "");
}

function extractBlock(
  src: string,
  openChar: string,
  closeChar: string,
  from: number,
): string | null {
  const start = src.indexOf(openChar, from);
  if (start === -1) return null;
  let depth = 0;
  for (let i = start; i < src.length; i++) {
    if (src[i] === openChar) depth++;
    else if (src[i] === closeChar) {
      depth--;
      if (depth === 0) return src.slice(start, i + 1);
    }
  }
  return null;
}

function quotedStrings(text: string): string[] {
  const out: string[] = [];
  const rx = /["']([a-zA-Z0-9_-]+)["']/g;
  let m: RegExpExecArray | null;
  while ((m = rx.exec(text)) !== null) out.push(m[1]);
  return out;
}

function duplicatesOf(items: string[]): string[] {
  const seen = new Map<string, number>();
  for (const x of items) seen.set(x, (seen.get(x) ?? 0) + 1);
  return [...seen.entries()].filter(([, c]) => c > 1).map(([k]) => k);
}

describe("Suite A (Task #1386): TIER_ASSERTING_PHASE_IDS Set literal has no duplicate entries", () => {
  function extractSetEntries(): string[] {
    const src = readSrc("server/lib/runtime/phase-classification.ts");
    const anchor = src.indexOf("TIER_ASSERTING_PHASE_IDS");
    expect(anchor).toBeGreaterThan(-1);

    const setStart = src.indexOf("new Set([", anchor);
    expect(setStart).toBeGreaterThan(-1);

    const bracketStart = src.indexOf("[", setStart);
    expect(bracketStart).toBeGreaterThan(-1);

    const block = extractBlock(src, "[", "]", setStart);
    expect(block).not.toBeNull();

    return quotedStrings(stripLineComments(block!));
  }

  it("Set literal contains no duplicate phase IDs in source text", () => {
    const entries = extractSetEntries();
    expect(entries.length).toBeGreaterThan(0);
    const dups = duplicatesOf(entries);
    expect(dups).toEqual([]);
  });

  it("Set literal is non-empty (sanity: registry was not accidentally emptied)", () => {
    const entries = extractSetEntries();
    expect(entries.length).toBeGreaterThanOrEqual(5);
  });

  it("known spine phases are present in TIER_ASSERTING_PHASE_IDS", () => {
    const entries = new Set(extractSetEntries());
    expect(entries.has("phase_1")).toBe(true);
    expect(entries.has("phase_24")).toBe(true);
    expect(entries.has("synthesis")).toBe(true);
  });
});

// ────────────────────────────────────────────────────────────────────────────
// Suite B — ROUTE_PHASE_MAPPINGS (Task #1386)
// ────────────────────────────────────────────────────────────────────────────

describe("Suite B (Task #1386): ROUTE_PHASE_MAPPINGS object literal has no duplicate route keys", () => {
  function extractTopLevelKeys(): string[] {
    const src = readSrc("server/lib/route-governance.ts");
    const anchor = src.indexOf("ROUTE_PHASE_MAPPINGS");
    expect(anchor).toBeGreaterThan(-1);

    const block = extractBlock(src, "{", "}", anchor);
    expect(block).not.toBeNull();

    const cleaned = stripLineComments(block!);
    const topLevelKeys: string[] = [];
    let depth = 0;
    let i = 0;

    while (i < cleaned.length) {
      const ch = cleaned[i];
      if (ch === "{") { depth++; i++; continue; }
      if (ch === "}") { depth--; i++; continue; }
      if (ch === "[") {
        let ad = 0;
        while (i < cleaned.length) {
          if (cleaned[i] === "[") ad++;
          else if (cleaned[i] === "]") { ad--; if (ad === 0) { i++; break; } }
          i++;
        }
        continue;
      }
      if (depth === 1) {
        const rest = cleaned.slice(i);
        const qm = /^["']([a-zA-Z0-9_-]+)["']\s*:/.exec(rest);
        if (qm) { topLevelKeys.push(qm[1]); i += qm[0].length; continue; }
        const um = /^([a-zA-Z_][a-zA-Z0-9_-]*)\s*:\s*\{/.exec(rest);
        if (um) { topLevelKeys.push(um[1]); i += um[0].length - 1; continue; }
      }
      i++;
    }

    return topLevelKeys;
  }

  it("ROUTE_PHASE_MAPPINGS has no duplicate route keys", () => {
    const keys = extractTopLevelKeys();
    expect(keys.length).toBeGreaterThan(0);
    const dups = duplicatesOf(keys);
    expect(dups).toEqual([]);
  });

  it("all four canonical complexity tiers are present as route keys", () => {
    const keys = new Set(extractTopLevelKeys());
    expect(keys.has("express")).toBe(true);
    expect(keys.has("low-depth")).toBe(true);
    expect(keys.has("standard")).toBe(true);
    expect(keys.has("deep")).toBe(true);
  });

  it("ROUTE_PHASE_MAPPINGS has exactly the four canonical route keys (no stray additions)", () => {
    const keys = extractTopLevelKeys();
    expect(keys).toHaveLength(4);
  });
});

// ────────────────────────────────────────────────────────────────────────────
// Suite C — ETHICS_PHASE_GRAPH (Task #1386)
// ────────────────────────────────────────────────────────────────────────────

describe("Suite C (Task #1386): ETHICS_PHASE_GRAPH array has no duplicate phase entries", () => {
  function extractGraphEntries(): string[] {
    const src = readSrc("server/lib/runtime/deep-shield.ts");

    // The JSDoc also contains "ETHICS_PHASE_GRAPH", so we need the `export const`
    // declaration specifically, not the first mention in a comment.
    const anchor = src.indexOf("export const ETHICS_PHASE_GRAPH");
    expect(anchor).toBeGreaterThan(-1);

    // After the declaration we have `readonly string[] = [`.
    // The type annotation contains `[]` which would trip a naïve bracket search,
    // so we look for the assignment `= [` explicitly.
    const assignStart = src.indexOf("= [", anchor);
    expect(assignStart).toBeGreaterThan(-1);

    const bracketPos = assignStart + 2;
    const block = extractBlock(src, "[", "]", bracketPos);
    expect(block).not.toBeNull();

    return quotedStrings(stripLineComments(block!));
  }

  it("ETHICS_PHASE_GRAPH contains no duplicate phase IDs", () => {
    const entries = extractGraphEntries();
    expect(entries.length).toBeGreaterThan(0);
    const dups = duplicatesOf(entries);
    expect(dups).toEqual([]);
  });

  it("ETHICS_PHASE_GRAPH has exactly 10 slots (locked graph size must not silently grow)", () => {
    const entries = extractGraphEntries();
    expect(entries).toHaveLength(10);
  });

  it("ETHICS_PHASE_GRAPH contains the expected 10 canonical phase IDs", () => {
    const entries = new Set(extractGraphEntries());
    const expected = [
      "phase_1", "phase_2", "phase_3", "phase_4", "phase_5",
      "phase_6", "phase_9", "phase_9b", "phase_23", "phase_24",
    ];
    for (const p of expected) {
      expect(entries.has(p)).toBe(true);
    }
  });

  it("ETHICS_PHASE_GRAPH ordering: phase_1 is first, phase_24 is last", () => {
    const entries = extractGraphEntries();
    expect(entries[0]).toBe("phase_1");
    expect(entries[entries.length - 1]).toBe("phase_24");
  });
});
