import { describe, test, expect } from "vitest";
import {
  evaluateR1,
  evaluateR3,
  evaluateR4,
  buildSnapshotForTest,
  type CrossPhaseEvaluationContext,
  type CrossPhaseSnapshot,
} from "../../server/lib/runtime/cross-phase-contradiction-referee";
import { createInactiveMode } from "../../server/lib/runtime/inevitable-decision-mode";
import type { PhaseFamily } from "../../server/lib/runtime/decision-route-authority";

// Task #2214 Slice 2 (additive capability composition). These tests lock the
// "co-presence ≠ contamination" redefinition in evaluateR4 (Step 6/9e):
//   - flag OFF (activePhaseFamilies null) → byte-identical legacy behaviour;
//   - flag ON  (activePhaseFamilies set)  → foreign-family markers belonging to
//     an ACTIVE capability are diverted to a NON-BLOCKING
//     `compositional_marker_overlap` signal instead of firing R4;
//   - genuine contamination (a family NOT in the active set) still fires.
// The flag itself is not read by evaluateR4 — the builder projects it into
// `activePhaseFamilies`, so these pure-evaluator tests model both states by
// presence/absence of that field (the exact contract the builder guarantees).

const idmInactive = createInactiveMode();

const snap = (overrides: Partial<CrossPhaseEvaluationContext> = {}): CrossPhaseSnapshot =>
  buildSnapshotForTest({ idm: idmInactive, ...overrides });

// A decision-family phase whose output text carries >=2 symbolic_interpretation
// markers ("metaphor", "archetype"). Same-family decision markers are ignored by
// the evaluator, and no other family's markers appear, so symbolic is the only
// foreign family in play.
const decisionPhaseWithSymbolicMarkers = {
  phaseId: "phase_decision_x",
  family: "decision" as PhaseFamily,
  passed: true,
  outputText: "The metaphor and archetype at the center of this choice.",
};

describe("evaluateR4 — composite marker overlap (Task #2214 Slice 2)", () => {
  test("flag OFF (activePhaseFamilies null): foreign markers still fire R4 (legacy byte-identical)", () => {
    const v = evaluateR4(snap({
      allowedPhaseFamilies: new Set<PhaseFamily>(["decision", "symbolic_interpretation"]),
      activePhaseFamilies: null,
      executedPhases: [decisionPhaseWithSymbolicMarkers],
    }));
    expect(v.fired).toBe(true);
    expect(v.affectedPhaseIds).toContain("phase_decision_x");
    // Legacy evidence shape: no compositional overlap key on the OFF path.
    expect((v.evidence as Record<string, unknown>).compositional_marker_overlap).toBeUndefined();
  });

  test("flag ON: foreign markers of an ACTIVE family are exempt (non-blocking overlap, R4 does not fire)", () => {
    const v = evaluateR4(snap({
      allowedPhaseFamilies: new Set<PhaseFamily>(["decision", "symbolic_interpretation"]),
      activePhaseFamilies: new Set<PhaseFamily>(["decision", "symbolic_interpretation"]),
      executedPhases: [decisionPhaseWithSymbolicMarkers],
    }));
    expect(v.fired).toBe(false);
    const overlap = (v.evidence as Record<string, unknown>).compositional_marker_overlap as
      | Array<{ phaseId: string; overlapFamily: PhaseFamily }>
      | undefined;
    expect(overlap).toBeDefined();
    expect(overlap!.some(o => o.phaseId === "phase_decision_x" && o.overlapFamily === "symbolic_interpretation")).toBe(true);
  });

  test("flag ON but foreign family NOT active: genuine contamination still fires", () => {
    const v = evaluateR4(snap({
      allowedPhaseFamilies: new Set<PhaseFamily>(["decision", "symbolic_interpretation"]),
      // active set deliberately excludes symbolic_interpretation.
      activePhaseFamilies: new Set<PhaseFamily>(["decision", "packaging"]),
      executedPhases: [decisionPhaseWithSymbolicMarkers],
    }));
    expect(v.fired).toBe(true);
    expect(v.affectedPhaseIds).toContain("phase_decision_x");
    const semantic = (v.evidence as Record<string, unknown>).semantic as
      | Array<{ phaseId: string; contaminatingFamily: PhaseFamily }>
      | undefined;
    expect(semantic!.some(s => s.contaminatingFamily === "symbolic_interpretation")).toBe(true);
  });

  test("OFF and ON-non-active produce the SAME fired verdict & affected set (legacy invariance)", () => {
    const base: Partial<CrossPhaseEvaluationContext> = {
      allowedPhaseFamilies: new Set<PhaseFamily>(["decision", "symbolic_interpretation"]),
      executedPhases: [decisionPhaseWithSymbolicMarkers],
    };
    const off = evaluateR4(snap({ ...base, activePhaseFamilies: null }));
    const onNonActive = evaluateR4(snap({ ...base, activePhaseFamilies: new Set<PhaseFamily>(["decision"]) }));
    expect(onNonActive.fired).toBe(off.fired);
    expect(onNonActive.affectedPhaseIds).toEqual(off.affectedPhaseIds);
  });

  test("clean session (no foreign markers) is unaffected by an active set", () => {
    const cleanPhase = {
      phaseId: "phase_clean",
      family: "decision" as PhaseFamily,
      passed: true,
      outputText: "A binding recommendation with a clear final answer.",
    };
    const off = evaluateR4(snap({
      allowedPhaseFamilies: new Set<PhaseFamily>(["decision"]),
      activePhaseFamilies: null,
      executedPhases: [cleanPhase],
    }));
    const on = evaluateR4(snap({
      allowedPhaseFamilies: new Set<PhaseFamily>(["decision"]),
      activePhaseFamilies: new Set<PhaseFamily>(["decision", "psychological"]),
      executedPhases: [cleanPhase],
    }));
    expect(off.fired).toBe(false);
    expect(on.fired).toBe(false);
    // No overlap recorded because no foreign markers were present at all.
    expect((on.evidence as Record<string, unknown>).compositional_marker_overlap).toBeUndefined();
  });
});

// ── R1: secondary-capability tier-assertion demotion ──────────────────────────
// A secondary-capability phase (resolved family ∈ active set but ∉ primary
// capability) legitimately participates in composite execution and must NOT be
// treated as an authoritative tier asserter, or its tier assertion trips R1.
// phase_1 resolves to the "decision" family; psych_1 resolves to "psychological".
describe("evaluateR1 — secondary-capability tier demotion (Task #2214 Slice 2)", () => {
  const secondaryAssertion = { phaseId: "psych_1", text: "exploratory framing", declaredTier: "exploratory" };
  const primaryFamilies = new Set<PhaseFamily>(["decision", "packaging"]);
  const compositeFamilies = new Set<PhaseFamily>(["decision", "packaging", "psychological"]);

  test("flag ON: a secondary-capability phase's tier assertion is demoted to advisory (R1 does not fire)", () => {
    const v = evaluateR1(snap({
      authoritativeTier: "decision",
      // null allowed-asserter set means the ONLY reason psych_1 is set aside is the
      // secondary-capability demotion (not the legacy allowed-asserter filter).
      allowedTierAsserterPhaseIds: null,
      phaseTierAssertions: [secondaryAssertion],
      activePhaseFamilies: compositeFamilies,
      primaryPhaseFamilies: primaryFamilies,
    }));
    expect(v.fired).toBe(false);
    const ignored = (v.evidence as Record<string, unknown>).ignoredAssertions as
      | Array<{ phaseId: string; declaredTier: string | null }>
      | undefined;
    expect(ignored!.some(a => a.phaseId === "psych_1")).toBe(true);
  });

  test("flag OFF (active/primary families null): the same assertion fires R1 (legacy byte-identical)", () => {
    const v = evaluateR1(snap({
      authoritativeTier: "decision",
      allowedTierAsserterPhaseIds: null,
      phaseTierAssertions: [secondaryAssertion],
      activePhaseFamilies: null,
      primaryPhaseFamilies: null,
    }));
    expect(v.fired).toBe(true);
    expect(v.affectedPhaseIds).toContain("psych_1");
  });

  test("flag ON: a genuine PRIMARY-family tier mismatch still fires (composition does not mask it)", () => {
    const v = evaluateR1(snap({
      authoritativeTier: "decision",
      allowedTierAsserterPhaseIds: null,
      // phase_1 resolves to the "decision" family which IS in primaryPhaseFamilies,
      // so it is not a secondary-capability phase and stays an authoritative asserter.
      phaseTierAssertions: [{ phaseId: "phase_1", text: "exploratory framing", declaredTier: "exploratory" }],
      activePhaseFamilies: compositeFamilies,
      primaryPhaseFamilies: primaryFamilies,
    }));
    expect(v.fired).toBe(true);
    expect(v.affectedPhaseIds).toContain("phase_1");
  });
});

// ── R3: compositional tonal breadth ───────────────────────────────────────────
// Tone is classified once globally; multiple active capabilities can legitimately
// span registers. When every tone signal maps to a KNOWN ACTIVE family AND each
// such family is internally register-stable AND ≥2 families are spanned, the
// diversity is compositional breadth — not drift.
describe("evaluateR3 — compositional tonal breadth (Task #2214 Slice 2)", () => {
  // phase_1 → "decision"; psych_1 → "psychological"; phase_2 → "decision".
  const twoFamilySignals = [
    { phaseId: "phase_1", register: "analytical" },
    { phaseId: "psych_1", register: "empathetic" },
  ];

  test("flag ON: registers spanning 2 active families (each register-stable) are non-blocking breadth (R3 does not fire)", () => {
    const v = evaluateR3(snap({
      inputToneSignal: null,
      finalOutputToneSignal: null,
      toneSignals: twoFamilySignals,
      activePhaseFamilies: new Set<PhaseFamily>(["decision", "psychological"]),
    }));
    expect(v.fired).toBe(false);
    const breadth = (v.evidence as Record<string, unknown>).compositionalToneBreadth as
      | Array<{ family: PhaseFamily; register: string | null }>
      | undefined;
    expect(breadth).toBeDefined();
    expect(breadth!.map(b => b.family).sort()).toEqual(["decision", "psychological"]);
  });

  test("flag OFF (active families null): the same registers fire R3 via legacy heterogeneity", () => {
    const v = evaluateR3(snap({
      inputToneSignal: null,
      finalOutputToneSignal: null,
      toneSignals: twoFamilySignals,
      activePhaseFamilies: null,
    }));
    expect(v.fired).toBe(true);
    expect(v.affectedPhaseIds).toEqual(["phase_1", "psych_1"]);
  });

  test("flag ON: two registers WITHIN a single active family still fire (genuine within-capability drift)", () => {
    const v = evaluateR3(snap({
      inputToneSignal: null,
      finalOutputToneSignal: null,
      // phase_1 and phase_2 both resolve to the "decision" family.
      toneSignals: [
        { phaseId: "phase_1", register: "analytical" },
        { phaseId: "phase_2", register: "casual" },
      ],
      activePhaseFamilies: new Set<PhaseFamily>(["decision", "psychological"]),
    }));
    expect(v.fired).toBe(true);
  });

  test("flag ON: a tone signal from a NON-active family still fires (breadth exemption requires all-active)", () => {
    const v = evaluateR3(snap({
      inputToneSignal: null,
      finalOutputToneSignal: null,
      // psych_1 → psychological, deliberately NOT in the active set below.
      toneSignals: twoFamilySignals,
      activePhaseFamilies: new Set<PhaseFamily>(["decision"]),
    }));
    expect(v.fired).toBe(true);
  });
});
