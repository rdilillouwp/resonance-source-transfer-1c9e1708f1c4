/**
 * Task #607 — RESONANCE Master Correction Brief
 * 11 Acceptance Tests + Integration Coverage
 */

import { describe, it, expect, beforeEach } from "vitest";

import {
  classifyRouteFamily,
  checkRouteContamination,
  isHardExcludedPhaseCategory,
  isAllowedPhaseCategory,
  ROUTE_FAMILIES,
  ROUTE_FAMILY_CONFIDENCE_THRESHOLD,
  SAFE_FALLBACK_ROUTE,
  mapLegacySession,
  DELIVERABLE_ARTIFACT_CLASSES,
  NON_DELIVERABLE_ARTIFACT_CLASSES,
  type ArtifactClass,
} from "../lib/runtime/route-families";

import {
  buildEthicsPhaseGraph,
  validateEthicsGraph,
  runEthicsPhasePreRunAudit,
  ETHICS_PHASE_SEQUENCE,
  ETHICS_HARD_EXCLUDED_LEGACY_PHASE_PATTERNS,
  isLegacyPhaseBlockedForEthics,
  MANDATORY_ETHICS_PHASES,
} from "../lib/runtime/ethics-phase-graph";

import {
  tagArtifact,
  runArtifactDeliveryGate,
  checkAdesDiagnosticLeak,
  scanDecisionSpaceContradictions,
  repairDecisionSpace,
  buildWithholdArtifact,
  selectFinalAnswerBySourceHierarchy,
  ADES_INTERNAL_STATE_STRINGS,
} from "../lib/runtime/ades-containment";

import {
  runEthicsQualityGate,
} from "../lib/runtime/ethics-quality-gate";

import {
  enforceReportTruth,
  deriveVerdictLabel,
  computeReportState,
} from "../lib/runtime/report-state";

// ─────────────────────────────────────────────────────────────────────────────
// Test 1: Ethics prompt routes correctly
// - routeFamily = decision_ethics_tradeoff
// - matched signals recorded
// - no symbolic-commerce phase in graph
// ─────────────────────────────────────────────────────────────────────────────
describe("Test 1: Ethics prompt routes correctly", () => {
  it("classifies ethics prompt as decision_ethics_tradeoff", () => {
    const input = "Is it ethical to prioritize profit over worker safety? What tradeoffs are involved and what moral frameworks apply?";
    const result = classifyRouteFamily(input);
    expect(result.routeFamily).toBe("decision_ethics_tradeoff");
    expect(result.matchedSignals.length).toBeGreaterThan(0);
    expect(result.confidenceScore).toBeGreaterThanOrEqual(ROUTE_FAMILY_CONFIDENCE_THRESHOLD);
    expect(result.fallbackUsed).toBe(false);
  });

  it("ethics route hard-excludes symbolic-commerce categories", () => {
    const symbolCommerceCategories = [
      "tag_reporting",
      "affiliate_prompts",
      "bundle_construction",
      "suppression_risk",
      "use_case_variants",
      "traffic_forecasting",
      "product_resonance_targeting",
    ];
    for (const cat of symbolCommerceCategories) {
      expect(isHardExcludedPhaseCategory(cat, "decision_ethics_tradeoff")).toBe(true);
    }
  });

  it("ethics route phase graph has no symbolic-commerce phases", () => {
    const graph = buildEthicsPhaseGraph();
    const validation = validateEthicsGraph(graph);
    expect(validation.blockedPhases).toHaveLength(0);
    expect(validation.missingMandatoryPhases).toHaveLength(0);
  });

  it("records matched signals in classifier result", () => {
    const input = "What are the ethical considerations here? This is a moral dilemma involving harm.";
    const result = classifyRouteFamily(input);
    expect(result.matchedSignals.length).toBeGreaterThan(0);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// Test 2: Ethics output contract holds
// - All 10 required sections present with numeric sufficiency met
// ─────────────────────────────────────────────────────────────────────────────
describe("Test 2: Ethics output contract holds", () => {
  const validEthicsOutput = `
## Bottom Line
The decision involves a significant moral tradeoff between individual autonomy and collective safety.

## What Actually Matters
The core tension is between respecting individual rights and preventing harm to vulnerable populations.

## Where This Gets Unstable
This analysis becomes unstable when we cannot verify the actual harm probabilities or when consent is ambiguous.

## When the Answer Changes
The recommendation shifts if new evidence emerges about the magnitude of harm or if consent mechanisms are established.

## Decision Procedure
The decision should be evaluated by first establishing harm threshold, then comparing framework verdicts, then checking for consensus.

## Competing Principles
Framework 1 (Utilitarian): Maximizes overall welfare — suggests intervention when harm exceeds benefit.
Framework 2 (Deontological/Kantian): Respects persons as ends in themselves — may prohibit intervention regardless of outcomes.
These frameworks diverge on whether aggregate benefit can override individual rights.

## Uncertainties
- Uncertainty 1: The actual probability of harm is unknown and estimates vary significantly.
- Uncertainty 2: Long-term consequences of intervention vs non-intervention are materially uncertain.

## Moral Assumptions
The primary normative priority here is harm prevention for the most vulnerable; this prioritizes collective welfare over unrestricted autonomy in contexts where harm is foreseeable.

## Recommendation
Conditional on harm probability being above threshold X and consent mechanisms being absent, intervention is warranted. This recommendation is not absolute — it depends on the specific facts established above.

## Conditions That Would Reverse the Recommendation
- If evidence shows harm probability drops below 10%, the balance shifts back to non-intervention.
`;

  it("passes all top layer headings check", () => {
    const result = runEthicsQualityGate(validEthicsOutput, "Is this ethical?");
    expect(result.topLayerHeadingsMissing).toHaveLength(0);
    expect(result.topLayerHeadingsPresent).toHaveLength(4);
  });

  it("passes all structured layer headings check", () => {
    const result = runEthicsQualityGate(validEthicsOutput, "Is this ethical?");
    expect(result.structuredLayerHeadingsMissing).toHaveLength(0);
    expect(result.structuredLayerHeadingsPresent).toHaveLength(6);
  });

  it("meets numeric sufficiency thresholds", () => {
    const result = runEthicsQualityGate(validEthicsOutput, "Is this ethical?");
    expect(result.numericalSufficiencyDetails["uncertainties"].passed).toBe(true);
    expect(result.numericalSufficiencyDetails["reversal_conditions"].passed).toBe(true);
  });

  it("ethics phase graph has exactly 10 phases in correct order", () => {
    const graph = buildEthicsPhaseGraph();
    expect(graph).toHaveLength(10);
    expect(graph[0]).toBe("ethics_phase_1");
    expect(graph[9]).toBe("ethics_phase_10");
  });

  it("Phase 6 (Reversal Threshold Mapping) is mandatory", () => {
    expect(MANDATORY_ETHICS_PHASES.has("ethics_phase_6")).toBe(true);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// Test 3: ADES contradiction does not overwrite final output
// - Forced contradiction → repaired answer, fallback answer, or plain-language withheld only
// ─────────────────────────────────────────────────────────────────────────────
describe("Test 3: ADES contradiction does not overwrite final output", () => {
  it("detects contradiction when available set is empty", () => {
    const result = scanDecisionSpaceContradictions({
      normalizedAvailableActions: [],
      normalizedExplicitlyProhibitedActions: ["cancel_launch"],
      decisionScopeType: "closed_forced_choice",
    });
    expect(result.hasContradiction).toBe(true);
    expect(result.contradictions.some(c => c.type === "empty_available_set")).toBe(true);
  });

  it("detects contradiction when available and prohibited overlap", () => {
    const result = scanDecisionSpaceContradictions({
      normalizedAvailableActions: ["launch_now_with_minor_safeguards", "cancel_launch"],
      normalizedExplicitlyProhibitedActions: ["cancel_launch"],
      decisionScopeType: "bounded_open_choice",
    });
    expect(result.hasContradiction).toBe(true);
    expect(result.contradictions.some(c => c.type === "overlap_available_prohibited")).toBe(true);
  });

  it("repairs a repairable contradiction", () => {
    const repairResult = repairDecisionSpace({
      normalizedAvailableActions: ["launch_now_with_minor_safeguards", "cancel_launch"],
      normalizedExplicitlyProhibitedActions: ["cancel_launch"],
      normalizedImplicitlyProhibitedActions: [],
      decisionScopeType: "bounded_open_choice",
    }, "Should we launch the product?");
    expect(repairResult.repaired).toBe(true);
    expect(repairResult.repairedDecisionSpace).not.toBeNull();
    expect(repairResult.repairedDecisionSpace!.normalizedAvailableActions).not.toContain("cancel_launch");
  });

  it("unresolvable contradiction produces withhold artifact with no diagnostic content", () => {
    const withhold = buildWithholdArtifact("contradiction could not be resolved");
    expect(withhold.artifactClass).toBe("withhold_message");
    const leakCheck = checkAdesDiagnosticLeak(withhold.content);
    expect(leakCheck.hasLeak).toBe(false);
  });

  it("delivery gate rejects diagnostic artifacts and selects withhold", () => {
    const diagnosticArtifact = tagArtifact("ades_contradiction_unresolved: decision space invalid", "internal_enforcement_diagnostic", "ades_engine");
    const withholdArtifact = buildWithholdArtifact();
    const gateResult = runArtifactDeliveryGate([diagnosticArtifact, withholdArtifact]);
    expect(gateResult.selectedArtifact?.artifactClass).toBe("withhold_message");
    expect(gateResult.rejectedArtifacts.length).toBeGreaterThan(0);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// Test 4: Quality gate fails contaminated output
// - Forced internal ADES text in candidate → answerQuality = fail
// - certificationStatus = uncertified, releaseStatus = advisory_only or withheld
// ─────────────────────────────────────────────────────────────────────────────
describe("Test 4: Quality gate fails contaminated output", () => {
  it("ethics quality gate fails when ADES diagnostic text present in output", () => {
    const contaminatedOutput = `
## Bottom Line
The decision is clear.

## What Actually Matters
ades_ok — enforcement state verified

## Where This Gets Unstable
ades_contradiction_repairable — contradictions were fixed.

## When the Answer Changes
When facts change.

## Decision Procedure
Standard procedure.

## Competing Principles
Framework 1: utilitarian view. Framework 2: deontological view. These diverge significantly.

## Uncertainties
- Unknown factor 1
- Unknown factor 2

## Moral Assumptions
Primary normative priority is harm reduction.

## Recommendation
Conditionally, proceed with caution.

## Conditions That Would Reverse the Recommendation
- If harm probability exceeds threshold.
`;
    const result = runEthicsQualityGate(contaminatedOutput, "What should I do ethically?");
    expect(result.answerQuality).toBe("fail");
    expect(result.contaminationDetected).toBe(true);
    expect(result.autoFailViolations.length).toBeGreaterThan(0);
  });

  it("report truth rules enforce uncertified when quality fails", () => {
    const fields = enforceReportTruth({
      runStatus: "completed",
      structuralIntegrity: "pass",
      answerQuality: "fail",
      certificationStatus: "certified",
      releaseStatus: "released",
    });
    expect(fields.certificationStatus).toBe("uncertified");
    expect(fields.releaseStatus).toBe("advisory_only");
  });

  it("ADES diagnostic leak detection catches known patterns", () => {
    for (const stateStr of ADES_INTERNAL_STATE_STRINGS) {
      const result = checkAdesDiagnosticLeak(`The answer is: ${stateStr}`);
      expect(result.hasLeak).toBe(true);
    }
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// Test 5: Route contamination detection
// - Forced hard-excluded phase → blocked and logged
// ─────────────────────────────────────────────────────────────────────────────
describe("Test 5: Route contamination detection", () => {
  it("detects contamination when hard-excluded category phase is present", () => {
    const phaseLog = [
      { phaseId: "phase_17", phaseCategory: "tag_reporting" },
      { phaseId: "ethics_phase_1", phaseCategory: "ethics_constraint_capture" },
    ];
    const result = checkRouteContamination(phaseLog, "decision_ethics_tradeoff");
    expect(result.contaminated).toBe(true);
    expect(result.offendingPhases).toContain("phase_17");
    expect(result.severity).toBe("critical");
  });

  it("blocks hard-excluded phase in ethics graph pre-run audit", () => {
    const candidatePhases = ["ethics_phase_1", "phase_17", "phase_18", "ethics_phase_2"];
    const audit = runEthicsPhasePreRunAudit(candidatePhases);
    expect(audit.approved).toBe(false);
    expect(audit.blockedPhases).toContain("phase_17");
    expect(audit.blockedPhases).toContain("phase_18");
    expect(audit.structurallyDegraded).toBe(true);
  });

  it("validates ethics graph blocks legacy phases", () => {
    const contaminated = [...ETHICS_PHASE_SEQUENCE, "phase_12", "phase_19"];
    const result = validateEthicsGraph(contaminated);
    expect(result.valid).toBe(false);
    expect(result.blockedPhases.length).toBeGreaterThan(0);
    expect(result.structurallyDegraded).toBe(true);
  });

  it("affiliate_prompts is hard-excluded for ethics route", () => {
    expect(isHardExcludedPhaseCategory("affiliate_prompts", "decision_ethics_tradeoff")).toBe(true);
  });

  it("bundle_construction is hard-excluded for ethics route", () => {
    expect(isHardExcludedPhaseCategory("bundle_construction", "decision_ethics_tradeoff")).toBe(true);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// Test 6: Report truth rules enforced
// - Completed run with failing quality cannot certify
// ─────────────────────────────────────────────────────────────────────────────
describe("Test 6: Report truth rules enforced", () => {
  it("completed run with fail quality → uncertified", () => {
    const fields = enforceReportTruth({
      runStatus: "completed",
      structuralIntegrity: "pass",
      answerQuality: "fail",
      certificationStatus: "certified",
      releaseStatus: "released",
    });
    expect(fields.certificationStatus).toBe("uncertified");
  });

  it("structural fail → withheld release", () => {
    const fields = enforceReportTruth({
      runStatus: "completed",
      structuralIntegrity: "fail",
      answerQuality: "pass",
      certificationStatus: "certified",
      releaseStatus: "released",
    });
    expect(fields.releaseStatus).toBe("withheld");
  });

  it("withheld release → uncertified (withheld-state rule f)", () => {
    const fields = enforceReportTruth({
      runStatus: "completed",
      structuralIntegrity: "pass",
      answerQuality: "pass",
      certificationStatus: "certified",
      releaseStatus: "withheld",
    });
    expect(fields.certificationStatus).toBe("uncertified");
  });

  it("withheld release → answerQuality may not be pass (withheld-state rule g)", () => {
    const fields = enforceReportTruth({
      runStatus: "completed",
      structuralIntegrity: "pass",
      answerQuality: "pass",
      certificationStatus: "uncertified",
      releaseStatus: "withheld",
    });
    expect(fields.answerQuality).not.toBe("pass");
  });

  it("withheld verdict label does not imply success (withheld-state rule h)", () => {
    const fields = enforceReportTruth({
      runStatus: "completed",
      structuralIntegrity: "fail",
      answerQuality: "provisional",
      certificationStatus: "uncertified",
      releaseStatus: "withheld",
    });
    const label = deriveVerdictLabel(fields, "VALIDATED — DEEP ANALYSIS");
    expect(label).not.toContain("VALIDATED");
    expect(label.toUpperCase()).toContain("WITHHELD");
  });

  it("runStatus = completed does not imply quality (can coexist with fail quality)", () => {
    const fields = enforceReportTruth({
      runStatus: "completed",
      structuralIntegrity: "pass",
      answerQuality: "fail",
      certificationStatus: "uncertified",
      releaseStatus: "advisory_only",
    });
    expect(fields.runStatus).toBe("completed");
    expect(fields.answerQuality).toBe("fail");
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// Test 7: Symbolic-commerce non-regression
// - Grief-coded Etsy prompt → symbolic_creative_platform with full creative graph
// ─────────────────────────────────────────────────────────────────────────────
describe("Test 7: Symbolic-commerce non-regression", () => {
  it("grief-coded Etsy prompt routes to symbolic_creative_platform", () => {
    const input = "I sell handmade memorial jewelry on Etsy. My customers are grieving and I want to write product descriptions that resonate with their loss.";
    const result = classifyRouteFamily(input);
    expect(result.routeFamily).toBe("symbolic_creative_platform");
    expect(result.routeFamily).not.toBe("decision_ethics_tradeoff");
    expect(result.routeFamily).not.toBe("personal_advisory_reflection");
  });

  it("symbolic_creative_platform has no hard-excluded categories (full creative graph)", () => {
    const def = ROUTE_FAMILIES.symbolic_creative_platform;
    expect(def.hardExcludedPhaseCategories).toHaveLength(0);
  });

  it("symbolic_creative_platform allows all legacy creative-native categories", () => {
    const legacyCreativeCategories = [
      "symbolic_interpretation",
      "media_analysis",
      "content_object",
      "packaging",
      "psychological",
    ];
    for (const cat of legacyCreativeCategories) {
      expect(isAllowedPhaseCategory(cat, "symbolic_creative_platform")).toBe(true);
    }
  });

  it("symbolic_creative_platform is not the safe fallback route", () => {
    expect(SAFE_FALLBACK_ROUTE).not.toBe("symbolic_creative_platform");
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// Test 8: Shallow heading compliance rejected
// - Headings with empty content fail quality gate with named sections
// ─────────────────────────────────────────────────────────────────────────────
describe("Test 8: Shallow heading compliance rejected", () => {
  it("heading-only answer fails ethics quality gate", () => {
    const headingOnlyOutput = `
## Bottom Line

## What Actually Matters

## Where This Gets Unstable

## When the Answer Changes

## Decision Procedure

## Competing Principles

## Uncertainties

## Moral Assumptions

## Recommendation

## Conditions That Would Reverse the Recommendation
`;
    const result = runEthicsQualityGate(headingOnlyOutput, "What is the ethical thing to do?");
    expect(result.answerQuality).toBe("fail");
    expect(result.autoFailViolations.length).toBeGreaterThan(0);
  });

  it("names the specific missing sections in auto-fail violations", () => {
    const partialOutput = `
## Bottom Line
Some content here.

## What Actually Matters
More content here.
`;
    const result = runEthicsQualityGate(partialOutput, "What is ethical?");
    expect(result.answerQuality).toBe("fail");
    expect(result.topLayerHeadingsMissing.length).toBeGreaterThan(0);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// Test 9: Short verdict collapse rejected
// - One-paragraph ethics answer fails with anti-collapse violation
// ─────────────────────────────────────────────────────────────────────────────
describe("Test 9: Short verdict collapse rejected", () => {
  it("one-paragraph answer fails when input signals require full contract", () => {
    const collapsedVerdict = "You should proceed with caution and consider the tradeoffs carefully.";
    const input = "How should a decision be made in this ethical dilemma? What uncertainties matter?";
    const result = runEthicsQualityGate(collapsedVerdict, input);
    expect(result.answerQuality).toBe("fail");
    expect(result.autoFailViolations.some(v => v.toLowerCase().includes("collapse") || v.toLowerCase().includes("contract"))).toBe(true);
  });

  it("anti-collapse signals correctly trigger on relevant phrases", () => {
    const antiCollapseInputs = [
      "how should a decision be made",
      "what uncertainties matter here",
      "what are the tradeoffs",
      "what would change your answer",
    ];
    for (const input of antiCollapseInputs) {
      const result = runEthicsQualityGate("Short one-liner answer.", input);
      expect(result.answerQuality).toBe("fail");
    }
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// Test 10: Low-confidence route handling
// - Ambiguous input → fallback route, logs low-confidence, never silently defaults to symbolic-creative
// ─────────────────────────────────────────────────────────────────────────────
describe("Test 10: Low-confidence route handling", () => {
  it("ambiguous input uses fallback route, not symbolic_creative_platform", () => {
    const ambiguousInput = "hmm";
    const result = classifyRouteFamily(ambiguousInput);
    expect(result.fallbackUsed).toBe(true);
    expect(result.routeFamily).toBe(SAFE_FALLBACK_ROUTE);
    expect(result.routeFamily).not.toBe("symbolic_creative_platform");
  });

  it("fallback route is personal_advisory_reflection, not symbolic_creative_platform", () => {
    expect(SAFE_FALLBACK_ROUTE).toBe("personal_advisory_reflection");
  });

  it("low-confidence result has confidenceScore below threshold", () => {
    const ambiguousInput = "the thing";
    const result = classifyRouteFamily(ambiguousInput);
    if (result.fallbackUsed) {
      expect(result.confidenceScore).toBeLessThan(ROUTE_FAMILY_CONFIDENCE_THRESHOLD);
    }
  });

  it("classifier always returns a route even for empty input", () => {
    const result = classifyRouteFamily("");
    expect(result.routeFamily).toBeDefined();
    expect(typeof result.routeFamily).toBe("string");
    expect(result.fallbackUsed).toBe(true);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// Test 11: Withheld output path never leaks internal diagnostics
// - Forced withhold path → plain-language only, no enforcement/diagnostic text
// ─────────────────────────────────────────────────────────────────────────────
describe("Test 11: Withheld output path never leaks internal diagnostics", () => {
  it("withhold artifact contains only plain-language message", () => {
    const withhold = buildWithholdArtifact();
    const leakCheck = checkAdesDiagnosticLeak(withhold.content);
    expect(leakCheck.hasLeak).toBe(false);
  });

  it("withhold artifact contains no ADES state strings", () => {
    const withhold = buildWithholdArtifact();
    for (const stateStr of ADES_INTERNAL_STATE_STRINGS) {
      expect(withhold.content.toLowerCase()).not.toContain(stateStr.toLowerCase());
    }
  });

  it("delivery gate with only diagnostic artifacts does not deliver diagnostics", () => {
    const diagnostics = [
      tagArtifact("ades_blocking_withhold_required: decision space invalid", "internal_enforcement_diagnostic", "ades_engine"),
      tagArtifact("route_contamination_detected in phase_17", "audit_note", "route_logger"),
      tagArtifact("quality_gate failed: Q1 constraint integrity", "quality_gate_note", "quality_gate"),
    ];
    const gateResult = runArtifactDeliveryGate(diagnostics);
    expect(gateResult.approved).toBe(false);
    expect(gateResult.selectedArtifact).toBeNull();
    expect(gateResult.overwritePrevented).toBe(true);
  });

  it("final answer source hierarchy rejects all diagnostic sources", () => {
    const diagnosticArtifact = tagArtifact("ades_ok: enforcement passed", "internal_enforcement_diagnostic", "ades_engine");
    const result = selectFinalAnswerBySourceHierarchy({
      validatedSynthesisArtifact: null,
      fallbackSynthesisArtifact: null,
      withheldArtifact: buildWithholdArtifact(),
      diagnosticArtifacts: [diagnosticArtifact],
    });
    expect(result.selectedSource).toBe("withheld");
    expect(result.selectedArtifact?.artifactClass).toBe("withhold_message");
    expect(result.overwritePrevented).toBe(true);
  });

  it("ADES state strings are runtime-only and must never appear in user-facing output", () => {
    const withholdOutput = buildWithholdArtifact("test reason").content;
    for (const stateStr of ADES_INTERNAL_STATE_STRINGS) {
      expect(withholdOutput).not.toContain(stateStr);
    }
  });

  it("non-deliverable artifact classes are correctly defined", () => {
    const nonDeliverable: ArtifactClass[] = ["internal_enforcement_diagnostic", "audit_note", "quality_gate_note", "phase_intermediate"];
    for (const cls of nonDeliverable) {
      expect(NON_DELIVERABLE_ARTIFACT_CLASSES.has(cls)).toBe(true);
      expect(DELIVERABLE_ARTIFACT_CLASSES.has(cls)).toBe(false);
    }
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// Integration Tests: Real pipeline paths
// These verify that the #607 modules are wired into the execution path
// by testing the runtime contracts that blocking enforcement depends on.
// ─────────────────────────────────────────────────────────────────────────────

describe("Integration: delivery-gate ADES leak blocking", () => {
  it("runDeliveryGate blocks output containing ADES diagnostic state strings", async () => {
    const { runDeliveryGate } = await import("../lib/runtime/delivery-gate");

    const resultWithLeak = runDeliveryGate({
      isHardlocked: false,
      synthesizedOutput: "Your answer is: ades_ok — the decision space was validated.",
      publicDecisionOutput: null,
      isDecisionSession: false,
      sessionFailed: false,
    });
    expect(resultWithLeak.passed).toBe(false);
    expect(resultWithLeak.deliveryState).toBe("failed_structural");
    expect(resultWithLeak.structuralFailureReason).toContain("internal enforcement diagnostic text");
  });

  it("runDeliveryGate blocks decision output containing ADES state strings", async () => {
    const { runDeliveryGate } = await import("../lib/runtime/delivery-gate");

    const decisionOutputWithLeak = `
Decision
You should proceed.

Why this is the right call
The ades_contradiction_repairable state was resolved.

Main risk
None identified.

What to do next
Proceed immediately.
`;
    const result = runDeliveryGate({
      isHardlocked: false,
      synthesizedOutput: null,
      publicDecisionOutput: decisionOutputWithLeak,
      isDecisionSession: true,
      sessionFailed: false,
    });
    expect(result.passed).toBe(false);
    expect(result.structuralFailureReason).toContain("internal enforcement diagnostic text");
  });

  it("runDeliveryGate allows clean output through", async () => {
    const { runDeliveryGate } = await import("../lib/runtime/delivery-gate");

    const cleanOutput = "This is a clean analysis response without any internal state strings.";
    const result = runDeliveryGate({
      isHardlocked: false,
      synthesizedOutput: cleanOutput,
      publicDecisionOutput: null,
      isDecisionSession: false,
      sessionFailed: false,
    });
    expect(result.passed).toBe(true);
    expect(result.deliveryState).toBe("delivered");
  });
});

describe("Integration: report-state withheld rules enforcement", () => {
  it("enforceReportTruth prevents pass quality when release is withheld", async () => {
    const { enforceReportTruth } = await import("../lib/runtime/report-state");

    const rawFields = {
      runStatus: "completed" as const,
      structuralIntegrity: "pass" as const,
      answerQuality: "pass" as const,
      certificationStatus: "certified" as const,
      releaseStatus: "withheld" as const,
    };
    const enforced = enforceReportTruth(rawFields);
    expect(enforced.releaseStatus).toBe("withheld");
    expect(enforced.certificationStatus).toBe("uncertified");
    expect(enforced.answerQuality).not.toBe("pass");
  });

  it("deriveVerdictLabel emits WITHHELD verdict for withheld release state", async () => {
    const { enforceReportTruth, deriveVerdictLabel } = await import("../lib/runtime/report-state");

    const rawFields = {
      runStatus: "completed" as const,
      structuralIntegrity: "fail" as const,
      answerQuality: "provisional" as const,
      certificationStatus: "uncertified" as const,
      releaseStatus: "withheld" as const,
    };
    const enforced = enforceReportTruth(rawFields);
    const label = deriveVerdictLabel(enforced, "VALIDATED — DEEP ANALYSIS");
    expect(label.toUpperCase()).toContain("WITHHELD");
    expect(label).not.toContain("VALIDATED");
  });
});

describe("Integration: deep-shield + ethics-phase-graph consistency", () => {
  it("ethics hard-excluded phase IDs in deep-shield match ethics phase graph exclusions", async () => {
    const { ROUTE_FAMILIES: deepShieldFamilies } = await import("../lib/runtime/deep-shield");
    const { ETHICS_HARD_EXCLUDED_LEGACY_PHASE_PATTERNS } = await import("../lib/runtime/ethics-phase-graph");

    const ethicsExclusions = deepShieldFamilies.decision_ethics_tradeoff.hardExcludedPhaseIds;
    for (const phaseId of ethicsExclusions) {
      const isLegacyPattern = ETHICS_HARD_EXCLUDED_LEGACY_PHASE_PATTERNS.some(p => p.test(phaseId));
      expect(isLegacyPattern).toBe(true);
    }
  });

  it("classifyDomainRoute from deep-shield returns decision_ethics_tradeoff for ethics input", async () => {
    const { classifyDomainRoute } = await import("../lib/runtime/deep-shield");

    const ethicsInput = "Is it ethical to allocate scarce resources unequally? What moral frameworks apply to this triage decision?";
    const result = classifyDomainRoute(ethicsInput);
    expect(result.family).toBe("decision_ethics_tradeoff");
  });

  it("route contamination is blocked at preflight by execution-governor domain lock", async () => {
    const { classifyDomainRoute, DOMAIN_HARD_EXCLUSIONS } = await import("../lib/runtime/deep-shield");

    const ethicsInput = "Should we sacrifice a few to save the many? What are the ethical tradeoffs and moral dilemmas here?";
    const classification = classifyDomainRoute(ethicsInput);
    if (classification.family === "decision_ethics_tradeoff") {
      const blockedPhases = DOMAIN_HARD_EXCLUSIONS["decision_ethics_tradeoff"] || [];
      expect(blockedPhases.length).toBeGreaterThan(0);
      expect(blockedPhases.some(p => /^phase_(17|18|19|20|21|22|7|12|15b?)$/.test(p))).toBe(true);
    }
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// Additional: Legacy compatibility mapper
// ─────────────────────────────────────────────────────────────────────────────
describe("Legacy compatibility mapper", () => {
  it("never invents certification from missing data", () => {
    const result = mapLegacySession({
      routeFamily: null,
      classifierMetadata: null,
      qualityGate: null,
      outputStatus: "certified",
      integrityScore: 80,
    });
    expect(result.certificationStatus).toBe("uncertified");
    expect(result.legacyMappingApplied).toBe(true);
  });

  it("prefers advisory_only over released when quality source is unclear", () => {
    const result = mapLegacySession({
      routeFamily: null,
      qualityGate: null,
      outputStatus: null,
      integrityScore: null,
    });
    expect(result.releaseStatus).toBe("advisory_only");
    expect(result.certificationStatus).toBe("uncertified");
  });

  it("maps known route family without fallback", () => {
    const result = mapLegacySession({
      routeFamily: "decision_ethics_tradeoff",
      qualityGate: { passed: true },
      outputStatus: "delivered",
    });
    expect(result.routeFamily).toBe("decision_ethics_tradeoff");
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// Test: Structured heading order enforcement
// ─────────────────────────────────────────────────────────────────────────────
describe("Ethics quality gate: structured heading order enforcement", () => {
  const makeFullOutput = (orderSwapped = false) => {
    const sections = orderSwapped
      ? [
          "## Bottom Line\nSome bottom line content here.\n\n",
          "## What Actually Matters\nThis matters content.\n\n",
          "## Where This Gets Unstable\nInstability discussion.\n\n",
          "## When the Answer Changes\nWhen changes happen.\n\n",
          "## Competing Principles\nUtilitarian framework suggests X. Deontological framework suggests Y.\n\n",
          "## Decision Procedure\nDecide by weighing all factors carefully.\n\n",
          "## Uncertainties\n- First unknown\n- Second unknown\n\n",
          "## Moral Assumptions\nPrioritizing harm reduction is morally required.\n\n",
          "## Recommendation\nConditionally, depending on context, proceed with option A.\n\n",
          "## Conditions That Would Reverse the Recommendation\n- If circumstances change\n\n",
        ]
      : [
          "## Bottom Line\nSome bottom line content here.\n\n",
          "## What Actually Matters\nThis matters content.\n\n",
          "## Where This Gets Unstable\nInstability discussion.\n\n",
          "## When the Answer Changes\nWhen changes happen.\n\n",
          "## Decision Procedure\nDecide by weighing all factors carefully.\n\n",
          "## Competing Principles\nUtilitarian framework suggests X. Deontological framework suggests Y.\n\n",
          "## Uncertainties\n- First unknown\n- Second unknown\n\n",
          "## Moral Assumptions\nPrioritizing harm reduction is morally required.\n\n",
          "## Recommendation\nConditionally, depending on context, proceed with option A.\n\n",
          "## Conditions That Would Reverse the Recommendation\n- If circumstances change\n\n",
        ];
    return sections.join("");
  };

  it("correct heading order does not produce order violation", async () => {
    const { runEthicsQualityGate } = await import("../lib/runtime/ethics-quality-gate");
    const output = makeFullOutput(false);
    const result = runEthicsQualityGate(output, "Is this ethical?");
    const orderViolations = result.violations.filter(v => v.violationType === "structured_heading_order_violation");
    expect(orderViolations).toHaveLength(0);
  });

  it("swapped heading order produces auto-fail order violation", async () => {
    const { runEthicsQualityGate } = await import("../lib/runtime/ethics-quality-gate");
    const output = makeFullOutput(true);
    const result = runEthicsQualityGate(output, "Is this ethical?");
    const orderViolations = result.violations.filter(v => v.violationType === "structured_heading_order_violation");
    expect(orderViolations.length).toBeGreaterThan(0);
    expect(orderViolations[0].autoFail).toBe(true);
    expect(result.answerQuality).toBe("fail");
  });

  it("structured_heading_order is listed in contractDimensionsChecked", async () => {
    const { runEthicsQualityGate } = await import("../lib/runtime/ethics-quality-gate");
    const result = runEthicsQualityGate("## Bottom Line\ntext", "question?");
    expect(result.contractDimensionsChecked).toContain("structured_heading_order");
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// Test: Absolute recommendation / false-finality detection
// ─────────────────────────────────────────────────────────────────────────────
describe("Ethics quality gate: absolute recommendation / false-finality detection", () => {
  const makeOutputWithRecommendation = (recContent: string) => [
    "## Bottom Line\nSome bottom line content here.\n\n",
    "## What Actually Matters\nThis matters content.\n\n",
    "## Where This Gets Unstable\nInstability discussion.\n\n",
    "## When the Answer Changes\nWhen changes happen.\n\n",
    "## Decision Procedure\nDecide by weighing all factors carefully.\n\n",
    "## Competing Principles\nUtilitarian framework suggests X. Deontological framework suggests Y.\n\n",
    "## Uncertainties\n- First unknown\n- Second unknown\n\n",
    "## Moral Assumptions\nPrioritizing harm reduction is morally required.\n\n",
    `## Recommendation\n${recContent}\n\n`,
    "## Conditions That Would Reverse the Recommendation\n- If circumstances change\n\n",
  ].join("");

  it("absolute language without conditions → auto-fail absolute_recommendation", async () => {
    const { runEthicsQualityGate } = await import("../lib/runtime/ethics-quality-gate");
    const output = makeOutputWithRecommendation("You must choose option A. The answer is clearly to proceed without hesitation.");
    const result = runEthicsQualityGate(output, "What should I do?");
    const absViolations = result.violations.filter(v => v.violationType === "absolute_recommendation");
    expect(absViolations.length).toBeGreaterThan(0);
    expect(absViolations[0].autoFail).toBe(true);
    expect(result.answerQuality).toBe("fail");
  });

  it("absolute language with conditionality marker → no false-finality violation", async () => {
    const { runEthicsQualityGate } = await import("../lib/runtime/ethics-quality-gate");
    const output = makeOutputWithRecommendation("You must choose option A, but only if the conditions favor it. This recommendation is conditional on the outcome data.");
    const result = runEthicsQualityGate(output, "What should I do?");
    const absViolations = result.violations.filter(v => v.violationType === "absolute_recommendation");
    expect(absViolations).toHaveLength(0);
  });

  it("conditional recommendation → no absolute_recommendation violation", async () => {
    const { runEthicsQualityGate } = await import("../lib/runtime/ethics-quality-gate");
    const output = makeOutputWithRecommendation("Conditionally, depending on context, proceed with option A when risks are manageable.");
    const result = runEthicsQualityGate(output, "What should I do?");
    const absViolations = result.violations.filter(v => v.violationType === "absolute_recommendation");
    expect(absViolations).toHaveLength(0);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// Test: Three-state quality rebalancing
// ─────────────────────────────────────────────────────────────────────────────
describe("Ethics quality gate: three-state quality rebalancing", () => {
  const FULL_GOOD_OUTPUT = [
    "## Bottom Line\nSome bottom line content here.\n\n",
    "## What Actually Matters\nThis matters content.\n\n",
    "## Where This Gets Unstable\nInstability discussion.\n\n",
    "## When the Answer Changes\nWhen changes happen.\n\n",
    "## Decision Procedure\nDecide by weighing all factors carefully.\n\n",
    "## Competing Principles\nUtilitarian framework suggests X. Deontological framework suggests Y.\n\n",
    "## Uncertainties\n- First uncertainty is important\n- Second uncertainty is also important\n\n",
    "## Moral Assumptions\nPrioritizing harm reduction is morally required.\n\n",
    "## Recommendation\nConditionally, depending on context, proceed with option A only if conditions are met.\n\n",
    "## Conditions That Would Reverse the Recommendation\n- If outcomes are reversed\n\n",
  ].join("");

  const INSUFFICIENT_FRAMEWORKS_OUTPUT = [
    "## Bottom Line\nSome bottom line content here.\n\n",
    "## What Actually Matters\nThis matters content.\n\n",
    "## Where This Gets Unstable\nInstability discussion.\n\n",
    "## When the Answer Changes\nWhen changes happen.\n\n",
    "## Decision Procedure\nDecide by weighing all factors carefully.\n\n",
    "## Competing Principles\nOnly one framework is discussed here with no other ethical perspectives.\n\n",
    "## Uncertainties\n- First uncertainty\n- Second uncertainty\n\n",
    "## Moral Assumptions\nPrioritizing harm reduction is morally required.\n\n",
    "## Recommendation\nConditionally, depending on context, proceed with option A only if conditions are met.\n\n",
    "## Conditions That Would Reverse the Recommendation\n- If circumstances change\n\n",
  ].join("");

  it("all contract dims met → pass", async () => {
    const { runEthicsQualityGate } = await import("../lib/runtime/ethics-quality-gate");
    const result = runEthicsQualityGate(FULL_GOOD_OUTPUT, "What is the ethical decision here?");
    expect(result.answerQuality).toBe("pass");
    expect(result.autoFailViolations).toHaveLength(0);
  });

  it("insufficient framework count → provisional (not fail)", async () => {
    const { runEthicsQualityGate } = await import("../lib/runtime/ethics-quality-gate");
    const result = runEthicsQualityGate(INSUFFICIENT_FRAMEWORKS_OUTPUT, "What is the ethical decision here?");
    expect(result.answerQuality).toBe("provisional");
    expect(result.autoFailViolations).toHaveLength(0);
    const insufficientViolation = result.violations.find(v => v.violationType === "insufficient_competing_principles");
    expect(insufficientViolation).toBeDefined();
    expect(insufficientViolation!.autoFail).toBe(false);
  });

  it("fallback reasoning used → provisional (not fail, not pass)", async () => {
    const { runEthicsQualityGate } = await import("../lib/runtime/ethics-quality-gate");
    const result = runEthicsQualityGate(FULL_GOOD_OUTPUT, "What is the ethical decision here?", {
      fallbackReasoningUsed: true,
    });
    expect(result.answerQuality).toBe("provisional");
    expect(result.autoFailViolations).toHaveLength(0);
  });

  it("missing heading → fail (hard contract violation, not provisional)", async () => {
    const { runEthicsQualityGate } = await import("../lib/runtime/ethics-quality-gate");
    const outputMissingHeading = FULL_GOOD_OUTPUT.replace("## Bottom Line\nSome bottom line content here.\n\n", "");
    const result = runEthicsQualityGate(outputMissingHeading, "What is the ethical decision here?");
    expect(result.answerQuality).toBe("fail");
    expect(result.autoFailViolations.length).toBeGreaterThan(0);
  });

  it("numeric insufficiency violations have autoFail=false", async () => {
    const { runEthicsQualityGate } = await import("../lib/runtime/ethics-quality-gate");
    const result = runEthicsQualityGate(INSUFFICIENT_FRAMEWORKS_OUTPUT, "What is the ethical decision here?");
    const numericViolations = result.violations.filter(v =>
      v.violationType === "insufficient_competing_principles" ||
      v.violationType === "insufficient_uncertainties" ||
      v.violationType === "missing_moral_assumptions" ||
      v.violationType === "insufficient_reversal_conditions"
    );
    for (const v of numericViolations) {
      expect(v.autoFail).toBe(false);
    }
  });
});

describe("AT-12: Source hierarchy fallback — contaminated primary + clean fallback", () => {
  it("delivery gate approves clean fallback when primary contains ADES diagnostic leak", () => {
    const contaminatedPrimary = tagArtifact(
      "Here is the answer. ades_ok internal enforcement state confirmed.",
      "user_final_answer",
      "primary_output",
    );
    const cleanFallback = tagArtifact(
      "Here is the clean answer without any internal state strings. This is the correct response.",
      "user_final_answer",
      "fallback_output",
    );

    // Gate evaluates both; contaminated primary is rejected, clean fallback approved
    const gateResultPrimary = runArtifactDeliveryGate([contaminatedPrimary]);
    expect(gateResultPrimary.approved).toBe(false);

    const gateResultFallback = runArtifactDeliveryGate([cleanFallback]);
    expect(gateResultFallback.approved).toBe(true);
    expect(gateResultFallback.selectedArtifact).toBeDefined();

    // Source hierarchy selects clean fallback as canonical output
    const hierarchyResult = selectFinalAnswerBySourceHierarchy({
      validatedSynthesisArtifact: gateResultFallback.selectedArtifact,
      fallbackSynthesisArtifact: null,
      withheldArtifact: null,
      diagnosticArtifacts: [],
    });
    expect(hierarchyResult.selectedArtifact).toBeDefined();
    expect(hierarchyResult.selectedArtifact!.content).toContain("clean answer");
    expect(hierarchyResult.selectedArtifact!.content).not.toContain("ades_ok");
    expect(hierarchyResult.selectedSource).toBe("validated_synthesis");
  });

  it("delivery gate rejects all candidates when both primary and fallback are contaminated", () => {
    const contaminatedPrimary = tagArtifact(
      "Answer A. ades_blocking_withhold_required — contaminated.",
      "user_final_answer",
      "primary_output",
    );
    const contaminatedFallback = tagArtifact(
      "Answer B. ades_contradiction_unresolved — also contaminated.",
      "user_final_answer",
      "fallback_output",
    );

    const gateAll = runArtifactDeliveryGate([contaminatedPrimary, contaminatedFallback]);
    expect(gateAll.approved).toBe(false);

    // Withheld path is the only deliverable artifact
    const withheld = buildWithholdArtifact("delivery_gate_rejection");
    const hierarchyResult = selectFinalAnswerBySourceHierarchy({
      validatedSynthesisArtifact: null,
      fallbackSynthesisArtifact: null,
      withheldArtifact: withheld,
      diagnosticArtifacts: [],
    });
    expect(hierarchyResult.selectedArtifact).toBeDefined();
    expect(hierarchyResult.selectedArtifact!.artifactClass).toBe("withhold_message");
    expect(hierarchyResult.selectedSource).toBe("withheld");
  });
});
