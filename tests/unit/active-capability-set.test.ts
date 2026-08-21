import { describe, it, expect, afterEach } from "vitest";
import {
  computeActiveCapabilitySet,
  computeRouteFamilyScores,
  classifyRouteFamily,
  CAPABILITY_PHASE_FAMILIES,
  CANONICAL_CAPABILITY_ORDER,
  CANONICAL_PHASE_FAMILY_ORDER,
  CAPABILITY_MATERIAL_RELEVANCE_THRESHOLD,
  type RouteFamilyId,
} from "../../server/lib/runtime/route-families";
import { featureFlags } from "../../server/lib/runtime/feature-flags";

// A spread of prompts exercising single-capability, fallback, and composite
// (multi-domain) inputs. Assertions are derived from the helper's documented
// selection rule rather than hardcoded family lists, so they stay robust to
// classifier tuning while still locking the contract.
const PROMPTS = [
  "Is it ethical for a company to lay off workers to maximize shareholder value? Analyze the moral tradeoffs.",
  "How might this grief-themed painting be interpreted emotionally by someone processing the loss of a parent?",
  "What does the symbolism in this album's lyrics represent about cultural identity and memory?",
  "How do I fix a memory leak in my Node.js Express server architecture?",
  "What does the research evidence say about sleep deprivation and cognitive performance?",
  "Hello there, can you help me with something?",
];

describe("ADDITIVE_CAPABILITY_COMPOSITION_V1 flag", () => {
  const KEY = "ADDITIVE_CAPABILITY_COMPOSITION_V1";
  const original = process.env[KEY];
  afterEach(() => {
    if (original === undefined) delete process.env[KEY];
    else process.env[KEY] = original;
  });

  it("defaults ON when the env var is unset (Task #2267)", () => {
    delete process.env[KEY];
    expect(featureFlags.additiveCapabilityCompositionV1).toBe(true);
  });

  it("cannot be disabled by an environment rollback switch", () => {
    for (const value of ["true", "1", "0", "false", ""]) {
      process.env[KEY] = value;
      expect(featureFlags.additiveCapabilityCompositionV1).toBe(true);
    }
  });
});

describe("computeActiveCapabilitySet", () => {
  it("is deterministic and side-effect free (two calls deep-equal)", () => {
    for (const p of PROMPTS) {
      expect(computeActiveCapabilitySet(p)).toEqual(computeActiveCapabilitySet(p));
    }
  });

  it("always includes the primary, and primary matches classifyRouteFamily", () => {
    for (const p of PROMPTS) {
      const res = computeActiveCapabilitySet(p);
      const primary = classifyRouteFamily(p).routeFamily;
      expect(res.primary).toBe(primary);
      expect(res.activeRouteFamilies).toContain(primary);
      const primaryEntry = res.capabilities.find((c) => c.isPrimary);
      expect(primaryEntry?.routeFamily).toBe(primary);
    }
  });

  it("selects exactly the primary plus every family clearing the confidence threshold", () => {
    for (const p of PROMPTS) {
      const res = computeActiveCapabilitySet(p);
      const scores = computeRouteFamilyScores(p);
      const primary = classifyRouteFamily(p).routeFamily;
      const expected = new Set<RouteFamilyId>([primary]);
      for (const fid of Object.keys(scores) as RouteFamilyId[]) {
        if (fid !== primary && scores[fid].score >= CAPABILITY_MATERIAL_RELEVANCE_THRESHOLD) {
          expected.add(fid);
        }
      }
      expect(new Set(res.activeRouteFamilies)).toEqual(expected);
      expect(res.isComposite).toBe(res.activeRouteFamilies.length > 1);
    }
  });

  it("returns capabilities and phase families in canonical order with no unknown entries", () => {
    for (const p of PROMPTS) {
      const res = computeActiveCapabilitySet(p);
      const capIdx = res.activeRouteFamilies.map((f) => CANONICAL_CAPABILITY_ORDER.indexOf(f));
      expect(capIdx).toEqual([...capIdx].sort((a, b) => a - b));
      expect(capIdx.every((i) => i >= 0)).toBe(true);

      const pfIdx = res.activePhaseFamilies.map((f) => CANONICAL_PHASE_FAMILY_ORDER.indexOf(f));
      expect(pfIdx).toEqual([...pfIdx].sort((a, b) => a - b));
      expect(pfIdx.every((i) => i >= 0)).toBe(true);
    }
  });

  it("activePhaseFamilies is exactly the canonical-ordered union of active capabilities' mapped families", () => {
    for (const p of PROMPTS) {
      const res = computeActiveCapabilitySet(p);
      const union = new Set<string>();
      for (const fid of res.activeRouteFamilies) {
        for (const pf of CAPABILITY_PHASE_FAMILIES[fid]) union.add(pf);
      }
      const expected = CANONICAL_PHASE_FAMILY_ORDER.filter((pf) => union.has(pf));
      expect(res.activePhaseFamilies).toEqual(expected);
    }
  });

  it("INVARIANT: a lone decision_ethics_tradeoff capability contributes only its specialist layers", () => {
    // Capability composition is not phase-plan authority. A decision route can
    // retain shared planned phases without turning those shared layers into
    // specialist capabilities or composite state.
    expect(CAPABILITY_PHASE_FAMILIES.decision_ethics_tradeoff).toEqual([
      "decision",
      "packaging",
    ]);

    // And when realized through the helper as the only active capability: a
    // signal-free input scores nothing, so only the injected primary is active.
    const res = computeActiveCapabilitySet("xyzzy zzz qqq", null, {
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
    expect(res.activeRouteFamilies).toEqual(["decision_ethics_tradeoff"]);
    expect(res.isComposite).toBe(false);
    expect(res.activePhaseFamilies).toEqual(["decision", "packaging"]);
  });
});
