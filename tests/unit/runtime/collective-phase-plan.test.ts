import { describe, expect, it } from "vitest";
import {
  buildCollectivePhasePlan,
  COLLECTIVE_COGNITIVE_SPINE,
  COLLECTIVE_EXPRESS_PHASES,
  COLLECTIVE_OPTIONAL_BASE_PHASES,
  COLLECTIVE_REQUIRED_BASE_PHASES,
  COLLECTIVE_STANDARD_PHASE_ORDER,
  mergeCollectivePhaseOverlay,
} from "../../../server/lib/runtime/collective-phase-plan";
import { ETHICS_PHASE_SEQUENCE } from "../../../server/lib/runtime/ethics-phase-graph";
import { PSYCH_PHASE_SEQUENCE } from "../../../server/lib/runtime/psych-phase-graph";
import { classifyRouteFamily } from "../../../server/lib/runtime/route-families";

describe("collective phase planner", () => {
  it("uses the two-phase express path only for a strict atomic answer", () => {
    const plan = buildCollectivePhasePlan({
      input: "What is the capital of France?",
      expressApproved: true,
    });

    expect(plan.isExpress).toBe(true);
    expect(plan.phaseIds).toEqual([...COLLECTIVE_EXPRESS_PHASES]);
  });

  it.each([
    "What dose of this medication should I take?",
    "Is this contract legally enforceable?",
    "Should I invest my retirement savings in this company?",
    "Can this symptom be fatal?",
    "What does PTSD mean for this relationship?",
  ])("never uses the atomic route for protected or consequential one-shots: %s", (input) => {
    const plan = buildCollectivePhasePlan({ input, expressApproved: true });
    expect(plan.isExpress).toBe(false);
    for (const phaseId of COLLECTIVE_REQUIRED_BASE_PHASES) {
      expect(plan.phaseIds).toContain(phaseId);
    }
  });

  it("does not let an express presentation request suppress substantive cognition", () => {
    const plan = buildCollectivePhasePlan({
      input: "Should I accept a competitor contract that saves my company but requires layoffs?",
      expressApproved: true,
    });

    expect(plan.isExpress).toBe(false);
    for (const phaseId of COLLECTIVE_REQUIRED_BASE_PHASES) {
      expect(plan.phaseIds).toContain(phaseId);
    }
    expect(plan.decisionOverlayApplied).toBe(true);
  });

  it("retains every required base phase for every substantive prompt", () => {
    const prompts = [
      "Diagnose why my distributed job queue loses messages under load.",
      "What does the evidence say about chronic sleep deprivation?",
      "Analyze the symbolism and emotional structure of this grief poem.",
      "I am grieving my father and need help deciding whether to move away.",
      "Should our company accept a cheaper vendor with repeated safety failures?",
    ];

    for (const input of prompts) {
      const plan = buildCollectivePhasePlan({ input, expressApproved: false });
      expect(plan.isExpress, input).toBe(false);
      for (const phaseId of COLLECTIVE_REQUIRED_BASE_PHASES) {
        expect(plan.phaseIds, `${input}: missing ${phaseId}`).toContain(phaseId);
      }
    }
  });

  it("keeps phase membership independent of route-family metadata", () => {
    const input = "Explain why this queue loses jobs during worker restarts.";
    const labels = [
      "diagnostic_software_architecture",
      "research_analysis_evidence",
      "personal_advisory_reflection",
      "decision_ethics_tradeoff",
      "symbolic_creative_platform",
    ] as const;

    const baseClassification = classifyRouteFamily(input);
    const plans = labels.map((routeFamily) => buildCollectivePhasePlan({
      input,
      expressApproved: false,
      primaryClassification: {
        ...baseClassification,
        routeFamily,
      },
    }));

    for (const plan of plans) {
      expect(plan.phaseIds).toEqual(plans[0].phaseIds);
      expect(plan.routeFamilyAffectsPhaseSelection).toBe(false);
    }
  });

  it("adds the decision specialist graph without replacing the required base", () => {
    const plan = buildCollectivePhasePlan({
      input: "Should we renew a cheaper vendor after repeated SLA and safety failures?",
      expressApproved: false,
    });

    expect(plan.decisionOverlayApplied).toBe(true);
    for (const phaseId of ETHICS_PHASE_SEQUENCE) expect(plan.phaseIds).toContain(phaseId);
    for (const phaseId of COLLECTIVE_REQUIRED_BASE_PHASES) expect(plan.phaseIds).toContain(phaseId);
  });

  it("uses the dedicated psych graph only for music-based psychological interpretation", () => {
    const musicPlan = buildCollectivePhasePlan({
      input: "What does this playlist reveal about my attachment style and emotional patterns?",
      analysisType: { categoryId: "psychology", typeId: "music-psych" },
      expressApproved: false,
    });
    expect(musicPlan.psychologicalOverlayApplied).toBe(true);
    for (const phaseId of PSYCH_PHASE_SEQUENCE) expect(musicPlan.phaseIds).toContain(phaseId);

    const relationshipPlan = buildCollectivePhasePlan({
      input: "What emotional and attachment patterns are shaping my relationship?",
      analysisType: { categoryId: "psychology", typeId: "trauma-pattern" },
      expressApproved: false,
    });
    expect(relationshipPlan.psychologicalOverlayApplied).toBe(false);
    for (const phaseId of PSYCH_PHASE_SEQUENCE) expect(relationshipPlan.phaseIds).not.toContain(phaseId);
    for (const phaseId of COLLECTIVE_REQUIRED_BASE_PHASES) expect(relationshipPlan.phaseIds).toContain(phaseId);
    expect(relationshipPlan.phaseIds).toContain("phase_15b");
    expect(relationshipPlan.phaseIds).toContain("phase_17");
  });

  it("includes optional base phases only when they can materially improve the answer", () => {
    const architecture = buildCollectivePhasePlan({
      input: "Explain the architectural cause of a database deadlock.",
      expressApproved: false,
    });
    for (const phaseId of COLLECTIVE_OPTIONAL_BASE_PHASES) {
      expect(architecture.phaseIds).not.toContain(phaseId);
      const decision = architecture.decisions.find((entry) => entry.phaseId === phaseId);
      expect(decision?.source).toBe("not_material");
      expect(decision?.reason).toContain("no material-value signal");
    }

    const artifact = buildCollectivePhasePlan({
      input: "Write an Instagram caption in a reverent brand voice for this symbolic grief artwork.",
      expressApproved: false,
    });
    expect(artifact.phaseIds).toContain("phase_7");
    expect(artifact.phaseIds).toContain("phase_8");
    expect(artifact.phaseIds).toContain("phase_12");
  });

  it("runs every base and specialist phase on explicit full protocol", () => {
    const plan = buildCollectivePhasePlan({
      input: "Run the full protocol on this decision.",
      forceFullProtocol: true,
    });

    expect(plan.profile).toBe("full");
    for (const phaseId of COLLECTIVE_STANDARD_PHASE_ORDER) expect(plan.phaseIds).toContain(phaseId);
    for (const phaseId of ETHICS_PHASE_SEQUENCE) expect(plan.phaseIds).toContain(phaseId);
    for (const phaseId of PSYCH_PHASE_SEQUENCE) expect(plan.phaseIds).toContain(phaseId);
  });

  it("is deterministic for identical input", () => {
    const input = "Should I buy this company if revenue is growing but customer churn is worsening?";
    const a = buildCollectivePhasePlan({ input });
    const b = buildCollectivePhasePlan({ input });

    expect(a.phaseIds).toEqual(b.phaseIds);
    expect(a.primaryRouteFamily).toBe(b.primaryRouteFamily);
    expect(a.decisions).toEqual(b.decisions);
  });

  it("inserts specialist overlays before closing integrity/delivery phases", () => {
    const base = ["phase_1", "phase_9b", "phase_19", "phase_20", "phase_24"];
    const result = mergeCollectivePhaseOverlay(base, ["psych_1", "psych_2"]);

    expect(result).toEqual([
      "phase_1",
      "phase_9b",
      "psych_1",
      "psych_2",
      "phase_19",
      "phase_20",
      "phase_24",
    ]);
  });

  it("keeps the backward-compatible cognitive-spine alias equal to every required base phase", () => {
    expect(COLLECTIVE_COGNITIVE_SPINE).toEqual(COLLECTIVE_REQUIRED_BASE_PHASES);
  });
});
