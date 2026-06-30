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
import { CAPABILITY_PHASE_FAMILIES, computeActiveCapabilitySet } from "../../../server/lib/runtime/route-families";
import {
  familyFromEvidenceMetadata,
  isCrossActiveCapabilityTension,
} from "../../../server/lib/runtime/ecpe/credibility-engine";
import {
  decidePublicationState,
  type PublicationDecisionInput,
} from "../../../server/lib/runtime/publication-state";
import { resolveCoherenceDecision } from "../../../server/lib/runtime/coherence-resolver";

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

// ─────────────────────────────────────────────────────────────────────────────
// Step 6 / 9e mapper guard tests (Task #2214 Slice 2).
//
// Per the architect ruling, `decidePublicationState` and `resolveCoherenceDecision`
// are PURE MAPPERS over `refereeBlockingRules` + `structuralFailure`; they receive
// NO functional change in this slice. Co-presence is exempted UPSTREAM (R1/R3/R4 +
// ECPE 9f + coverage/structural gates), so a compositional co-presence signal
// (`compositional_marker_overlap`, `compositionalToneBreadth`,
// cross-capability tension) is NON-BLOCKING and BY CONTRACT never appears in
// `refereeBlockingRules`. These guards lock that contract: a co-presence-only
// session presents to the mappers as an empty blocking list → certified, while a
// GENUINE referee rule id / structural failure still maps to withheld.
// ─────────────────────────────────────────────────────────────────────────────

const SUBSTANTIVE_OUTPUT =
  "This is a complete, substantive synthesized analysis body. It states a clear recommendation, " +
  "explains the reasoning behind it, identifies the primary risk, names a reversal condition, and " +
  "gives a concrete next action — comfortably exceeding the minimum substantive output length.";

// A clean publication input: no referee blockers, no structural failure, substantive
// output, full certificate fields. This models a co-presence-exempt composite session
// (co-presence never adds a blocking rule id), which must certify.
const cleanPublicationInput: PublicationDecisionInput = {
  refereeBlockingRules: [],
  adesBlocked: false,
  structuralFailure: false,
  infrastructureFailed: false,
  synthesizedOutput: SUBSTANTIVE_OUTPUT,
  certificateFields: {
    decision: "yes",
    why: "well-reasoned",
    next_action: "proceed",
    primary_risk: "low",
    reversal_condition: "n/a",
    confidence: 0.9,
  },
  // promptText null → no advisory-escape ambiguity; with zero blockers it is moot.
  promptText: null,
  safetyBlocked: false,
};

describe("decidePublicationState — co-presence ≠ contamination mapper guard (Step 6)", () => {
  it("certifies a clean (co-presence-only) input: an empty blocking list never withholds", () => {
    const d = decidePublicationState(cleanPublicationInput);
    expect(d.state).toBe("certified");
    expect(d.reasonCode).toBe("CERTIFIED");
  });

  it("still WITHHOLDS on a GENUINE referee blocking rule id", () => {
    const d = decidePublicationState({
      ...cleanPublicationInput,
      refereeBlockingRules: ["R4"],
    });
    expect(d.state).toBe("withheld");
    expect(d.reasonCode).toBe("WITHHELD_CROSS_PHASE_CONTRADICTION");
  });

  it("still WITHHOLDS on a GENUINE structural failure", () => {
    const d = decidePublicationState({
      ...cleanPublicationInput,
      structuralFailure: true,
    });
    expect(d.state).toBe("withheld");
  });

  it("safety still suppresses the advisory downgrade escape (Step 6 'safety' clause)", () => {
    // A GENUINE non-R6 contradiction on an advisory-eligible prompt downgrades to
    // advisory (real contradiction still degrades) — isNonDecisionAdvisory forces
    // escape eligibility deterministically without depending on detectDecisionShape.
    const escapeBase = {
      ...cleanPublicationInput,
      refereeBlockingRules: ["R4"],
      promptText: "a non-empty prompt",
      isNonDecisionAdvisory: true,
    };
    const downgraded = decidePublicationState(escapeBase);
    expect(downgraded.state).toBe("advisory");
    expect(downgraded.reasonCode).toBe("ADVISORY_AMBIGUITY_ROUTED");

    // With safety flagged, the escape is suppressed → hard withhold.
    const safetyHeld = decidePublicationState({ ...escapeBase, safetyBlocked: true });
    expect(safetyHeld.state).toBe("withheld");
    expect(safetyHeld.reasonCode).toBe("WITHHELD_CROSS_PHASE_CONTRADICTION");
  });
});

describe("resolveCoherenceDecision — co-presence ≠ contamination mapper guard (9e)", () => {
  it("certifies a clean (co-presence-only) input: no advisory or withhold reason emitted", () => {
    const c = resolveCoherenceDecision(cleanPublicationInput);
    expect(c.advisoryReason).toBeNull();
    expect(c.withholdReason).toBeNull();
  });

  it("still WITHHOLDS on a GENUINE referee blocking rule id", () => {
    const c = resolveCoherenceDecision({
      ...cleanPublicationInput,
      refereeBlockingRules: ["R4"],
    });
    expect(c.withholdReason).not.toBeNull();
  });

  it("still refuses to certify a degraded run (degraded forces non-certified)", () => {
    const c = resolveCoherenceDecision({ ...cleanPublicationInput, degraded: true });
    expect(c.withholdReason).not.toBeNull();
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// F4 — dropped-family rationale (Task #2214 Slice 2).
//
// When the cap drops a 4th+ materially-relevant family, the rationale must record
// the dropped family + score + matched signal names (never raw prompt text) so the
// capping decision is auditable. Deterministic; cannot affect the lone-decision
// invariant (which never overflows the cap).
// ─────────────────────────────────────────────────────────────────────────────
describe("computeCappedActiveCapabilitySet — dropped-family rationale (F4)", () => {
  // Kitchen-sink multi-domain prompts that materially activate >3 families
  // (ethics + symbolism + software + research + personal-reflection).
  const MULTI_DOMAIN_PROMPTS = [
    "Is it ethical and moral for me to make this tradeoff decision? Interpret the symbolism, " +
      "metaphor, and archetype in my creative artwork. Diagnose the memory leak in my Node.js " +
      "server architecture code. What does the research evidence and study data say? Help me " +
      "reflect on my personal grief and feelings of loss.",
    "Ethically, is it right to deploy this? Consider the moral tradeoff and decision. The " +
      "architecture of our Node.js server has a memory leak bug in the code. The branding uses " +
      "heavy symbolism, metaphor and creative archetype imagery. Research evidence and data " +
      "studies matter. I feel personal grief about the layoffs.",
  ];

  it("records each capped (4th+) family in the rationale with score + signal names (no raw prompt text)", () => {
    const overflow = MULTI_DOMAIN_PROMPTS.map((p) => ({
      p,
      raw: computeActiveCapabilitySet(p),
      capped: computeCappedActiveCapabilitySet(p),
    })).filter((x) => x.raw.capabilities.length > MAX_ACTIVE_CAPABILITIES);

    // At least one multi-domain prompt MUST exceed the cap, else this test is vacuous.
    // (A classifier change that drops all below the cap should fail here loudly.)
    expect(overflow.length).toBeGreaterThan(0);

    for (const { p, raw, capped } of overflow) {
      expect(capped.capabilities.length).toBe(MAX_ACTIVE_CAPABILITIES);
      const dropped = raw.activeRouteFamilies.filter((f) => !capped.activeRouteFamilies.includes(f));
      expect(dropped.length).toBeGreaterThan(0);
      expect(capped.rationale).toContain(`dropped (capped to ${MAX_ACTIVE_CAPABILITIES})`);
      for (const f of dropped) expect(capped.rationale).toContain(f);
      // Score + signal-name sections present.
      expect(capped.rationale).toMatch(/score=\d\.\d{2}/);
      expect(capped.rationale).toContain("signals=[");
      // Logging rule: the rationale must NEVER embed raw prompt text.
      expect(capped.rationale).not.toContain(p);
    }
  });

  it("adds NO dropped suffix when no family is capped", () => {
    for (const p of PROMPTS) {
      const raw = computeActiveCapabilitySet(p);
      if (raw.capabilities.length <= MAX_ACTIVE_CAPABILITIES) {
        expect(computeCappedActiveCapabilitySet(p).rationale).not.toContain("dropped");
      }
    }
    // Lone-decision injected primary (no secondary signals) → nothing dropped.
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
    expect(lone.rationale).not.toContain("dropped");
  });
});
