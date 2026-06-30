import { describe, it, expect } from "vitest";
import {
  MAX_ACTIVE_CAPABILITIES,
  computeCappedActiveCapabilitySet,
  activeFamiliesAllowedSet,
  activeFamiliesAllowedSetFromView,
  readActiveCompositionView,
  resolvePhaseFamily,
  ALLOWED_FAMILIES_FOR_DECISION,
  type PhaseFamily,
} from "../../../server/lib/runtime/decision-route-authority";
import { CAPABILITY_PHASE_FAMILIES } from "../../../server/lib/runtime/route-families";
import {
  familyFromEvidenceMetadata,
  isCrossActiveCapabilityTension,
} from "../../../server/lib/runtime/ecpe/credibility-engine";

// Task #2214 Slice 2 (additive capability composition). Pure-helper coverage for
// the active-capability foundation (cap to 3, widened allowed-set + load-bearing
// lone-decision invariant, persisted-view narrowing) and for the ECPE
// cross-capability tension downgrade (9f). All helpers are pure; the runtime
// call sites are flag-gated, so these helpers change no behaviour on their own.

const PROMPTS = [
  "Is it ethical for a company to lay off workers to maximize shareholder value? Analyze the moral tradeoffs.",
  "How might this grief-themed painting be interpreted emotionally by someone processing loss?",
  "What does the symbolism in this album's lyrics represent about cultural identity?",
  "How do I fix a memory leak in my Node.js Express server architecture?",
  "What does the research evidence say about sleep deprivation and cognitive performance?",
];

describe("computeCappedActiveCapabilitySet", () => {
  it("never exceeds MAX_ACTIVE_CAPABILITIES and always retains the primary", () => {
    for (const p of PROMPTS) {
      const capped = computeCappedActiveCapabilitySet(p);
      expect(capped.capabilities.length).toBeLessThanOrEqual(MAX_ACTIVE_CAPABILITIES);
      expect(capped.activeRouteFamilies.length).toBeLessThanOrEqual(MAX_ACTIVE_CAPABILITIES);
      expect(capped.activeRouteFamilies).toContain(capped.primary);
      expect(capped.isComposite).toBe(capped.activeRouteFamilies.length > 1);
    }
  });

  it("is deterministic (two calls deep-equal)", () => {
    for (const p of PROMPTS) {
      expect(computeCappedActiveCapabilitySet(p)).toEqual(computeCappedActiveCapabilitySet(p));
    }
  });

  it("activePhaseFamilies is exactly the union of the kept capabilities' families", () => {
    for (const p of PROMPTS) {
      const capped = computeCappedActiveCapabilitySet(p);
      const union = new Set<PhaseFamily>();
      for (const c of capped.capabilities) for (const pf of CAPABILITY_PHASE_FAMILIES[c.routeFamily]) union.add(pf);
      expect(new Set(capped.activePhaseFamilies)).toEqual(union);
    }
  });
});

describe("activeFamiliesAllowedSet — widening + lone-decision invariant", () => {
  it("LOAD-BEARING: a lone decision capability widens to exactly ALLOWED_FAMILIES_FOR_DECISION (no-op)", () => {
    const lone = computeCappedActiveCapabilitySet("xyzzy zzz qqq", null, {
      routeFamily: "decision_ethics_tradeoff",
      matchedSignals: [],
      matchRationale: "",
      confidenceScore: 0.9,
      classifierVersion: "test",
      fallbackUsed: false,
      secondBestScore: 0,
      isAmbiguous: false,
      hintApplied: null,
      hasPersonalStakes: false,
    });
    expect(lone.isComposite).toBe(false);
    expect(activeFamiliesAllowedSet(lone)).toEqual(new Set(ALLOWED_FAMILIES_FOR_DECISION));
  });

  it("always returns a SUPERSET of ALLOWED_FAMILIES_FOR_DECISION", () => {
    for (const p of PROMPTS) {
      const allowed = activeFamiliesAllowedSet(computeCappedActiveCapabilitySet(p));
      for (const f of ALLOWED_FAMILIES_FOR_DECISION) expect(allowed.has(f)).toBe(true);
    }
  });
});

describe("readActiveCompositionView + activeFamiliesAllowedSetFromView", () => {
  it("returns null for absent / malformed persisted state (legacy fallback)", () => {
    expect(readActiveCompositionView(null)).toBeNull();
    expect(readActiveCompositionView(undefined)).toBeNull();
    expect(readActiveCompositionView({})).toBeNull();
    expect(readActiveCompositionView({ activeCapabilitySet: 42 })).toBeNull();
    expect(readActiveCompositionView({ activeCapabilitySet: { primary: 7, activePhaseFamilies: [] } })).toBeNull();
    expect(readActiveCompositionView({ activeCapabilitySet: { primary: "not_a_family", activePhaseFamilies: [] } })).toBeNull();
    expect(readActiveCompositionView({ activeCapabilitySet: { primary: "decision_ethics_tradeoff", activePhaseFamilies: "nope" } })).toBeNull();
  });

  it("narrows a valid persisted set and drops unknown phase-family strings", () => {
    const view = readActiveCompositionView({
      activeCapabilitySet: {
        primary: "decision_ethics_tradeoff",
        activePhaseFamilies: ["decision", "packaging", "psychological", "not_a_family"],
        isComposite: true,
      },
    });
    expect(view).not.toBeNull();
    expect(view!.isComposite).toBe(true);
    expect(view!.activePhaseFamilies).toEqual(new Set<PhaseFamily>(["decision", "packaging", "psychological"]));
    // primaryPhaseFamilies is keyed off the primary capability only.
    expect(view!.primaryPhaseFamilies).toEqual(new Set(ALLOWED_FAMILIES_FOR_DECISION));
  });

  it("activeFamiliesAllowedSetFromView reduces to ALLOWED_FAMILIES_FOR_DECISION for a lone-decision view", () => {
    const view = readActiveCompositionView({
      activeCapabilitySet: {
        primary: "decision_ethics_tradeoff",
        activePhaseFamilies: ["decision", "packaging"],
        isComposite: false,
      },
    });
    expect(activeFamiliesAllowedSetFromView(view!)).toEqual(new Set(ALLOWED_FAMILIES_FOR_DECISION));
  });
});

describe("familyFromEvidenceMetadata", () => {
  it("returns null when no usable phaseId is present", () => {
    expect(familyFromEvidenceMetadata(undefined)).toBeNull();
    expect(familyFromEvidenceMetadata(null)).toBeNull();
    expect(familyFromEvidenceMetadata({})).toBeNull();
    expect(familyFromEvidenceMetadata({ foo: "bar" })).toBeNull();
    expect(familyFromEvidenceMetadata({ phaseId: 123 })).toBeNull();
  });

  it("mirrors resolvePhaseFamily for a phaseId in sourceMetadata", () => {
    for (const phaseId of ["phase_1", "phase_23", "phase_17", "phase_does_not_exist"]) {
      expect(familyFromEvidenceMetadata({ phaseId })).toBe(resolvePhaseFamily(phaseId));
    }
  });
});

describe("isCrossActiveCapabilityTension (ECPE 9f)", () => {
  const claim = (
    evidenceId: number,
    phaseFamily: PhaseFamily | null,
    credibilityScore: number,
  ) => ({ credibilityScore, reasoningWeight: 0.6, evidenceId, sourceType: "research", phaseFamily });
  const active = new Set<PhaseFamily>(["decision", "psychological"]);

  it("TRUE when the spread is purely across >=2 distinct active families, each internally consistent", () => {
    const claims = [claim(1, "decision", 0.9), claim(2, "psychological", 0.3)];
    expect(isCrossActiveCapabilityTension(claims, active)).toBe(true);
  });

  it("FALSE when any contributing evidence has an unknown family (preserve legacy contradiction)", () => {
    const claims = [claim(1, "decision", 0.9), claim(2, null, 0.3)];
    expect(isCrossActiveCapabilityTension(claims, active)).toBe(false);
  });

  it("FALSE when any contributing family is not in the active set", () => {
    const claims = [claim(1, "decision", 0.9), claim(2, "media_analysis", 0.3)];
    expect(isCrossActiveCapabilityTension(claims, active)).toBe(false);
  });

  it("FALSE when only one distinct family is present", () => {
    const claims = [claim(1, "decision", 0.9), claim(2, "decision", 0.3)];
    expect(isCrossActiveCapabilityTension(claims, active)).toBe(false);
  });

  it("FALSE when a single family is internally contradictory (within-capability contradiction preserved)", () => {
    // decision family is internally inconsistent (0.9 vs 0.2 spread > 0.50) even
    // though a second active family is present → must NOT be masked as tension.
    const claims = [claim(1, "decision", 0.9), claim(3, "decision", 0.2), claim(2, "psychological", 0.5)];
    expect(isCrossActiveCapabilityTension(claims, active)).toBe(false);
  });
});
