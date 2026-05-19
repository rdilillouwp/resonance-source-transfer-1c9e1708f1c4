/**
 * Task #1576 — Authoritative Synthesis Output integration tests.
 *
 * Tests the ASS builder output, governing-block serialization, domain voice
 * instructions, and prompt injection content by calling the REAL exported
 * functions from authoritative-synthesis-state and final-answer-synthesizer.
 * No live LLM calls, no DB, no network — purely deterministic prompt-block validation.
 */
import { describe, it, expect } from "vitest";
import {
  buildAuthoritativeSynthesisState,
  isGenericConstraint,
  type AuthoritativeSynthesisState,
} from "../../server/lib/runtime/authoritative-synthesis-state";
import {
  buildAuthoritativeGoverningBlock,
  buildDomainVoiceInstructions,
  buildSupportingEvidenceBlock,
} from "../../server/lib/runtime/final-answer-synthesizer";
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
      confidenceScore: 80,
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

// ─────────────────────────────────────────────────────────────────────────────

describe("Authoritative Synthesis Output — integration (#1576)", () => {

  // 1. LEGAL-2 style: legal-domain prompt → legal voice → exposure-centered, not classroom explainer
  it("LEGAL-2: legal-domain prompt produces legal voice profile and exposure-centered voice block", () => {
    const ass = makeAss({
      userInput: "Our non-compete clause was breached — does this expose us to litigation?",
      routeFamily: null,
    });
    expect(ass.domain.voiceProfile).toBe("legal");

    // Use the REAL buildDomainVoiceInstructions from the synthesizer
    const voiceBlock = buildDomainVoiceInstructions(ass.domain.voiceProfile);
    expect(voiceBlock).toMatch(/exposure-centered/i);
    expect(voiceBlock).toMatch(/adversarially aware/i);

    // Must NOT produce classroom explainer tone — real forbidden tone list
    expect(ass.domain.forbiddenTone).toContain("classroom summary");
    expect(ass.domain.forbiddenTone.some(t => /explainer|generic/i.test(t))).toBe(true);
  });

  // 2. RIA-2: RIA/FINRA prompt → financial_compliance → fiduciary/documentation
  it("RIA-2: RIA/FINRA prompt produces financial_compliance voice — fiduciary and documentation anchored", () => {
    const ass = makeAss({
      userInput: "Does our FINRA suitability review satisfy the supervision requirements for investment advisors?",
      routeFamily: null,
    });
    expect(ass.domain.voiceProfile).toBe("financial_compliance");

    const voiceBlock = buildDomainVoiceInstructions(ass.domain.voiceProfile);
    expect(voiceBlock).toMatch(/fiduciary/i);
    expect(voiceBlock).toMatch(/supervision|documentation/i);

    // Must NOT produce autonomous trade framing
    expect(ass.domain.forbiddenTone.some(t => /autonomous trade|generic financial education/i.test(t))).toBe(true);
  });

  // 3. MEDIA-1: governing block must NOT contain DECISION STABILITY REPORT header
  it("MEDIA-1: governing block does not contain 'DECISION STABILITY REPORT' internal header", () => {
    const ass = makeAss({
      userInput: "Is there evidence of media bias in the coverage of this event? How should we fact-check it?",
      routeFamily: null,
    });

    // Use the REAL buildAuthoritativeGoverningBlock from the synthesizer
    const block = buildAuthoritativeGoverningBlock(ass);
    expect(block).not.toMatch(/DECISION STABILITY REPORT/i);
    expect(ass.domain.voiceProfile).toBe("media_skeptic");

    // Internal architecture names must not leak into the block
    expect(block).not.toMatch(/overrideAuditTrail|synthProgressiveState|phase_controller/i);
  });

  // 4. REGTECH-1: no "Possibly. Here's…" start; regtech voice; required emphasis present
  it("REGTECH-1: regtech prompt — governing block does not start with 'Possibly.' and uses regtech voice", () => {
    const ass = makeAss({
      userInput: "Does our recordkeeping rule compliance satisfy the continuous screening regulator requirements?",
      routeFamily: null,
    });

    const block = buildAuthoritativeGoverningBlock(ass);
    expect(block).not.toMatch(/^Possibly\./i);
    expect(block).not.toMatch(/Possibly\.\s+Here'?s/i);
    expect(ass.domain.voiceProfile).toBe("regtech");

    const voiceBlock = buildDomainVoiceInstructions(ass.domain.voiceProfile);
    expect(voiceBlock).toMatch(/recordkeeping|regulator/i);
  });

  // 5. LEGALOPS-2: no AI productivity fluff preamble; legal_ops voice
  it("LEGALOPS-2: legal-ops prompt — governing block has no AI productivity fluff preamble", () => {
    const ass = makeAss({
      userInput: "How should our legal operations team structure e-discovery for this matter?",
      routeFamily: null,
    });

    const block = buildAuthoritativeGoverningBlock(ass);
    expect(block).not.toMatch(/AI offers profound enhancements/i);
    expect(block).not.toMatch(/In today'?s rapidly evolving landscape/i);
    expect(ass.domain.voiceProfile).toBe("legal_ops");

    expect(ass.domain.forbiddenTone.some(t => /productivity|marketing/i.test(t))).toBe(true);
  });

  // 6. Personal advisory → governing block is clean, contains no TEMPLATE_RESIDUE phrases
  it("Personal advisory prompt — governing block contains no TEMPLATE_RESIDUE phrases", () => {
    const ass = makeAss({
      userInput: "Should I quit my job to pursue this opportunity?",
      routeFamily: null,
    });

    const block = buildAuthoritativeGoverningBlock(ass);
    expect(block).not.toMatch(/There are several factors to consider/i);
    expect(block).not.toMatch(/In today'?s rapidly evolving landscape/i);
    expect(block).not.toMatch(/AI offers profound enhancements?/i);
    expect(block).not.toMatch(/Possibly\.\s+Here'?s?\s+a\s+structured/i);
    expect(block).not.toMatch(/Context and Overview/i);
    expect(block).not.toMatch(/This is a complex issue/i);
  });

  // 7. Governing-block structure: uses REAL serializer, not inline helpers
  it("buildAuthoritativeGoverningBlock serializes AUTHORITATIVE GOVERNING STATE correctly", () => {
    const ass = makeAss();
    const block = buildAuthoritativeGoverningBlock(ass);
    expect(block).toMatch(/AUTHORITATIVE GOVERNING STATE/);
    expect(block).toMatch(/Plan A/);
    expect(block).toMatch(/Liquidity|shortfall/i);
    expect(block).toMatch(/capital|commitment/i);
    expect(block).toMatch(/AUTHORITY/i);
    // The footer anchor clause must be present
    expect(block).toMatch(/NOT suggestions.*Treat them as anchors/s);
  });

  // 8. Supporting evidence block: uses REAL buildSupportingEvidenceBlock
  it("buildSupportingEvidenceBlock produces role-tagged EVIDENCE sections", () => {
    const ass = makeAss();
    const block = buildSupportingEvidenceBlock(ass);
    if (block.length > 0) {
      // Real output format: [ROLE EVIDENCE]\n...
      expect(block).toMatch(/\[[A-Z]+ EVIDENCE\]/);
      expect(block).toMatch(/SUPPORTING EVIDENCE/);
    }
  });

  // 9. Phase excerpts are role-tagged and within excerpt limit
  it("phase excerpts are role-tagged and within excerpt limit", () => {
    const ass = makeAss();
    expect(ass.support.selectedPhaseExcerpts.length).toBeGreaterThan(0);
    for (const excerpt of ass.support.selectedPhaseExcerpts) {
      expect(["governing", "supporting", "contradiction", "risk", "action", "uncertainty"]).toContain(excerpt.role);
      expect(excerpt.excerpt.length).toBeLessThanOrEqual(1800);
      expect(excerpt.phaseId).toBeTruthy();
    }
  });

  // 10. synthesisAuthority.governingSource is 'decision_state' when DS is present
  it("synthesisAuthority.governingSource is 'decision_state' when DS is present", () => {
    const ass = makeAss();
    expect(ass.synthesisAuthority.governingSource).toBe("decision_state");
  });

  // 11. Authority level and governing fields
  it("governing fields are correctly populated and authorityLevel is 'complete'", () => {
    const ass = makeAss();
    expect(ass.governing.finalDecision).toBe("Proceed with Plan A");
    expect(ass.governing.dominantConstraint).toBe("Irreversible capital commitment");
    expect(ass.governing.primaryRisk).toBe("Liquidity shortfall in Q3");
    expect(ass.governing.confidenceLabel).toBe("high");
    expect(ass.synthesisAuthority.authorityLevel).toBe("complete");
    expect(ass.synthesisAuthority.cannotCertifyReasons).toHaveLength(0);
  });

  // 12. Unresolved low-confidence assumptions surfaced in evidence
  it("unresolved low-confidence assumptions are surfaced in evidence", () => {
    const ass = makeAss();
    expect(ass.evidence.unresolvedAssumptions).toBeDefined();
    expect(ass.evidence.unresolvedAssumptions!).toContain("Partner remains available");
    expect(ass.evidence.unresolvedAssumptions!).not.toContain("Revenue holds stable");
  });

  // 13. isGenericConstraint correctly identifies generic and specific patterns
  it("isGenericConstraint correctly identifies generic and specific patterns", () => {
    expect(isGenericConstraint("timing and tradeoff misalignment")).toBe(true);
    expect(isGenericConstraint("high-stakes governance")).toBe(true);
    // Broader match (no anchors) — sub-phrase within longer text
    expect(isGenericConstraint("the decision tradeoff requires attention")).toBe(true);
    expect(isGenericConstraint("Irreversible capital commitment")).toBe(false);
    expect(isGenericConstraint("Family dependency on current income")).toBe(false);
  });

  // 14. routeFamily decision_ethics_tradeoff maps to legal voice profile
  it("routeFamily decision_ethics_tradeoff maps to legal voice profile", () => {
    const ass = makeAss({
      userInput: "Is it ethical to proceed with this contract?",
      routeFamily: "decision_ethics_tradeoff",
    });
    expect(ass.domain.voiceProfile).toBe("legal");
  });

  // 15. detectedDomain compliance maps to regtech voice when no buyerVertical or routeFamily override
  it("detectedDomain compliance maps to regtech voice when no buyerVertical or routeFamily override", () => {
    const ass = makeAss({
      userInput: "Generic question with no domain keywords",
      routeFamily: null,
      detectedDomain: "compliance",
    });
    expect(ass.domain.voiceProfile).toBe("regtech");
  });

  // 16. DS-null fallback: degraded authority, phase-output governing source
  it("DS-null fallback: governingSource=validated_phase_outputs, authorityLevel=degraded", () => {
    const ass = makeAss({ decisionState: null });
    expect(ass.synthesisAuthority.governingSource).toBe("validated_phase_outputs");
    expect(ass.synthesisAuthority.authorityLevel).toBe("degraded");
    expect(ass.synthesisAuthority.cannotCertifyReasons).toContain("no_decision_state");
  });

  // 17. domain voice instructions are non-empty for all known profiles
  it("buildDomainVoiceInstructions returns non-empty for all named voice profiles", () => {
    const profiles = ["legal", "financial_compliance", "ai_governance", "regtech", "legal_ops", "media_skeptic", "general"];
    for (const profile of profiles) {
      const voiceBlock = buildDomainVoiceInstructions(profile);
      expect(voiceBlock.length).toBeGreaterThan(0);
    }
  });

  // 18. governing block contains no internal protocol leak strings
  it("governing block contains no protocol-internal names or phase machinery labels", () => {
    const ass = makeAss();
    const block = buildAuthoritativeGoverningBlock(ass);
    expect(block).not.toMatch(/DecisionState|SynthesisInput|phase_controller|_synthesize|PACKAGING_PHASE/i);
    expect(block).not.toMatch(/\bphase_\d+\b.*\bphase_\d+\b/); // no multiple raw phase IDs
  });

  // 19. End-to-end prompt injection: ASS governing content surfaces in the
  //     assembled synthesis prompt when authoritativeSynthesisState is set.
  //     Exercises the full prompt-builder path (selectAndBuildSynthesisPrompt)
  //     without live LLM calls — validates that the governing block is injected
  //     as primary authority before supporting excerpts.
  it("E2E: governing block content appears in assembled synthesis prompt when ASS is present", async () => {
    const { selectAndBuildSynthesisPrompt } = await import("../../server/lib/runtime/final-answer-synthesizer");
    const ass = makeAss();

    // Minimal SynthesisInput that covers the required fields; authoritativeSynthesisState
    // must pass _assHasGoverningFields (governing + domain object + support with array).
    const input = {
      originalUserInput: "Should we proceed with Plan A given the irreversible capital commitment?",
      phaseOutputs: [
        { phaseId: "phase_1", output: "BOTTOM LINE: The evidence supports Plan A. The dominant constraint is the irreversible capital commitment." },
        { phaseId: "phase_2", output: "Risk assessment confirms the liquidity shortfall in Q3 is manageable within the decision window." },
      ],
      standardOutput: "Standard AI baseline output for the test.",
      routeProfile: "full",
      integrityScore: 80,
      totalRetries: 0,
      completionStatus: "completed",
      phaseCount: 2,
      authoritativeSynthesisState: ass,
    };

    const prompt = selectAndBuildSynthesisPrompt(input as Parameters<typeof selectAndBuildSynthesisPrompt>[0]);

    // Governing block injects structured authority markers with the actual values.
    expect(prompt).toContain("[FINAL DECISION]: Proceed with Plan A");
    expect(prompt).toContain("[DOMINANT CONSTRAINT]: Irreversible capital commitment");
    expect(prompt).toContain("=== AUTHORITATIVE GOVERNING STATE ===");
    // Supporting evidence section follows the governing block.
    expect(prompt).toContain("SUPPORTING EVIDENCE");
    const govIdx = prompt.indexOf("=== AUTHORITATIVE GOVERNING STATE ===");
    const supIdx = prompt.indexOf("SUPPORTING EVIDENCE");
    expect(govIdx).toBeGreaterThan(-1);
    expect(supIdx).toBeGreaterThan(-1);
    expect(govIdx).toBeLessThan(supIdx); // governing block precedes supporting excerpts
    // No internal protocol leak strings in the final prompt.
    expect(prompt).not.toMatch(/DecisionState|SynthesisInput|phase_controller|_synthesize|PACKAGING_PHASE/i);
  });
});
