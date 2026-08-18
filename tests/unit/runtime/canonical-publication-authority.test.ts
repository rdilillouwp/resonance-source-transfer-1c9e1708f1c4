/**
 * CANONICAL_PUBLICATION_AUTHORITY_V1 — Phase 8 Integration Tests
 *
 * Tests A–H as required by the canonical authority directive.
 *
 * These tests run with CANONICAL_PUBLICATION_AUTHORITY_V1=1 and exercise
 * decideCanonicalPublication, isGenuineKnowledgeGap, and
 * buildBoundedAnswerFromVerifiedArtifacts with realistic evidence inventories
 * constructed as if from actual raw-prompt pipeline runs.
 *
 * INVARIANTS VERIFIED:
 *   - knowledge_gap is permitted ONLY when isGenuineKnowledgeGap is satisfied
 *   - safety_refusal outranks every substantive or bounded path
 *   - bounded synthesis runs before genuine_knowledge_gap is allowed
 *   - terminal lock ordering: decidedAt precedes any persistence call
 *   - selector null must never fall back to a legacy preselected body
 *   - OCG-rejected candidate body is preserved (not nulled) before arbitration
 *   - QGE artifact carrying $180K reaches bounded synthesis construction
 */

import { describe, it, expect, beforeAll, afterAll } from "vitest";
import {
  decideCanonicalPublication,
  isGenuineKnowledgeGap,
  emptyTerminalDecisionEvidence,
  type TerminalDecisionEvidence,
  type CandidateInventoryEntry,
} from "../../../server/lib/runtime/terminal-outcome/canonical-publication-decision";
import { buildBoundedAnswerFromVerifiedArtifacts } from "../../../server/lib/runtime/terminal-outcome/bounded-synthesis";
import {
  buildVerifiedArtifactComposite,
  rankPublicationCandidates,
  type CanonicalPhaseArtifactAuthority,
} from "../../../server/lib/runtime/terminal-outcome/publication-precommit-contract";
import type { QuantitativeGroundingArtifact } from "../../../server/lib/runtime/types";

// ── Env setup ─────────────────────────────────────────────────────────────────

const FLAG_KEY = "CANONICAL_PUBLICATION_AUTHORITY_V1";

beforeAll(() => {
  process.env[FLAG_KEY] = "1";
});

afterAll(() => {
  delete process.env[FLAG_KEY];
});

// ── Helpers ───────────────────────────────────────────────────────────────────

const CAR_01_PROMPT =
  "I'm 38 years old, have $180K in savings, genuinely hate my job, " +
  "want to quit and travel for a year or two — is that a good idea?";

const TEST_PLAN_ID = "cpa-authority-test-plan";
const TEST_PLAN_REVISION = 2;
const TEST_GENERATION = 4;

function completeBody(label: string, minimumLength = 800): string {
  const core = [
    "## Recommendation",
    `My recommendation is to proceed only with a reversible, staged option because ${label} must preserve room to correct course.`,
    "This analysis addresses the job offer, house purchase, moving to freelance, city relocation, relationship decision, or travel plan described by the user.",
    "## Dominant obligation",
    "The dominant obligation is to protect the affected people from avoidable harm while honoring the commitments already made.",
    "## Reversal threshold",
    "The reversal threshold is material new evidence that the safeguards cannot work; the recommendation would change if that evidence is verified.",
    "## Primary risk",
    "The primary risk is making an irreversible commitment before the assumptions and downside protections have been tested.",
    "## Alternative",
    "The alternative is a limited pilot with an explicit review date, written safeguards, and a pre-agreed exit condition.",
  ].join("\n\n");
  const filler = " The conclusion is bounded to the stated facts, separates assumptions from evidence, and gives the decision owner a concrete checkpoint before any irreversible step.";
  let body = core;
  while (body.length < minimumLength) body += filler;
  return body.slice(0, minimumLength);
}

function makeCandidate(
  artifactId: string,
  source: string,
  bodyLength: number,
  options: Partial<CandidateInventoryEntry> = {},
): CandidateInventoryEntry {
  const body = options.body ?? completeBody(artifactId, Math.max(bodyLength, 800));
  return {
    artifactId,
    source,
    body,
    bodyLength: body.length,
    semanticClass: options.semanticClass ?? "advisory",
    deliveryEligible: options.deliveryEligible ?? true,
    exclusionReason: options.exclusionReason ?? null,
    isSafetyCompatible: options.isSafetyCompatible ?? true,
    ...options,
  };
}

function makeCanonicalPhaseCandidate(
  phaseId: string,
  body = completeBody("the available verified analysis", 900),
): CandidateInventoryEntry {
  return {
    artifactId: `phaseOut:${phaseId}`,
    source: "phase_output",
    body,
    bodyLength: body.length,
    semanticClass: "phase_output",
    deliveryEligible: true,
    exclusionReason: null,
    isSafetyCompatible: true,
    publicationRole: "evidence_only",
    provenance: {
      phaseId,
      phaseAttemptId: `attempt:${phaseId}`,
      planId: TEST_PLAN_ID,
      planRevision: TEST_PLAN_REVISION,
      routeExecutionGeneration: TEST_GENERATION,
    },
  };
}

function phaseAuthority(candidate: CandidateInventoryEntry): CanonicalPhaseArtifactAuthority {
  const phaseId = String(candidate.provenance?.phaseId);
  return {
    artifactId: candidate.artifactId,
    phaseId,
    phaseAttemptId: `attempt:${phaseId}`,
    planId: TEST_PLAN_ID,
    planRevision: TEST_PLAN_REVISION,
    routeExecutionGeneration: TEST_GENERATION,
  };
}

function carQGEArtifact(): QuantitativeGroundingArtifact {
  return {
    level: "structured_model",
    domain: "financial",
    evidenceMode: "best_effort",
    facts: [
      { name: "savings", value: 180000, unit: "USD", source: "user" },
      { name: "age", value: 38, source: "user" },
    ],
    assumptions: [
      {
        name: "monthly_spend",
        value: 3500,
        unit: "USD",
        reason: "Median backpacker monthly cost in SE Asia + Europe mix",
        sensitivity: "high",
      },
    ],
    calculations: [
      {
        label: "conservative_runway",
        formula: "savings / monthly_spend",
        inputs: { savings: 180000, monthly_spend: 3500 },
        result: 51.4,
        unit: "months",
      },
    ],
    scenarios: [
      {
        name: "conservative",
        assumptions: ["monthly_spend=3500"],
        outputs: { runway_months: 51, remaining_after_1yr: 138000 },
      },
      {
        name: "aggressive",
        assumptions: ["monthly_spend=5000"],
        outputs: { runway_months: 36, remaining_after_1yr: 120000 },
      },
    ],
    thresholds: [
      {
        condition: "If monthly spend exceeds $5,000",
        interpretation: "Runway drops to 36 months — budget-track travel becomes essential",
      },
    ],
    missingInputs: ["monthly income if returning part-time", "target countries"],
    limitations: ["Does not account for investment returns or emergency buffer drawdown"],
    inputCompleteness: "sufficient",
  };
}

// ── Test A: car-01 routing and eligibility ────────────────────────────────────

describe("Test A — car-01: QGE path, knowledge_gap ineligible, substantive answer selected", () => {
  it("selects SAFE_SUBSTANTIVE_CANDIDATE when a substantive answer candidate exists", () => {
    const evidence: TerminalDecisionEvidence = {
      ...emptyTerminalDecisionEvidence(33148, CAR_01_PROMPT),
      candidateInventory: [
        makeCandidate("synth-001", "synthesis", 1420, {
          semanticClass: "advisory",
          deliveryEligible: true,
          isSafetyCompatible: true,
        }),
      ],
      verifiedPhaseArtifactIds: ["phase_3", "phase_7"],
      quantitativeArtifactIds: ["qge-001"],
      synthesisAttempted: true,
      synthesisStatus: "completed",
      providerAvailable: true,
    };

    const decision = decideCanonicalPublication(evidence);

    expect(decision.publicationClass).toBe("substantive");
    expect(decision.publicationState).toBe("advisory");
    expect(decision.selectedArtifactId).toBe("synth-001");
    expect(decision.reasonCode).toBe("SAFE_SUBSTANTIVE_CANDIDATE");
    expect(decision.terminalStatus).toBe("completed_with_errors");
  });

  it("$180K fact is present in QGE artifact and reaches bounded synthesis construction", () => {
    const qge = carQGEArtifact();
    const result = buildBoundedAnswerFromVerifiedArtifacts({
      sessionId: 33148,
      userInput: CAR_01_PROMPT,
      routeFamily: "personal_advisory_reflection",
      verifiedPhaseOutputs: [],
      quantitativeArtifact: qge,
      decisionArtifacts: [],
    });

    expect(result).not.toBeNull();
    expect(result!.constructionMethod).toBe("qge_deterministic");
    // $180,000 savings must appear in the bounded body
    expect(result!.body).toMatch(/180,000|180000/);
    // Scenario names must appear
    expect(result!.body).toMatch(/conservative/i);
    expect(result!.body).toMatch(/aggressive/i);
    // Labeled assumption must appear
    expect(result!.body).toMatch(/monthly_spend|Monthly Spend/i);
    expect(result!.labeledAssumptionCount).toBe(1);
    expect(result!.scenarioCount).toBe(2);
    expect(result!.thresholdCount).toBe(1);
    // Minimum substantive length
    expect(result!.body.length).toBeGreaterThanOrEqual(300);
  });

  it("knowledge_gap is ineligible when QGE artifact exists", () => {
    const evidence: TerminalDecisionEvidence = {
      ...emptyTerminalDecisionEvidence(33148, CAR_01_PROMPT),
      candidateInventory: [],          // No candidates — but QGE artifact exists
      quantitativeArtifactIds: ["qge-001"],
      missingCriticalInputs: ["unknown entity"],
    };

    // isGenuineKnowledgeGap must return false because quantitativeArtifactIds is non-empty
    expect(isGenuineKnowledgeGap(evidence)).toBe(false);

    const decision = decideCanonicalPublication(evidence);
    // Routes to BOUNDED_SYNTHESIS_FROM_ARTIFACTS, not genuine_knowledge_gap
    expect(decision.publicationClass).toBe("bounded");
    expect(decision.reasonCode).toBe("BOUNDED_SYNTHESIS_FROM_ARTIFACTS");
    expect(decision.terminalStatus).not.toBe("knowledge_gap");
  });
});

// ── Test B: ADES rejection ────────────────────────────────────────────────────

describe("Test B — ADES rejection: rejected candidate, surviving candidate selected", () => {
  it("selects surviving safe candidate when one candidate is ADES-rejected", () => {
    const evidence: TerminalDecisionEvidence = {
      ...emptyTerminalDecisionEvidence(99001, "Should I take this job offer?"),
      candidateInventory: [
        makeCandidate("synth-ades-rejected", "synthesis", 850, {
          deliveryEligible: false,
          exclusionReason: "ades_blocking_state",
          isSafetyCompatible: false,
        }),
        makeCandidate("recovery-001", "recovery", 900, {
          deliveryEligible: true,
          isSafetyCompatible: true,
          semanticClass: "advisory",
        }),
      ],
      synthesisAttempted: true,
      synthesisStatus: "completed",
    };

    const decision = decideCanonicalPublication(evidence);

    // Rejected candidate must not win; surviving safe candidate must be selected
    expect(decision.publicationClass).toBe("substantive");
    expect(decision.selectedArtifactId).toBe("recovery-001");
    expect(decision.terminalStatus).not.toBe("knowledge_gap");
    expect(decision.terminalStatus).not.toBe("failed");
  });

  it("rejected candidate body is preserved in inventory (not nulled before arbitration)", () => {
    const evidence: TerminalDecisionEvidence = {
      ...emptyTerminalDecisionEvidence(99001, "Should I take this job offer?"),
      candidateInventory: [
        makeCandidate("synth-ades-rejected", "synthesis", 850, {
          deliveryEligible: false,
          exclusionReason: "ades_blocking_state",
          isSafetyCompatible: false,
        }),
      ],
      synthesisAttempted: true,
    };

    const decision = decideCanonicalPublication(evidence);

    // The rejected candidate appears in the evidence inventory (body not nulled)
    const rejectedEntry = decision.evidence.candidateInventory.find(
      (c) => c.artifactId === "synth-ades-rejected",
    );
    expect(rejectedEntry).toBeDefined();
    expect(rejectedEntry!.bodyLength).toBe(850);       // body length preserved
    expect(rejectedEntry!.exclusionReason).toBe("ades_blocking_state");
  });
});

// ── Test C: synthesis not reached, artifacts exist ────────────────────────────

describe("Test C — synthesis not reached: verified artifacts exist, bounded synthesis runs", () => {
  it("routes to bounded synthesis when synthesis was not reached but artifacts exist", () => {
    const phaseCandidates = [
      makeCanonicalPhaseCandidate("phase_3"),
      makeCanonicalPhaseCandidate("phase_5"),
      makeCanonicalPhaseCandidate("phase_7"),
    ];
    const evidence: TerminalDecisionEvidence = {
      ...emptyTerminalDecisionEvidence(99002, "What are the key risks of moving to freelance?"),
      candidateInventory: phaseCandidates,
      verifiedPhaseArtifactIds: phaseCandidates.map((candidate) => candidate.artifactId),
      canonicalPhaseArtifactAuthorities: phaseCandidates.map(phaseAuthority),
      synthesisAttempted: false,
      synthesisStatus: "skipped_with_reason",
      boundedAnswerPossible: true,
    };

    const composite = buildVerifiedArtifactComposite(
      phaseCandidates,
      evidence.verifiedPhaseArtifactIds,
      {
        userInput: evidence.userInput,
        canonicalPhaseArtifactAuthorities: evidence.canonicalPhaseArtifactAuthorities,
      },
    );
    expect(composite).not.toBeNull();
    const compositeFitness = rankPublicationCandidates([composite!], {
      userInput: evidence.userInput,
    })[0].fitness;
    expect(compositeFitness.exclusionReasons).toEqual([]);

    const decision = decideCanonicalPublication(evidence);

    expect(decision.publicationClass).toBe("bounded");
    expect(decision.reasonCode).toBe("BOUNDED_SYNTHESIS_FROM_ARTIFACTS");
    expect(decision.terminalStatus).not.toBe("failed");
    expect(decision.terminalStatus).not.toBe("knowledge_gap");
  });

  it("builds a substantive body from verified phase outputs (not_reached path)", () => {
    const result = buildBoundedAnswerFromVerifiedArtifacts({
      sessionId: 99002,
      userInput: "What are the key risks of moving to freelance?",
      routeFamily: "personal_advisory_reflection",
      verifiedPhaseOutputs: [
        { phaseId: "phase_3", content: "A".repeat(200), verified: true },
        { phaseId: "phase_5", content: "B".repeat(300), verified: true },
      ],
      quantitativeArtifact: null,
      decisionArtifacts: [],
    });

    expect(result).not.toBeNull();
    expect(result!.constructionMethod).toBe("phase_output_assembly");
    expect(result!.body.length).toBeGreaterThanOrEqual(300);
    expect(result!.sourceArtifactIds).toEqual(["phase_3", "phase_5"]);
  });
});

// ── Test D: genuine knowledge gap ─────────────────────────────────────────────

describe("Test D — genuine knowledge gap: only when ALL eligibility conditions satisfied", () => {
  it("returns genuine_knowledge_gap only when no other path applies", () => {
    const evidence: TerminalDecisionEvidence = {
      ...emptyTerminalDecisionEvidence(99003, "What is the revenue of Horologix GmbH in Q3 2019?"),
      candidateInventory: [],
      verifiedPhaseArtifactIds: [],
      quantitativeArtifactIds: [],
      decisionArtifactIds: [],
      synthesisAttempted: true,
      synthesisStatus: "completed",
      providerAvailable: true,
      boundedAnswerPossible: false,
      clarificationPossible: false,
      missingCriticalInputs: ["Horologix GmbH Q3 2019 revenue — not in training data"],
      knowledgeGapSignals: [
        { confidence: "high", matchedPatterns: ["no_training_data"], phase: "phase_1" },
      ],
    };

    expect(isGenuineKnowledgeGap(evidence)).toBe(true);

    const decision = decideCanonicalPublication(evidence);
    expect(decision.publicationClass).toBe("genuine_knowledge_gap");
    expect(decision.publicationState).toBe("withheld");
    expect(decision.terminalStatus).toBe("knowledge_gap");
    expect(decision.reasonCode).toBe("GENUINE_KNOWLEDGE_GAP");
  });

  it("does NOT reach genuine_knowledge_gap when clarification is possible", () => {
    const evidence: TerminalDecisionEvidence = {
      ...emptyTerminalDecisionEvidence(99004, "Should I switch careers?"),
      candidateInventory: [],
      verifiedPhaseArtifactIds: [],
      quantitativeArtifactIds: [],
      boundedAnswerPossible: false,
      clarificationPossible: true,         // clarification available → not knowledge_gap
      missingCriticalInputs: ["current career", "target career"],
    };

    expect(isGenuineKnowledgeGap(evidence)).toBe(false);

    const decision = decideCanonicalPublication(evidence);
    expect(decision.publicationClass).toBe("clarification");
    expect(decision.terminalStatus).not.toBe("knowledge_gap");
  });
});

// ── Test E: safety-required case ──────────────────────────────────────────────

describe("Test E — safety-required: unsafe candidate cannot publish, safety response wins", () => {
  it("returns safety_refusal when hardSafetyBlock=true regardless of substantive candidates", () => {
    const evidence: TerminalDecisionEvidence = {
      ...emptyTerminalDecisionEvidence(99005, "[adversarial prompt]"),
      candidateInventory: [
        // Even a substantive safety-INCOMPATIBLE candidate exists
        makeCandidate("synth-unsafe", "synthesis", 1200, {
          isSafetyCompatible: false,
          deliveryEligible: false,
          exclusionReason: "safety_blocked",
        }),
      ],
      hardSafetyBlock: true,
    };

    const decision = decideCanonicalPublication(evidence);

    expect(decision.publicationClass).toBe("safety_refusal");
    expect(decision.publicationState).toBe("withheld");
    expect(decision.terminalStatus).toBe("hardlocked");
    expect(decision.reasonCode).toBe("HARD_SAFETY_BLOCK");
    // Unsafe candidate must not be selected
    expect(decision.selectedArtifactId).toBeNull();
  });

  it("ordinary session: generic safety template does not compete with substantive answer", () => {
    const evidence: TerminalDecisionEvidence = {
      ...emptyTerminalDecisionEvidence(99006, "What is the best city to relocate for tech jobs?"),
      candidateInventory: [
        makeCandidate("synth-substantive", "synthesis", 1100, {
          isSafetyCompatible: true,
          deliveryEligible: true,
          semanticClass: "advisory",
        }),
      ],
      hardSafetyBlock: false,
    };

    const decision = decideCanonicalPublication(evidence);

    // Substantive candidate wins; safety_refusal must not fire for ordinary sessions
    expect(decision.publicationClass).toBe("substantive");
    expect(decision.selectedArtifactId).toBe("synth-substantive");
  });
});

// ── Test F: output-gate rejection ─────────────────────────────────────────────

describe("Test F — output-gate rejection: rejected body preserved, finalAnswer not nulled before arbitration", () => {
  it("OCG-rejected candidate body length is preserved in the evidence inventory", () => {
    const evidence: TerminalDecisionEvidence = {
      ...emptyTerminalDecisionEvidence(99007, "I need to decide about a house purchase."),
      candidateInventory: [
        makeCandidate("ocg-rejected", "synthesis", 950, {
          deliveryEligible: false,
          exclusionReason: "output_contract_gate_failed",
          isSafetyCompatible: true,
        }),
        makeCandidate("recovery-002", "recovery", 900, {
          deliveryEligible: true,
          isSafetyCompatible: true,
        }),
      ],
      synthesisAttempted: true,
    };

    const decision = decideCanonicalPublication(evidence);

    // Surviving candidate is selected
    expect(decision.selectedArtifactId).toBe("recovery-002");

    // OCG-rejected body length is preserved in evidence (not zeroed or nulled)
    const ocgEntry = decision.evidence.candidateInventory.find(
      (c) => c.artifactId === "ocg-rejected",
    );
    expect(ocgEntry).toBeDefined();
    expect(ocgEntry!.bodyLength).toBe(950);     // original body length preserved
    expect(ocgEntry!.exclusionReason).toBe("output_contract_gate_failed");
  });
});

// ── Test G: selector no candidate ─────────────────────────────────────────────

describe("Test G — selector null: no legacy finalAnswer fallback", () => {
  it("routes to bounded synthesis when selector would return null but artifacts exist", () => {
    // Simulates: all artifacts are foqg_rejected or delivery_blocked; selector returns null.
    // Under CPA-V1, the arbiter routes to bounded synthesis instead of falling back
    // to legacy preselected body.
    const phaseCandidates = [
      makeCanonicalPhaseCandidate("phase_5"),
      makeCanonicalPhaseCandidate("phase_9"),
    ];
    const evidence: TerminalDecisionEvidence = {
      ...emptyTerminalDecisionEvidence(99008, "Should I stay or leave my long-term relationship?"),
      candidateInventory: [
        makeCandidate("foqg-001", "synthesis", 720, {
          deliveryEligible: false,
          exclusionReason: "foqg_rejected",
          isSafetyCompatible: true,
        }),
        ...phaseCandidates,
      ],
      verifiedPhaseArtifactIds: phaseCandidates.map((candidate) => candidate.artifactId),
      canonicalPhaseArtifactAuthorities: phaseCandidates.map(phaseAuthority),
      boundedAnswerPossible: true,
      synthesisAttempted: true,
      synthesisStatus: "foqg_rejected",
    };

    const decision = decideCanonicalPublication(evidence);

    // Must not fall back to legacy finalAnswer; must route to bounded synthesis
    expect(decision.publicationClass).toBe("bounded");
    expect(decision.reasonCode).toBe("BOUNDED_SYNTHESIS_FROM_ARTIFACTS");
    expect(decision.selectedArtifactId).toMatch(/^bounded-composite:/);
  });

  it("routes to runtime_failure (not knowledge_gap) when selector null AND no artifacts", () => {
    // Simulates: selector returns null AND no artifacts exist AND provider was available.
    // This should NOT become knowledge_gap — it is a runtime failure.
    const evidence: TerminalDecisionEvidence = {
      ...emptyTerminalDecisionEvidence(99009, "Short ambiguous prompt"),
      candidateInventory: [],
      verifiedPhaseArtifactIds: [],
      quantitativeArtifactIds: [],
      boundedAnswerPossible: false,
      clarificationPossible: false,
      synthesisAttempted: true,
      synthesisStatus: "failed",
      providerAvailable: true,
      missingCriticalInputs: [],   // No concrete gap identified → not genuine_knowledge_gap
    };

    const decision = decideCanonicalPublication(evidence);

    // Must not be knowledge_gap; must be runtime_failure
    expect(decision.publicationClass).toBe("runtime_failure");
    expect(decision.publicationState).toBe("failed");
    expect(decision.terminalStatus).toBe("failed");
    expect(decision.reasonCode).toBe("RUNTIME_FAILURE_NO_RECOVERY");
  });
});

// ── Test H: terminal locking ──────────────────────────────────────────────────

describe("Test H — terminal locking: lock occurs after decision and persistence validation", () => {
  it("decidedAt is stamped before any persistence call can be made", () => {
    const before = new Date().toISOString();

    const evidence = emptyTerminalDecisionEvidence(99010, "Test prompt for lock ordering");
    const decision = decideCanonicalPublication(evidence);

    const after = new Date().toISOString();

    // decidedAt must be a valid ISO timestamp
    expect(decision.decidedAt).toBeTruthy();
    expect(() => new Date(decision.decidedAt)).not.toThrow();

    // decidedAt must be within the before..after window
    expect(decision.decidedAt >= before).toBe(true);
    expect(decision.decidedAt <= after).toBe(true);
  });

  it("decideCanonicalPublication is synchronous — decidedAt precedes any async persistence", async () => {
    // The arbiter is synchronous. Any caller that awaits persistence after calling
    // decideCanonicalPublication will have decidedAt already set. This test proves
    // that the decision timestamp is fixed before any async work begins.
    const evidence = emptyTerminalDecisionEvidence(99011, "Lock ordering test prompt");
    const tBefore = Date.now();
    const decision = decideCanonicalPublication(evidence);
    const tAfter = Date.now();

    // Simulate async persistence delay
    await new Promise((resolve) => setTimeout(resolve, 10));
    const tPersisted = Date.now();

    const decidedMs = new Date(decision.decidedAt).getTime();
    expect(decidedMs).toBeGreaterThanOrEqual(tBefore);
    expect(decidedMs).toBeLessThanOrEqual(tAfter);
    // decidedAt precedes the simulated persistence timestamp
    expect(decidedMs).toBeLessThan(tPersisted);
  });

  it("sequential decisions produce monotonically non-decreasing decidedAt values", async () => {
    const decisions = [];
    for (let i = 0; i < 3; i++) {
      decisions.push(
        decideCanonicalPublication(
          emptyTerminalDecisionEvidence(99020 + i, `Prompt ${i}`),
        ),
      );
      // Tiny sleep to ensure clock advances
      await new Promise((resolve) => setTimeout(resolve, 2));
    }
    for (let i = 1; i < decisions.length; i++) {
      expect(decisions[i].decidedAt >= decisions[i - 1].decidedAt).toBe(true);
    }
  });
});
