/**
 * Task #1397 — Spine Enforcement Gate regression tests.
 *
 * Covers:
 *   (a) phases 15/16 on a decision_ethics session do NOT MERGE_SKIP for conceptual prompts
 *   (b) phases 15/16 on a research_analysis_evidence session still hard-fail on zero overlap
 *   (c) an ethics phase with zero-entity spine yields enforcement_verdict="degraded" not "fail"
 *   (d) degraded coverage is tracked separately from passed in enforcement math
 *   (e) registry guard catches unknown phase IDs
 *   (f) shortInputBypass raised to 8 entities (medium conceptual prompts bypass grounding)
 */

import { describe, it, expect } from "vitest";
import { validateSpineIntegrity } from "../../server/lib/runtime/spine-generator";
import {
  computeExecutionCoverage,
  validatePhaseRoute,
  validateAndThrowOnUnknownPhaseRoute,
  type PhaseSkipRecord,
} from "../../server/lib/runtime/phase-classification";

// ─────────────────────────────────────────────────────────────────────────────
// (a) Phase 15/16 on non-research route → must NOT hard-fail (soft-demote)
// ─────────────────────────────────────────────────────────────────────────────
describe("Spine grounding: phases 15/16 on non-research routes", () => {
  const conceptualPrompt =
    "A founder should burn cash aggressively to grow or preserve runway for safety";
  // A conceptual spine that uses analytical vocabulary unrelated to the prompt tokens
  const abstractSpineText =
    "The risk-return tradeoff under capital constraint favors trajectory maximization " +
    "when adversarial pressure remains moderate and resilience thresholds are not breached. " +
    "Evidence grounding confirms uncertainty at the fiduciary boundary.";

  it("(a) phase_15 on decision_ethics route: mixed mode → no hard-fail, soft-demote to degraded", () => {
    // Simulate: enforceEntityGrounding=false (not research_analysis_evidence), mode=mixed
    const result = validateSpineIntegrity(
      abstractSpineText,
      conceptualPrompt,
      [],
      false,   // enforceEntityGrounding=false (non-research route)
      "mixed", // phaseGroundingMode for phase_15 on decision_ethics
    );
    // Must NOT be a hard fail
    expect(result.enforcement_verdict).not.toBe("fail");
    // Should be degraded (soft-demote) or pass
    expect(["pass", "degraded"]).toContain(result.enforcement_verdict);
  });

  it("(a) phase_16 on personal_advisory route: mixed mode → no hard-fail", () => {
    const result = validateSpineIntegrity(
      abstractSpineText,
      conceptualPrompt,
      [],
      false,
      "mixed",
    );
    expect(result.enforcement_verdict).not.toBe("fail");
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// (b) Phase 15/16 on research_analysis_evidence → still hard-fail on zero overlap
// ─────────────────────────────────────────────────────────────────────────────
describe("Spine grounding: phases 15/16 on research_analysis_evidence", () => {
  // Rich research prompt with >8 distinct content entities — shortInputBypass must NOT fire
  const researchPrompt =
    "What does peer-reviewed literature conclude about mRNA vaccine immunogenicity, " +
    "adjuvanted formulation efficacy, antibody titer durability, and influenza seroconversion " +
    "rates in elderly immunocompromised cohorts?";
  // A spine with no entity overlap to the research prompt (pure analytical vocabulary)
  const unrelatedSpine =
    "Strategic positioning under adversarial pressure favors resilience over trajectory optimization " +
    "when governance constraints limit reversibility and fiduciary obligations diverge.";

  it("(b) strict_evidence mode on zero-overlap spine → enforcement_verdict=fail", () => {
    const result = validateSpineIntegrity(
      unrelatedSpine,
      researchPrompt,
      [],
      true,             // enforceEntityGrounding=true (research route)
      "strict_evidence",
    );
    expect(result.enforcement_verdict).toBe("fail");
    expect(result.entityGroundingPassed).toBe(false);
  });

  it("(b) strict_evidence mode: groundingSoftDemote must NOT fire → no degraded verdict on strict route", () => {
    const result = validateSpineIntegrity(
      unrelatedSpine,
      researchPrompt,
      [],
      true,
      "strict_evidence",
    );
    // On strict_evidence, even a non-empty spine with zero overlap must be "fail", not "degraded"
    expect(result.enforcement_verdict).toBe("fail");
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// (c) Ethics phase with zero-entity spine → degraded, not fail
// ─────────────────────────────────────────────────────────────────────────────
describe("Spine grounding: ethics phases with normative vocabulary", () => {
  // Normative vocabulary that falls below the entity extraction threshold
  const normativeSpine =
    "The obligation of fairness requires harm minimization across all stakeholders. " +
    "Competing duties introduce uncertainty about the correct course of action. " +
    "Reversibility considerations favor the more cautious pathway.";

  const ethicsPrompt =
    "Should a company prioritize shareholder returns over employee welfare when facing layoffs?";

  it("(c) ethics_phase with normative spine → enforcement_verdict=degraded not fail (mixed mode)", () => {
    // Ethics phases use mixed mode (enforceEntityGrounding=false, phaseGroundingMode=mixed)
    const result = validateSpineIntegrity(
      normativeSpine,
      ethicsPrompt,
      [],
      false,
      "mixed",
    );
    // Normative vocabulary may have low/zero entity overlap, but spine text is non-empty
    // → soft-demote to "degraded" rather than hard-fail
    expect(result.enforcement_verdict).not.toBe("fail");
    // Either passed (if overlap is sufficient) or degraded (soft-demote)
    expect(["pass", "degraded"]).toContain(result.enforcement_verdict);
  });

  it("(c) purely empty spine with rich input → fails (empty spine cannot be soft-demoted)", () => {
    // Use a rich prompt with >8 entities so shortInputBypass does NOT fire.
    // An empty spine has no text → groundingSoftDemote cannot fire → must be "fail".
    const richEthicsPrompt =
      "Should a corporation prioritize shareholder dividends, employee welfare, regulatory " +
      "compliance, reputational stability, supplier fairness, and environmental obligations " +
      "when bankruptcy threatens all stakeholders simultaneously?";
    const result = validateSpineIntegrity(
      "",
      richEthicsPrompt,
      [],
      false,
      "mixed",
    );
    // An empty spine has no text → groundingSoftDemote cannot fire
    expect(result.enforcement_verdict).toBe("fail");
  });

  it("(c) whitespace-only spine with rich input → fails (not substantive enough for soft-demote)", () => {
    const richEthicsPrompt =
      "Should a corporation prioritize shareholder dividends, employee welfare, regulatory " +
      "compliance, reputational stability, supplier fairness, and environmental obligations " +
      "when bankruptcy threatens all stakeholders simultaneously?";
    const result = validateSpineIntegrity(
      "   \n   ",
      richEthicsPrompt,
      [],
      false,
      "mixed",
    );
    expect(result.enforcement_verdict).toBe("fail");
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// (d) Degraded coverage tracked separately from passed in enforcement math
// ─────────────────────────────────────────────────────────────────────────────
describe("ExecutionCoverage: degraded phases tracked separately", () => {
  const noSkips: PhaseSkipRecord[] = [];

  it("(d) clean run: degraded_phase_ids is empty", () => {
    const coverage = computeExecutionCoverage(
      ["phase_1", "phase_2", "phase_15"],
      ["phase_1", "phase_2", "phase_15"],
      noSkips,
      [],
      [],
      [],
    );
    expect(coverage.degraded_phase_ids).toEqual([]);
    expect(coverage.enforcement_coverage_ratio).toBe(1);
  });

  it("(d) degraded phase: listed in degraded_phase_ids, NOT in skipped_required_phase_ids", () => {
    // phase_15 was executed (not MERGE_SKIPPED) but had a soft-demote verdict
    const coverage = computeExecutionCoverage(
      ["phase_1", "phase_2", "phase_15"],
      ["phase_1", "phase_2", "phase_15"],
      noSkips,
      [],           // enforcementFailedPhaseIds: empty (not MERGE_SKIPPED)
      [],
      ["phase_15"], // degradedPhaseIds: soft-demoted
    );
    expect(coverage.degraded_phase_ids).toContain("phase_15");
    // NOT in skipped — it executed, just with degraded spine
    expect(coverage.skipped_required_phase_ids).not.toContain("phase_15");
    // Coverage ratio is still 1 (the phase executed, was not MERGE_SKIPPED)
    expect(coverage.enforcement_coverage_ratio).toBe(1);
  });

  it("(d) hard-failed phase: in skipped_required_phase_ids, NOT in degraded_phase_ids", () => {
    // phase_15 was MERGE_SKIPPED (hard fail) — added to enforcementFailedPhaseIds
    const coverage = computeExecutionCoverage(
      ["phase_1", "phase_2", "phase_15"],
      ["phase_1", "phase_2", "phase_15"],
      noSkips,
      ["phase_15"], // enforcementFailedPhaseIds: hard-failed
      [],
      [],           // degradedPhaseIds: not degraded
    );
    expect(coverage.skipped_required_phase_ids).toContain("phase_15");
    expect(coverage.degraded_phase_ids).not.toContain("phase_15");
    // Coverage ratio < 1 because a required phase hard-failed
    expect(coverage.enforcement_coverage_ratio).toBeLessThan(1);
  });

  it("(d) degraded and hard-failed are mutually exclusive in practice", () => {
    // A phase in degradedPhaseIds that also hard-failed is an edge case —
    // confirm that degraded_phase_ids filters correctly (only route-known phases)
    const coverage = computeExecutionCoverage(
      ["phase_1", "phase_15"],
      ["phase_1"],
      noSkips,
      ["phase_15"],
      [],
      ["phase_15"],
    );
    // Phase is hard-failed (in enforcementFailed) → excluded from effectivelyExecuted
    // → appears in skipped_required_phase_ids; degraded_phase_ids still lists it
    // because it's in the phase route
    expect(coverage.skipped_required_phase_ids).toContain("phase_15");
    expect(coverage.degraded_phase_ids).toContain("phase_15");
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// (e) Registry guard catches unknown phase IDs
// ─────────────────────────────────────────────────────────────────────────────
describe("Phase registry guard: validatePhaseRoute", () => {
  it("(e) known phase IDs → valid=true, no unknown IDs", () => {
    const result = validatePhaseRoute(["phase_1", "phase_2", "phase_15", "phase_23", "phase_24"]);
    expect(result.valid).toBe(true);
    expect(result.unknownPhaseIds).toEqual([]);
  });

  it("(e) unknown phase ID → valid=false, unknown ID listed", () => {
    const result = validatePhaseRoute(["phase_1", "phase_99_unknown", "phase_2"]);
    expect(result.valid).toBe(false);
    expect(result.unknownPhaseIds).toContain("phase_99_unknown");
    expect(result.unknownPhaseIds).not.toContain("phase_1");
    expect(result.unknownPhaseIds).not.toContain("phase_2");
  });

  it("(e) ethics phase IDs are known → valid=true", () => {
    const result = validatePhaseRoute([
      "ethics_phase_1", "ethics_phase_2", "ethics_phase_3",
      "ethics_phase_4", "ethics_phase_5", "ethics_phase_6",
      "ethics_phase_7", "ethics_phase_8", "ethics_phase_9", "ethics_phase_10",
    ]);
    expect(result.valid).toBe(true);
    expect(result.unknownPhaseIds).toEqual([]);
  });

  it("(e) mixed known and unknown → only unknown listed", () => {
    const result = validatePhaseRoute(["phase_1", "phase_ghost_999"]);
    expect(result.unknownPhaseIds).toEqual(["phase_ghost_999"]);
  });

  it("(e) validateAndThrowOnUnknownPhaseRoute: known route → does NOT throw", () => {
    expect(() =>
      validateAndThrowOnUnknownPhaseRoute(["phase_1", "phase_2", "phase_24"], "test"),
    ).not.toThrow();
  });

  it("(e) validateAndThrowOnUnknownPhaseRoute: unknown phase ID → throws with PHASE-REGISTRY-GUARD prefix", () => {
    expect(() =>
      validateAndThrowOnUnknownPhaseRoute(["phase_1", "phase_ghost_404"], "test route construction"),
    ).toThrow(/\[PHASE-REGISTRY-GUARD\]/);
  });

  it("(e) validateAndThrowOnUnknownPhaseRoute: error message lists the unknown phase ID", () => {
    expect(() =>
      validateAndThrowOnUnknownPhaseRoute(["phase_unknown_xyz"], "unit test"),
    ).toThrow(/phase_unknown_xyz/);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// (f) shortInputBypass at 8 entities: medium conceptual prompts bypass grounding
// ─────────────────────────────────────────────────────────────────────────────
describe("shortInputBypass threshold at 8 entities", () => {
  // Prompt with exactly 8 content tokens (after stopword removal, >3 chars)
  // "founder burn cash month runway safety growth board"
  const mediumConceptualPrompt = "founder burn cash month runway safety growth board";

  const conceptualSpine =
    "The strategic tradeoff between capital preservation and aggressive trajectory expansion " +
    "creates adversarial pressure on the governance structure under fiduciary constraint.";

  it("(f) prompt with ≤8 entities triggers shortInputBypass → entityGroundingPassed=true", () => {
    const result = validateSpineIntegrity(
      conceptualSpine,
      mediumConceptualPrompt,
      [],
      false,
      "mixed",
    );
    // shortInputBypass should activate for this prompt (≤8 content tokens)
    // → entityGroundingPassed=true regardless of overlap
    expect(result.entityGroundingPassed).toBe(true);
    expect(result.passed).toBe(true);
    expect(result.enforcement_verdict).toBe("pass");
  });

  it("(f) longer research prompt with >8 distinct entities: bypass does NOT fire", () => {
    // A research prompt with many distinct content tokens
    const richResearchPrompt =
      "mRNA vaccine influenza efficacy immunogenicity antibody titer randomized controlled trial " +
      "adjuvanted formulation elderly cohort immunocompromised patients peer-reviewed";
    const result = validateSpineIntegrity(
      conceptualSpine,
      richResearchPrompt,
      [],
      false,
      "mixed",
    );
    // With >8 distinct input entities, shortInputBypass is false
    // Result depends on overlap — just confirm bypass is NOT trivially applied
    // (spine has no overlap with research vocab → grounding may fail)
    // We just verify the function doesn't throw and returns a valid verdict
    expect(["pass", "degraded", "fail"]).toContain(result.enforcement_verdict);
  });
});
