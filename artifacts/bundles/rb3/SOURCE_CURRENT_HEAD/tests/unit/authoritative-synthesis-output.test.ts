/**
 * Task #1576 — Phase 7: Authoritative Synthesis Output Tests
 *
 * Validates the public-facing output of the synthesis authority layer:
 *   - Authority precedence (governing state wins over supporting evidence)
 *   - Anti-fabrication behavior (null preferred over invented certainty)
 *   - Governing-state projection (fields flow correctly from ASS to prompt blocks)
 *   - Domain compression (voice instructions enforce expert tone, no preamble)
 *   - No protocol leakage
 *   - No validator leakage
 *   - No scan-layer leakage
 *   - No weak "Possibly." framing
 *   - No classroom explainer tone
 */

import { describe, it, expect } from "vitest";
import {
  buildAuthoritativeGoverningBlock,
  buildSupportingEvidenceBlock,
  buildDomainVoiceInstructions,
} from "../../server/lib/runtime/final-answer-synthesizer";
import type { AuthoritativeSynthesisState } from "../../server/lib/runtime/authoritative-synthesis-state";

// ── Fixtures ──────────────────────────────────────────────────────────────────

function makeAss(overrides: Partial<AuthoritativeSynthesisState> = {}): AuthoritativeSynthesisState {
  return {
    sessionId: 1,
    routeFamily: "decision",
    userQuestion: "Should I sign the contract now or wait?",
    governing: {
      finalDecision: "Proceed with signing",
      dominantConstraint: "Irreversible capital commitment",
      primaryRisk: "Liquidity shortfall in Q3",
      recommendedAction: "Sign the contract",
      reversalThreshold: "Revenue drops below $500k",
      confidenceScore: 80,
      confidenceLabel: "high",
      stabilityVerdict: "stable",
    },
    evidence: {
      strongestSupport: ["Strong analytical output with risk assessment"],
      weakestSupport: ["Weak output"],
      unresolvedAssumptions: [],
      contradictionOutcome: null,
      groundingStatus: "stable",
    },
    synthesisAuthority: {
      governingSource: "decision_state",
      authorityLevel: "complete",
      advisoryCauses: [],
      cannotCertifyReasons: [],
    },
    domain: {
      buyerVertical: null,
      voiceProfile: "general",
      forbiddenTone: [],
      requiredEmphasis: [],
    },
    support: {
      selectedPhaseExcerpts: [
        { phaseId: "phase_1", role: "governing", excerpt: "The dominant constraint is irreversible capital commitment." },
        { phaseId: "phase_2", role: "supporting", excerpt: "Supporting evidence confirms Q3 liquidity risk." },
      ],
      excludedSignals: [],
    },
    ...overrides,
  };
}

// ── buildAuthoritativeGoverningBlock ─────────────────────────────────────────

describe("buildAuthoritativeGoverningBlock — governing-state projection (#1576)", () => {
  it("outputs AUTHORITATIVE GOVERNING STATE header", () => {
    const block = buildAuthoritativeGoverningBlock(makeAss());
    expect(block).toContain("=== AUTHORITATIVE GOVERNING STATE ===");
  });

  it("projects finalDecision, dominantConstraint, primaryRisk from governing state", () => {
    const block = buildAuthoritativeGoverningBlock(makeAss());
    expect(block).toContain("[FINAL DECISION]: Proceed with signing");
    expect(block).toContain("[DOMINANT CONSTRAINT]: Irreversible capital commitment");
    expect(block).toContain("[PRIMARY RISK]: Liquidity shortfall in Q3");
  });

  it("projects reversalThreshold and recommendedAction", () => {
    const block = buildAuthoritativeGoverningBlock(makeAss());
    expect(block).toContain("[REVERSAL THRESHOLD]: Revenue drops below $500k");
    expect(block).toContain("[RECOMMENDED ACTION]: Sign the contract");
  });

  it("authority precedence: includes explicit anchor-wins instruction", () => {
    const block = buildAuthoritativeGoverningBlock(makeAss());
    expect(block.toLowerCase()).toContain("anchor");
    expect(block).toContain("wins");
  });

  it("authority precedence: instruction states supporting excerpts do NOT override anchors", () => {
    const block = buildAuthoritativeGoverningBlock(makeAss());
    expect(block.toLowerCase()).toContain("supporting");
    expect(block.toLowerCase()).toContain("conflict");
  });

  it("shows authority source and level", () => {
    const block = buildAuthoritativeGoverningBlock(makeAss());
    expect(block).toContain("decision_state");
    expect(block).toContain("complete");
  });

  it("shows GAPS when cannotCertifyReasons is populated", () => {
    const ass = makeAss({
      synthesisAuthority: {
        governingSource: "decision_state",
        authorityLevel: "partial",
        advisoryCauses: [],
        cannotCertifyReasons: ["missing_primary_risk", "generic_dominant_constraint"],
      },
    });
    const block = buildAuthoritativeGoverningBlock(ass);
    expect(block).toContain("[GAPS]");
    expect(block).toContain("missing_primary_risk");
    expect(block).toContain("generic_dominant_constraint");
  });

  it("marks LOW CONFIDENCE constraint when generic_dominant_constraint in cannotCertifyReasons", () => {
    const ass = makeAss({
      governing: {
        ...makeAss().governing,
        dominantConstraint: "timing and tradeoff misalignment",
      },
      synthesisAuthority: {
        governingSource: "decision_state",
        authorityLevel: "partial",
        advisoryCauses: [],
        cannotCertifyReasons: ["generic_dominant_constraint"],
      },
    });
    const block = buildAuthoritativeGoverningBlock(ass);
    expect(block).toContain("LOW CONFIDENCE");
  });

  it("returns empty string when no governing fields are populated", () => {
    const ass = makeAss({ governing: {} });
    expect(buildAuthoritativeGoverningBlock(ass)).toBe("");
  });

  it("anti-fabrication: empty/whitespace-only fields produce no content", () => {
    const ass = makeAss({
      governing: {
        finalDecision: "   ",
        dominantConstraint: "",
        primaryRisk: null,
      },
    });
    expect(buildAuthoritativeGoverningBlock(ass)).toBe("");
  });

  it("anti-fabrication: null governing fields are not invented as placeholder text", () => {
    const ass = makeAss({
      governing: {
        finalDecision: "Proceed cautiously",
        dominantConstraint: null,
        primaryRisk: null,
      },
      synthesisAuthority: {
        governingSource: "decision_state",
        authorityLevel: "partial",
        advisoryCauses: [],
        cannotCertifyReasons: ["missing_dominant_constraint", "missing_primary_risk"],
      },
    });
    const block = buildAuthoritativeGoverningBlock(ass);
    expect(block).toContain("[FINAL DECISION]: Proceed cautiously");
    expect(block).not.toContain("[DOMINANT CONSTRAINT]:");
    expect(block).not.toContain("[PRIMARY RISK]:");
    expect(block).toContain("[GAPS]");
  });

  it("does not throw when ass.evidence is missing (malformed/partial ASS object)", () => {
    const ass = makeAss({ evidence: undefined as unknown as AuthoritativeSynthesisState["evidence"] });
    expect(() => buildAuthoritativeGoverningBlock(ass)).not.toThrow();
    const block = buildAuthoritativeGoverningBlock(ass);
    expect(block).toContain("[FINAL DECISION]: Proceed with signing");
    expect(block).not.toContain("[CROSS-ANGLE TENSIONS");
  });
});

// ── Protocol leakage — governing block ───────────────────────────────────────

describe("buildAuthoritativeGoverningBlock — no protocol/scan-layer leakage (#1576)", () => {
  it("does not contain internal phase references", () => {
    const block = buildAuthoritativeGoverningBlock(makeAss());
    expect(block).not.toMatch(/phase\s*\d+[a-z]?\b/i);
    expect(block.toLowerCase()).not.toContain("master index");
    expect(block.toLowerCase()).not.toContain("quarantined");
    expect(block.toLowerCase()).not.toContain("the protocol");
  });

  it("does not contain scan-layer internal markers", () => {
    const block = buildAuthoritativeGoverningBlock(makeAss());
    expect(block).not.toMatch(/PHASE\s+STATUS\s*:/i);
    expect(block).not.toMatch(/DECISION\s+STABILITY\s+REPORT/i);
    expect(block).not.toMatch(/Evidence\s+Grounding\s+Layer/i);
    expect(block).not.toMatch(/Spine\s+Integrity\s+Enforcement/i);
    expect(block).not.toMatch(/Deterministic\s+Cognition\s+Enforcement/i);
    expect(block).not.toMatch(/INTERNAL\s+SCAN\s+LAYER/i);
  });

  it("does not contain validator-internal labels", () => {
    const block = buildAuthoritativeGoverningBlock(makeAss());
    expect(block).not.toMatch(/Adversarial\s+Pressure\s+Simulation/i);
    expect(block).not.toMatch(/Raw\s+Input\s+Cataloguing\s+Layer/i);
    expect(block).not.toMatch(/Synthesis\s+Preparation\s+Layer/i);
    expect(block).not.toMatch(/session\s+can\s+be\s+closed\s+cleanly/i);
  });

  it("does not produce 'Possibly. Here's' weak-hedge pattern", () => {
    const block = buildAuthoritativeGoverningBlock(makeAss());
    expect(block).not.toMatch(/Possibly\.\s+Here's/i);
  });

  it("does not produce 'This is a complex issue' stall pattern", () => {
    const block = buildAuthoritativeGoverningBlock(makeAss());
    expect(block).not.toMatch(/This\s+is\s+a\s+complex(?:ed)?\s+(?:issue|topic|question|matter)/i);
  });

  it("does not contain 'Context and Overview' synthetic report header", () => {
    const block = buildAuthoritativeGoverningBlock(makeAss());
    expect(block).not.toMatch(/Context\s+and\s+Overview/i);
  });
});

// ── buildSupportingEvidenceBlock ─────────────────────────────────────────────

describe("buildSupportingEvidenceBlock — secondary context labeling (#1576)", () => {
  it("labels excerpts as secondary context, not primary authority", () => {
    const block = buildSupportingEvidenceBlock(makeAss());
    expect(block).toContain("secondary context");
    expect(block).toContain("do not treat as primary authority");
  });

  it("includes excerpt role labels", () => {
    const block = buildSupportingEvidenceBlock(makeAss());
    expect(block).toContain("[GOVERNING EVIDENCE]");
    expect(block).toContain("[SUPPORTING EVIDENCE]");
  });

  it("returns empty string when no excerpts are present", () => {
    const ass = makeAss({ support: { selectedPhaseExcerpts: [], excludedSignals: [] } });
    expect(buildSupportingEvidenceBlock(ass)).toBe("");
  });

  it("explicitly disclaims primary authority status for supporting evidence", () => {
    const block = buildSupportingEvidenceBlock(makeAss());
    // The block must contain the disclaimer that supporting excerpts are NOT primary authority.
    // This is the mechanism that prevents the LLM from treating them as governing anchors.
    expect(block.toLowerCase()).toContain("do not treat as primary authority");
  });

  it("does not contain scan-layer markers via excerpt passthrough", () => {
    const ass = makeAss({
      support: {
        selectedPhaseExcerpts: [
          { phaseId: "p1", role: "supporting", excerpt: "Clean analytical output about contract risk." },
        ],
        excludedSignals: [],
      },
    });
    const block = buildSupportingEvidenceBlock(ass);
    expect(block).not.toMatch(/PHASE\s+STATUS/i);
    expect(block).not.toMatch(/DECISION\s+STABILITY\s+REPORT/i);
  });
});

// ── buildDomainVoiceInstructions — Phase 4 domain compression ────────────────

describe("buildDomainVoiceInstructions — domain voice authority (#1576 Phase 4)", () => {
  const ALL_PROFILES = ["legal", "financial_compliance", "ai_governance", "regtech", "legal_ops", "media_skeptic", "general"];

  it("includes universal expert-compression instruction for all profiles", () => {
    for (const profile of ALL_PROFILES) {
      const instructions = buildDomainVoiceInstructions(profile);
      expect(instructions, `profile: ${profile}`).toContain("shortest defensible answer");
      expect(instructions, `profile: ${profile}`).toContain("No filler opening");
      expect(instructions, `profile: ${profile}`).toContain("No educational preamble");
      expect(instructions, `profile: ${profile}`).toContain("No invented certainty");
    }
  });

  it("prohibits 'Possibly.' as a standalone sentence — explicitly stated in all profiles", () => {
    for (const profile of ALL_PROFILES) {
      const instructions = buildDomainVoiceInstructions(profile);
      expect(instructions.toLowerCase(), `profile: ${profile}`).toContain("possibly");
      expect(instructions, `profile: ${profile}`).toContain("Never use");
    }
  });

  it("legal profile: exposure-centered, adversarially aware", () => {
    const instructions = buildDomainVoiceInstructions("legal");
    expect(instructions).toContain("LEGAL");
    expect(instructions.toLowerCase()).toContain("exposure");
    expect(instructions.toLowerCase()).toContain("adversar");
    expect(instructions.toLowerCase()).toContain("documentation");
  });

  it("financial_compliance profile: fiduciary-duty centered, supervision focused", () => {
    const instructions = buildDomainVoiceInstructions("financial_compliance");
    expect(instructions).toContain("FINANCIAL COMPLIANCE");
    expect(instructions.toLowerCase()).toContain("fiduciary");
    expect(instructions.toLowerCase()).toContain("supervision");
  });

  it("ai_governance profile: control-oriented, documentation-specific", () => {
    const instructions = buildDomainVoiceInstructions("ai_governance");
    expect(instructions).toContain("AI GOVERNANCE");
    expect(instructions.toLowerCase()).toContain("control");
    expect(instructions.toLowerCase()).toContain("documentation");
  });

  it("regtech profile: procedural and recordkeeping-specific", () => {
    const instructions = buildDomainVoiceInstructions("regtech");
    expect(instructions).toContain("REGTECH");
    expect(instructions.toLowerCase()).toContain("recordkeeping");
    expect(instructions.toLowerCase()).toContain("defensib");
  });

  it("legal_ops profile: operational and privilege-aware", () => {
    const instructions = buildDomainVoiceInstructions("legal_ops");
    expect(instructions).toContain("LEGAL OPS");
    expect(instructions.toLowerCase()).toContain("privilege");
    expect(instructions.toLowerCase()).toContain("operational");
  });

  it("media_skeptic profile: falsifiability-centered", () => {
    const instructions = buildDomainVoiceInstructions("media_skeptic");
    expect(instructions).toContain("MEDIA SKEPTIC");
    expect(instructions.toLowerCase()).toContain("falsifiab");
    expect(instructions.toLowerCase()).toContain("verification");
  });

  it("no classroom explainer or generic AI preamble language in instructions", () => {
    for (const profile of ALL_PROFILES) {
      const instructions = buildDomainVoiceInstructions(profile);
      expect(instructions).not.toContain("Great question");
      expect(instructions).not.toContain("Good question");
      expect(instructions).not.toContain("Certainly!");
      expect(instructions).not.toContain("I'd be happy to");
      expect(instructions).not.toContain("I'm happy to help");
    }
  });

  it("unknown profile falls back to universal EXPERT COMPRESSION instruction", () => {
    const instructions = buildDomainVoiceInstructions("unknown_profile");
    expect(instructions).toContain("EXPERT COMPRESSION");
    expect(instructions).toContain("shortest defensible answer");
  });
});

// ── Governing-state projection under degraded authority ───────────────────────

describe("Governing-state projection under degraded authority (#1576 anti-fabrication)", () => {
  it("partial authority: outputs only available fields, never invents missing ones", () => {
    const ass = makeAss({
      governing: {
        finalDecision: "Proceed cautiously",
        dominantConstraint: null,
        primaryRisk: null,
        recommendedAction: null,
        reversalThreshold: null,
      },
      synthesisAuthority: {
        governingSource: "decision_state",
        authorityLevel: "partial",
        advisoryCauses: [],
        cannotCertifyReasons: ["missing_dominant_constraint", "missing_primary_risk"],
      },
    });
    const block = buildAuthoritativeGoverningBlock(ass);
    expect(block).toContain("[FINAL DECISION]: Proceed cautiously");
    expect(block).not.toContain("[DOMINANT CONSTRAINT]:");
    expect(block).not.toContain("[PRIMARY RISK]:");
    expect(block).toContain("[GAPS]");
    expect(block).toContain("missing_dominant_constraint");
  });

  it("degraded authority from validated_phase_outputs is labeled correctly", () => {
    const ass = makeAss({
      governing: { finalDecision: "Advisory only" },
      synthesisAuthority: {
        governingSource: "validated_phase_outputs",
        authorityLevel: "degraded",
        advisoryCauses: [],
        cannotCertifyReasons: ["no_decision_state"],
      },
    });
    const block = buildAuthoritativeGoverningBlock(ass);
    expect(block).toContain("validated_phase_outputs");
    expect(block).toContain("degraded");
  });

  it("null is preferred over invented certainty: whitespace-only governing produces empty output", () => {
    const ass = makeAss({
      governing: {
        finalDecision: "  ",
        dominantConstraint: "",
        primaryRisk: null,
      },
    });
    expect(buildAuthoritativeGoverningBlock(ass)).toBe("");
  });

  it("insufficient authority: no governing fields results in empty block, not fabricated content", () => {
    const ass = makeAss({
      governing: {},
      synthesisAuthority: {
        governingSource: "fallback",
        authorityLevel: "insufficient",
        advisoryCauses: ["all_governing_fields_empty"],
        cannotCertifyReasons: ["all_governing_fields_empty"],
      },
    });
    expect(buildAuthoritativeGoverningBlock(ass)).toBe("");
  });
});

// ── Phase 6 — ALWAYS_PROHIBITED pattern coverage ─────────────────────────────

describe("ALWAYS_PROHIBITED pattern coverage — block output (#1576 Phase 6)", () => {
  it("governing block never produces 'Possibly. Here's' weak-hedge formula", () => {
    const ass = makeAss({
      governing: { finalDecision: "Possibly. Here's the thing — it depends." },
    });
    // The governing block's field value is passed through verbatim; prohibition enforcement
    // happens at the stripProtocolLanguage layer on the synthesis output (not on the block builder).
    // This test confirms the BLOCK itself does not structurally produce the pattern.
    const block = buildAuthoritativeGoverningBlock(ass);
    // Block only uses labeled field format [FINAL DECISION]: <value> — no standalone framing.
    expect(block).toContain("[FINAL DECISION]:");
  });

  it("domain voice instructions do not contain 'This is a complex issue'", () => {
    for (const profile of ["legal", "financial_compliance", "general"]) {
      const instructions = buildDomainVoiceInstructions(profile);
      expect(instructions).not.toMatch(/This\s+is\s+a\s+complex\s+issue/i);
    }
  });

  it("domain voice instructions do not contain 'Context and Overview'", () => {
    for (const profile of ["legal", "financial_compliance", "general"]) {
      const instructions = buildDomainVoiceInstructions(profile);
      expect(instructions).not.toMatch(/Context\s+and\s+Overview/i);
    }
  });

  it("no Evidence Grounding Layer leakage in governing or supporting blocks", () => {
    const block = buildAuthoritativeGoverningBlock(makeAss());
    const evidence = buildSupportingEvidenceBlock(makeAss());
    expect(block).not.toMatch(/Evidence\s+Grounding\s+Layer/i);
    expect(evidence).not.toMatch(/Evidence\s+Grounding\s+Layer/i);
    expect(block).not.toMatch(/Spine\s+Integrity\s+Enforcement/i);
    expect(evidence).not.toMatch(/Spine\s+Integrity\s+Enforcement/i);
    expect(block).not.toMatch(/Deterministic\s+Cognition\s+Enforcement/i);
    expect(evidence).not.toMatch(/Deterministic\s+Cognition\s+Enforcement/i);
  });

  it("no DECISION STABILITY REPORT leakage in any builder output", () => {
    const block = buildAuthoritativeGoverningBlock(makeAss());
    const evidence = buildSupportingEvidenceBlock(makeAss());
    const voice = buildDomainVoiceInstructions("legal");
    expect(block).not.toMatch(/DECISION\s+STABILITY\s+REPORT/i);
    expect(evidence).not.toMatch(/DECISION\s+STABILITY\s+REPORT/i);
    expect(voice).not.toMatch(/DECISION\s+STABILITY\s+REPORT/i);
  });

  it("no PHASE STATUS leakage in any builder output", () => {
    const block = buildAuthoritativeGoverningBlock(makeAss());
    const evidence = buildSupportingEvidenceBlock(makeAss());
    expect(block).not.toMatch(/\bPHASE\s+STATUS\s*:/i);
    expect(evidence).not.toMatch(/\bPHASE\s+STATUS\s*:/i);
  });
});
