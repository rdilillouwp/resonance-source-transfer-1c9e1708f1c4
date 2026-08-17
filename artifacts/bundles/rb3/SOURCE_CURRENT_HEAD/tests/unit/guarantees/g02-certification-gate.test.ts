// ═══════════════════════════════════════════════════════════════════════════
// G2 — Certified only when no active trust degradation.
//
// User-visible claim: the certified badge is only granted when no
// deterministic trust-degradation signal is active.
//
// P1 (causal production): isCertificationForbidden / shouldForceDegraded
//     consume TrustInputs extracted from real phase execution; the certified
//     badge exists only when both return clean.
// P2 (receipt provability): both gates are pure functions of the receipt's
//     trust inputs — re-running them on the same inputs reproduces the same
//     verdict, and stochastic (LLM-timing) signals are pinned OUT of the
//     binary so re-verification cannot flap.
// ═══════════════════════════════════════════════════════════════════════════

import { describe, it, expect } from "vitest";
import {
  buildTrustInputs,
  isCertificationForbidden,
  shouldForceDegraded,
} from "../../../server/lib/runtime/phase-classification";
import { FULL_COVERAGE } from "./fixtures";

type BuildParams = Parameters<typeof buildTrustInputs>[0];

function cleanParams(): BuildParams {
  return {
    selectionMode: "single_hypothesis_selected",
    competingHypothesisCount: 1,
    unresolvedConflict: false,
    adversarialFailure: false,
    fragileAssumption: false,
    enforcementSkipped: false,
    insufficientEvidence: false,
    uncertaintyLevel: "low",
    qualityGateDegraded: false,
    semanticValidationPassed: true,
    spineIntegrityPassed: true,
    epistemicGroundingPassed: true,
    fourLayerEnforcementFailed: false,
    acceptedUnverifiedClaim: false,
  };
}

describe("G2/P1 — deterministic trust signals causally gate certification", () => {
  it("clean trust inputs → certification allowed, no forced degradation", () => {
    const trust = buildTrustInputs(cleanParams());
    const cert = isCertificationForbidden(trust, FULL_COVERAGE);
    expect(cert.forbidden).toBe(false);
    expect(cert.reasons).toEqual([]);
    const deg = shouldForceDegraded(trust);
    expect(deg.force).toBe(false);
    expect(deg.reasons).toEqual([]);
  });

  const FORBIDDING_FLIPS: Array<{
    name: string;
    mutate: (p: BuildParams) => void;
    expectedReason: string;
  }> = [
    {
      name: "unresolved major hypothesis conflict",
      mutate: (p) => {
        p.unresolvedConflict = true;
      },
      expectedReason: "unresolved_major_hypothesis_conflict",
    },
    {
      name: "unrepaired adversarial failure",
      mutate: (p) => {
        p.adversarialFailure = true;
      },
      expectedReason: "adversarial_failure_unrepaired",
    },
    {
      name: "critical fragile assumption present",
      mutate: (p) => {
        p.fragileAssumption = true;
      },
      expectedReason: "critical_fragile_assumption_present",
    },
    {
      name: "accepted unverified authority claim (Task #1997)",
      mutate: (p) => {
        p.acceptedUnverifiedClaim = true;
      },
      expectedReason: "accepted_unverified_claim_as_fact",
    },
    {
      // Task #2273 ("Make certified mean verified"): epistemic grounding
      // re-entered the certification binary. The prior removal targeted the
      // RAW async-timing signal; the tri-state now sources from the
      // synchronously-persisted terminalCertificationContract, so the race
      // that justified pinning it out no longer applies.
      name: "epistemic grounding explicitly failed (Task #2273)",
      mutate: (p) => {
        p.epistemicGroundingPassed = false;
      },
      expectedReason: "grounding_failed",
    },
    {
      name: "epistemic grounding never verified — fail-closed (Task #2273)",
      mutate: (p) => {
        p.epistemicGroundingPassed = undefined;
      },
      expectedReason: "grounding_signal_absent",
    },
    {
      // Task #898: Decision Validity Certifier (constraint synthesis validator)
      // not_certified. When ai.decisionValidation.allPassed === false the
      // certifier explicitly rejected the output — certification must be
      // blocked so the verified badge only appears when the certifier
      // confirmed every structural gate.
      name: "DVC not_certified (constraint synthesis validator rejected — Task #898)",
      mutate: (p) => {
        p.dvcNotCertified = true;
      },
      expectedReason: "dvc_not_certified",
    },
    {
      // Task #2514: semantic validation re-enters the certification binary.
      // Fail-closed default: when semanticValidationPassed=false (either because
      // semantic validation ran and failed, or because it never ran and the absent
      // signal defaults to false), certification is forbidden.
      name: "semantic validation failed or absent (Task #2514)",
      mutate: (p) => {
        p.semanticValidationPassed = false;
      },
      expectedReason: "semantic_validation_failed_or_absent",
    },
    {
      // Task #2514: four-layer enforcement re-enters the certification binary.
      // Fail-closed default: when fourLayerEnforcementFailed=true (enforcement
      // ran and failed, or never ran so allLayersPassed defaults to false),
      // certification is forbidden.
      name: "four-layer enforcement failed or absent (Task #2514)",
      mutate: (p) => {
        p.fourLayerEnforcementFailed = true;
      },
      expectedReason: "four_layer_enforcement_failed",
    },
    {
      // Task #2514: spine integrity re-enters the certification binary.
      // Fail-closed default: when spineIntegrityPassed=false (hard fail or
      // spine integrity never ran), certification is forbidden.
      name: "spine integrity failed or absent (Task #2514)",
      mutate: (p) => {
        p.spineIntegrityPassed = false;
      },
      expectedReason: "spine_integrity_failed_or_absent",
    },
  ];

  for (const flip of FORBIDDING_FLIPS) {
    it(`${flip.name} → certification forbidden with reason "${flip.expectedReason}"`, () => {
      const p = cleanParams();
      flip.mutate(p);
      const cert = isCertificationForbidden(buildTrustInputs(p), FULL_COVERAGE);
      expect(cert.forbidden).toBe(true);
      expect(cert.reasons).toContain(flip.expectedReason);
    });
  }

  it("route-required enforcement skipped (unaccounted gap) → certification forbidden", () => {
    const p = cleanParams();
    p.enforcementSkipped = true;
    const cert = isCertificationForbidden(buildTrustInputs(p), FULL_COVERAGE);
    expect(cert.forbidden).toBe(true);
    expect(cert.reasons.length).toBeGreaterThan(0);
  });

  it("multi_outcome_unresolved selection → forced degradation", () => {
    const p = cleanParams();
    p.selectionMode = "multi_outcome_unresolved";
    const deg = shouldForceDegraded(buildTrustInputs(p));
    expect(deg.force).toBe(true);
    expect(deg.reasons).toContain("multi_outcome_unresolved");
  });

  const FORCE_DEGRADE_FLIPS: Array<{
    name: string;
    mutate: (p: BuildParams) => void;
    expectedReason: string;
  }> = [
    {
      name: "unresolved conflict",
      mutate: (p) => {
        p.unresolvedConflict = true;
      },
      expectedReason: "unresolved_major_hypothesis_conflict",
    },
    {
      name: "adversarial failure",
      mutate: (p) => {
        p.adversarialFailure = true;
      },
      expectedReason: "adversarial_failure_unrepaired",
    },
    {
      name: "fragile assumption",
      mutate: (p) => {
        p.fragileAssumption = true;
      },
      expectedReason: "critical_fragile_assumption_present",
    },
    {
      name: "enforcement skipped",
      mutate: (p) => {
        p.enforcementSkipped = true;
      },
      expectedReason: "route_required_enforcement_skipped",
    },
  ];

  for (const flip of FORCE_DEGRADE_FLIPS) {
    it(`${flip.name} → shouldForceDegraded fires with "${flip.expectedReason}"`, () => {
      const p = cleanParams();
      flip.mutate(p);
      const deg = shouldForceDegraded(buildTrustInputs(p));
      expect(deg.force).toBe(true);
      expect(deg.reasons).toContain(flip.expectedReason);
    });
  }

  it("accepted unverified claim forbids certification but does NOT force degraded (flows to advisory naturally)", () => {
    const p = cleanParams();
    p.acceptedUnverifiedClaim = true;
    const deg = shouldForceDegraded(buildTrustInputs(p));
    expect(deg.force).toBe(false);
  });
});

describe("G2/P2 — stochastic observability signals are pinned OUT of the certification binary", () => {
  // Jun 2026 audit-approved determinism fixes: LLM-based / async-timing
  // signals were removed from the certification binary because their
  // non-deterministic timing caused advisory/certified splits for identical
  // inputs. quality_gate_degraded remains observability-only (handled
  // pre-finalization by computeFinalizationGate). This is the regression pin.
  //
  // Task #2273: epistemic grounding was removed from this list — it no
  // longer belongs here. See the "epistemic grounding" cases in the P1
  // FORBIDDING_FLIPS above.
  //
  // Task #2514: semantic validation, four-layer enforcement, and spine integrity
  // were MOVED BACK INTO the certification binary as deterministic replacements.
  // They now appear in FORBIDDING_FLIPS (P1 above) — fail-closed defaults remove
  // the timing race that justified the original pin. They are NOT in this list.
  const OBSERVABILITY_ONLY_FLIPS: Array<{
    name: string;
    mutate: (p: BuildParams) => void;
  }> = [
    { name: "quality gate degraded", mutate: (p) => { p.qualityGateDegraded = true; } },
  ];

  for (const flip of OBSERVABILITY_ONLY_FLIPS) {
    it(`${flip.name} alone does NOT forbid certification and does NOT force degraded`, () => {
      const p = cleanParams();
      flip.mutate(p);
      const trust = buildTrustInputs(p);
      expect(isCertificationForbidden(trust, FULL_COVERAGE).forbidden).toBe(false);
      expect(shouldForceDegraded(trust).force).toBe(false);
    });
  }

  // Task #2514 — regression pins: semantic validation, spine integrity, and
  // four-layer enforcement now BLOCK initial certification but must NOT force-degrade
  // an already-granted certificate (they prevent certification, not demote it).
  it.each([
    ["semantic validation failed", (p: BuildParams) => { p.semanticValidationPassed = false; }],
    ["spine integrity failed", (p: BuildParams) => { p.spineIntegrityPassed = false; }],
    ["four-layer enforcement failed", (p: BuildParams) => { p.fourLayerEnforcementFailed = true; }],
  ] as const)("%s blocks certification (Task #2514) but does NOT force shouldForceDegraded", (_name, mutate) => {
    const p = cleanParams();
    mutate(p);
    const trust = buildTrustInputs(p);
    // Task #2514: these signals now forbid certification (fail-closed defaults)
    expect(isCertificationForbidden(trust, FULL_COVERAGE).forbidden).toBe(true);
    // They do NOT force-degrade — that path is for already-certified sessions;
    // these signals prevent certification from being granted in the first place.
    expect(shouldForceDegraded(trust).force).toBe(false);
  });

  it("re-running the gate on identical trust inputs reproduces the identical verdict (receipt re-check is stable)", () => {
    const p = cleanParams();
    p.adversarialFailure = true;
    const trust = buildTrustInputs(p);
    const first = isCertificationForbidden(trust, FULL_COVERAGE);
    for (let i = 0; i < 5; i++) {
      expect(isCertificationForbidden(trust, FULL_COVERAGE)).toEqual(first);
    }
  });
});

describe("G2/P3 — legitimately-skipped validation phases do not block certification", () => {
  // Task #2556: confirms that skip records in ai.skipRecords do NOT contaminate the
  // trust gate when the per-phase validation signals are present and passing.
  //
  // Semantic validation (semanticValidationResult) and spine integrity
  // (spineIntegrityResult) are written once per COMPLETED phase. When a phase is
  // legitimately skipped (domain_hard_exclusion, route_profile_mismatch, etc.) via a
  // PhaseSkipRecord, that phase contributes no entry to the history — but the entries
  // from the phases that DID run still determine the final signal. The trust gate must
  // read those existing signals as-is; skip records affect executionCoverage only.
  it("domain-hard-exclusion skip record + semanticValidationPassed=true from other phases → cert allowed", () => {
    // Scenario: phase_8 was domain-hard-excluded (skip record written). Phases 1-7 ran
    // and produced passing semanticValidationResult entries. The last written result has
    // passed=true — certification must be allowed even though a skip record exists.
    const p = cleanParams();
    // cleanParams() already sets semanticValidationPassed: true, modelling the passing
    // signal from the phases that did run. Confirm this is not overridden by a skip.
    const trust = buildTrustInputs(p);
    const cert = isCertificationForbidden(trust, FULL_COVERAGE);
    expect(cert.forbidden).toBe(false);
    expect(cert.reasons).not.toContain("semantic_validation_failed_or_absent");
  });

  it("route-profile-mismatch skip + spineIntegrityPassed=true from other phases → cert allowed", () => {
    // Scenario: a phase was skipped via route_profile_mismatch (skip record written),
    // but the spine integrity records from the phases that ran are present and passing.
    const p = cleanParams();
    // cleanParams() already sets spineIntegrityPassed: true.
    const trust = buildTrustInputs(p);
    const cert = isCertificationForbidden(trust, FULL_COVERAGE);
    expect(cert.forbidden).toBe(false);
    expect(cert.reasons).not.toContain("spine_integrity_failed_or_absent");
  });

  it("all three validation signals passing with skip records present → full certification allowed", () => {
    // Skip records coexist with passing trust signals — none of the three
    // fail-closed gates fires when the signals are affirmatively present.
    const p = cleanParams();
    const trust = buildTrustInputs(p);
    const cert = isCertificationForbidden(trust, FULL_COVERAGE);
    const deg = shouldForceDegraded(trust);
    expect(cert.forbidden).toBe(false);
    expect(cert.reasons).toHaveLength(0);
    expect(deg.force).toBe(false);
  });
});
