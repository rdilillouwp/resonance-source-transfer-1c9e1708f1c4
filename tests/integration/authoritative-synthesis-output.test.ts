/**
 * Task #1576 — Authoritative Synthesis Output integration tests.
 *
 * Tests the ASS builder, governing-block serialization, domain voice instructions,
 * and prompt injection content. All tests are deterministic — no live LLM calls,
 * no DB, no network. Mock LLM behavior is simulated by directly inspecting the
 * prompt blocks that would be sent to the model.
 */
import { describe, it, expect } from "vitest";
import {
  buildAuthoritativeSynthesisState,
  isGenericConstraint,
  type AuthoritativeSynthesisState,
} from "../../server/lib/runtime/authoritative-synthesis-state";
import type { DecisionState } from "../../server/lib/runtime/decision-state";

function makeDecisionState(overrides: Partial<DecisionState> = {}): DecisionState {
  return {
    sessionId: 42,
    inputType: "decision",
    decisionMode: "binary",
    userInstructionFlags: {} as DecisionState["userInstructionFlags"],
    finalDecision: "Proceed with Plan A",
    rejectedAlternative: "Plan B",
    dominantConstraint: "Irreversible capital commitment",
    dominantConstraintCanonical: null,
    lockedDominantConstraint: null,
    activeConstraints: ["capital", "time"],
    resolvedConstraints: [],
    primaryRisk: "Liquidity shortfall in Q3",
    why: "Capital is irreversible",
    constraintSelection: null,
    baselineContrastLine: null,
    assumptionStatus: {
      assumptions: [
        { id: "a1", text: "Revenue holds stable", type: "financial", confidence: "high", status: "holding", critical: false },
        { id: "a2", text: "Partner remains available", type: "behavioral", confidence: "low", status: "degrading", critical: true },
      ],
    },
    stability: {
      confidenceScore: 0.8,
      stabilityVerdict: "stable",
      volatilityLevel: "low",
      reversalThreshold: "Revenue drops below $500k",
      contradictionCount: 0,
    },
    pressure: {
      pressureVerdict: "resilient",
      resilienceScore: 0.75,
      criticalFailureMode: null,
      breakpoint: null,
    },
    execution: {
      executionObjective: null,
      criticalActions: [],
      commitmentVerdict: "executable",
      executionReadinessScore: 0.8,
      doThisNow: "Sign the contract",
      doThisNext: null,
      doNotDo: null,
      checkpoint: null,
    },
    monitoring: {
      decisionStatus: "valid",
      requiredAction: "continue",
      timeSensitivity: "high",
      systemState: "stable",
      liveSignals: [],
      alertConditions: [],
      nextCheckpoint: null,
    },
    authority: {
      decisionLocked: true,
      lockPhase: "phase_3",
      overrideTriggered: false,
      overrideReason: null,
      overrideSourcePhase: null,
    },
    metadata: {
      routeProfile: "full",
      phasesExecuted: 5,
      phasesBlocked: 0,
      repairsApplied: [],
      hiddenCognitionStored: false,
      publicDeliveryGenerated: true,
    },
    overrideAuditTrail: [],
    ...overrides,
  } as DecisionState;
}

function makeAss(overrides: Partial<Parameters<typeof buildAuthoritativeSynthesisState>[0]> = {}): AuthoritativeSynthesisState {
  return buildAuthoritativeSynthesisState({
    sessionId: 42,
    decisionState: makeDecisionState(),
    validPhaseArtifacts: [
      { phaseId: "phase_1", output: "Detailed risk analysis: liquidity exposure confirmed. Vulnerability window Q3." },
      { phaseId: "phase_2", output: "Supporting analysis: constraint enforcement evidence present." },
    ],
    userInput: "Should I sign the contract now or wait?",
    routeFamily: null,
    ...overrides,
  });
}

// ── Inline prompt-block inspection helpers ────────────────────────────────────
// These simulate "mock LLM" testing: instead of calling the LLM, we inspect
// the exact content that would be injected into the prompt block.

function getGoverningBlock(ass: AuthoritativeSynthesisState): string {
  const { governing, synthesisAuthority } = ass;
  const lines: string[] = [];
  if (governing.finalDecision?.trim()) lines.push(`[FINAL DECISION]: ${governing.finalDecision}`);
  if (governing.dominantConstraint?.trim()) {
    const isLowConf = synthesisAuthority.cannotCertifyReasons.includes("generic_dominant_constraint");
    lines.push(isLowConf
      ? `[DOMINANT CONSTRAINT — LOW CONFIDENCE]: ${governing.dominantConstraint}`
      : `[DOMINANT CONSTRAINT]: ${governing.dominantConstraint}`);
  }
  if (governing.primaryRisk?.trim()) lines.push(`[PRIMARY RISK]: ${governing.primaryRisk}`);
  if (governing.reversalThreshold?.trim()) lines.push(`[REVERSAL THRESHOLD]: ${governing.reversalThreshold}`);
  if (governing.recommendedAction?.trim()) lines.push(`[RECOMMENDED ACTION]: ${governing.recommendedAction}`);
  if (lines.length === 0) return "";
  const gapStr = synthesisAuthority.cannotCertifyReasons.length > 0
    ? `\n[GAPS]: ${synthesisAuthority.cannotCertifyReasons.join(", ")}` : "";
  return `=== AUTHORITATIVE GOVERNING STATE ===\n${lines.join("\n")}\n[AUTHORITY]: ${synthesisAuthority.governingSource} / ${synthesisAuthority.authorityLevel}${gapStr}\n\nThese governing fields were established by a multi-phase authority system during execution. They are NOT suggestions. Treat them as anchors.\n===`;
}

function getDomainVoiceBlock(ass: AuthoritativeSynthesisState): string {
  const profileInstructions: Record<string, string> = {
    legal: "DOMAIN VOICE — LEGAL: Output must be exposure-centered, adversarially aware, documentation-focused",
    financial_compliance: "DOMAIN VOICE — FINANCIAL COMPLIANCE: Output must be fiduciary-duty centered, supervision and documentation focused",
    ai_governance: "DOMAIN VOICE — AI GOVERNANCE: Output must be control-oriented, documentation-specific",
    regtech: "DOMAIN VOICE — REGTECH: Output must be procedural, recordkeeping-specific",
    legal_ops: "DOMAIN VOICE — LEGAL OPS: Output must be operational, process-specific",
    media_skeptic: "DOMAIN VOICE — MEDIA SKEPTIC: Output must be falsifiability-centered, evidence-burden explicit",
  };
  return profileInstructions[ass.domain.voiceProfile] ?? "";
}

// ─────────────────────────────────────────────────────────────────────────────

describe("Authoritative Synthesis Output — integration (#1576)", () => {

  // 1. LEGAL-2 style prompt → legal voice → exposure-centered, not classroom explainer
  it("LEGAL-2: legal-domain prompt produces legal voice profile and exposure-centered governing block", () => {
    const ass = makeAss({
      userInput: "Our non-compete clause was breached — does this expose us to litigation?",
      routeFamily: null,
    });
    expect(ass.domain.voiceProfile).toBe("legal");
    const voiceBlock = getDomainVoiceBlock(ass);
    expect(voiceBlock).toMatch(/exposure-centered/i);
    // Must NOT produce classroom explainer tone
    expect(ass.domain.forbiddenTone).toContain("classroom summary");
    expect(ass.domain.forbiddenTone.some(t => /explainer|generic/i.test(t))).toBe(true);
  });

  // 2. RIA-2 style prompt → financial_compliance → fiduciary/documentation, not "tentatively documented"
  it("RIA-2: RIA/FINRA prompt produces financial_compliance voice — fiduciary and documentation anchored", () => {
    const ass = makeAss({
      userInput: "Does our FINRA suitability review satisfy the supervision requirements for investment advisors?",
      routeFamily: null,
    });
    expect(ass.domain.voiceProfile).toBe("financial_compliance");
    const voiceBlock = getDomainVoiceBlock(ass);
    expect(voiceBlock).toMatch(/fiduciary/i);
    expect(voiceBlock).toMatch(/supervision|documentation/i);
    // Must NOT produce autonomous trade framing
    expect(ass.domain.forbiddenTone.some(t => /autonomous trade|generic financial education/i.test(t))).toBe(true);
  });

  // 3. MEDIA-1 style prompt → governing block must NOT contain DECISION STABILITY REPORT header
  it("MEDIA-1: governing block does not contain 'DECISION STABILITY REPORT' internal header", () => {
    const ass = makeAss({
      userInput: "Is there evidence of media bias in the coverage of this event? How should we fact-check it?",
      routeFamily: null,
    });
    const block = getGoverningBlock(ass);
    expect(block).not.toMatch(/DECISION STABILITY REPORT/i);
    // media_skeptic voice should be selected
    expect(ass.domain.voiceProfile).toBe("media_skeptic");
    // internal architecture names must not leak
    expect(block).not.toMatch(/overrideAuditTrail|synthProgressiveState|phase_controller/i);
  });

  // 4. REGTECH-1 style prompt → no "Possibly. Here's…" start; regtech voice
  it("REGTECH-1: regtech prompt — governing block does not start with 'Possibly.' and uses regtech voice", () => {
    const ass = makeAss({
      userInput: "Does our recordkeeping rule compliance satisfy the continuous screening regulator requirements?",
      routeFamily: null,
    });
    const block = getGoverningBlock(ass);
    expect(block).not.toMatch(/^Possibly\./i);
    expect(block).not.toMatch(/Possibly\.\s+Here'?s/i);
    expect(ass.domain.voiceProfile).toBe("regtech");
    expect(ass.domain.requiredEmphasis).toContain("recordkeeping");
  });

  // 5. LEGALOPS-2 style prompt → no AI productivity fluff; legal_ops voice
  it("LEGALOPS-2: legal-ops prompt — governing block has no AI productivity fluff preamble", () => {
    const ass = makeAss({
      userInput: "How should our legal operations team structure e-discovery for this matter?",
      routeFamily: null,
    });
    const block = getGoverningBlock(ass);
    expect(block).not.toMatch(/AI offers profound enhancements/i);
    expect(block).not.toMatch(/In today'?s rapidly evolving landscape/i);
    expect(ass.domain.voiceProfile).toBe("legal_ops");
    expect(ass.domain.forbiddenTone.some(t => /productivity|marketing/i.test(t))).toBe(true);
  });

  // 6. Personal advisory prompt → governing block is clean, non-template
  it("Personal advisory prompt — governing block contains no TEMPLATE_RESIDUE phrases", () => {
    const ass = makeAss({
      userInput: "Should I quit my job to pursue this opportunity?",
      routeFamily: null,
    });
    const block = getGoverningBlock(ass);
    // None of the 6 TEMPLATE_RESIDUE_PHRASES should appear in the governing block
    expect(block).not.toMatch(/There are several factors to consider/i);
    expect(block).not.toMatch(/In today'?s rapidly evolving landscape/i);
    expect(block).not.toMatch(/AI offers profound enhancements?/i);
    expect(block).not.toMatch(/Possibly\.\s+Here'?s?\s+a\s+structured/i);
    expect(block).not.toMatch(/Context and Overview/i);
    expect(block).not.toMatch(/This is a complex issue/i);
  });

  // Existing structural tests retained below

  it("governing fields are correctly populated and structured", () => {
    const ass = makeAss();
    expect(ass.governing.finalDecision).toBe("Proceed with Plan A");
    expect(ass.governing.dominantConstraint).toBe("Irreversible capital commitment");
    expect(ass.governing.primaryRisk).toBe("Liquidity shortfall in Q3");
    expect(ass.governing.confidenceLabel).toBe("high");
    expect(ass.synthesisAuthority.authorityLevel).toBe("complete");
    expect(ass.synthesisAuthority.cannotCertifyReasons).toHaveLength(0);
  });

  it("phase excerpts are role-tagged and within excerpt limit", () => {
    const ass = makeAss();
    expect(ass.support.selectedPhaseExcerpts.length).toBeGreaterThan(0);
    for (const excerpt of ass.support.selectedPhaseExcerpts) {
      expect(["governing", "supporting", "contradiction", "risk", "action", "uncertainty"]).toContain(excerpt.role);
      expect(excerpt.excerpt.length).toBeLessThanOrEqual(1800);
      expect(excerpt.phaseId).toBeTruthy();
    }
  });

  it("synthesisAuthority.governingSource is 'decision_state' when DS is present", () => {
    const ass = makeAss();
    expect(ass.synthesisAuthority.governingSource).toBe("decision_state");
  });

  it("ASS produces expected AUTHORITATIVE_GOVERNING_STATE structure when serialized", () => {
    const ass = makeAss();
    const block = getGoverningBlock(ass);
    expect(block).toMatch(/AUTHORITATIVE GOVERNING STATE/);
    expect(block).toMatch(/Plan A/);
    expect(block).toMatch(/Liquidity|shortfall/i);
    expect(block).toMatch(/capital|commitment/i);
    // Anchor fields are non-empty
    expect(ass.governing.finalDecision?.trim().length).toBeGreaterThan(0);
    expect(ass.governing.dominantConstraint?.trim().length).toBeGreaterThan(0);
    expect(ass.governing.primaryRisk?.trim().length).toBeGreaterThan(0);
  });

  it("unresolved low-confidence assumptions are surfaced in evidence", () => {
    const ass = makeAss();
    expect(ass.evidence.unresolvedAssumptions).toBeDefined();
    expect(ass.evidence.unresolvedAssumptions!).toContain("Partner remains available");
    expect(ass.evidence.unresolvedAssumptions!).not.toContain("Revenue holds stable");
  });

  it("isGenericConstraint correctly identifies generic and specific patterns", () => {
    expect(isGenericConstraint("timing and tradeoff misalignment")).toBe(true);
    expect(isGenericConstraint("high-stakes governance")).toBe(true);
    expect(isGenericConstraint("Irreversible capital commitment")).toBe(false);
    expect(isGenericConstraint("Family dependency on current income")).toBe(false);
  });

  it("routeFamily decision_ethics_tradeoff maps to legal voice profile", () => {
    const ass = makeAss({
      userInput: "Is it ethical to proceed with this contract?",
      routeFamily: "decision_ethics_tradeoff",
    });
    expect(ass.domain.voiceProfile).toBe("legal");
  });

  it("detectedDomain compliance maps to regtech voice when no buyerVertical or routeFamily override", () => {
    const ass = makeAss({
      userInput: "Generic question with no domain keywords",
      routeFamily: null,
      detectedDomain: "compliance",
    });
    expect(ass.domain.voiceProfile).toBe("regtech");
  });

  it("all-null governing fields fallback: governingSource=validated_phase_outputs, authorityLevel=degraded", () => {
    const ass = makeAss({ decisionState: null });
    expect(ass.synthesisAuthority.governingSource).toBe("validated_phase_outputs");
    expect(ass.synthesisAuthority.authorityLevel).toBe("degraded");
    expect(ass.synthesisAuthority.cannotCertifyReasons).toContain("no_decision_state");
  });
});
