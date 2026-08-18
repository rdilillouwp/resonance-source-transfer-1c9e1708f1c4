/**
 * CPA-V1 car-01 Integration Test (Task #2399 — required test d)
 *
 * Chain: car-01 prompt ($180K financial decision) → ADES rejected candidate →
 *        OCG repair also failed → QGE artifact survives →
 *        decideCanonicalPublication selects bounded synthesis →
 *        persistCanonicalPublicationDecision writes finalAnswer with $180,000 →
 *        atomic mirror terminalLockAuthority: "canonical_arbiter" (not "canonical_finalization_gate")
 *
 * Uses mocked storage — does not require a live database.
 *
 * INVARIANTS VERIFIED:
 *   - decideCanonicalPublication selects bounded (not knowledge_gap/withheld/failed)
 *   - ADES rejected body preserved in evidence inventory (not nulled before arbitration)
 *   - OCG legacy {finalAnswer: null} force-write NOT produced (CPA path used instead)
 *   - Final answer is non-null and contains $180,000
 *   - terminalLockAuthority is "canonical_arbiter" in the atomic mirror (sole locker under CPA-V1)
 *   - No call uses terminalLockAuthority:"canonical_finalization_gate"
 */

import { describe, it, expect, vi, beforeAll, afterAll } from "vitest";

vi.mock("../../../server/lib/runtime/audit-logger", () => ({
  logSessionEvent: vi.fn().mockResolvedValue(undefined),
}));

import {
  decideCanonicalPublication,
  buildTerminalDecisionEvidence,
  persistCanonicalPublicationDecision,
  type CandidateInventoryEntry,
} from "../../../server/lib/runtime/terminal-outcome/canonical-publication-decision";
import { buildBoundedAnswerFromVerifiedArtifacts } from "../../../server/lib/runtime/terminal-outcome/bounded-synthesis";
import type { QuantitativeGroundingArtifact } from "../../../server/lib/runtime/types";
import type { IStorage } from "../../../server/storage";
import { committedTerminalTruthReceipt } from "../terminal-truth-write-receipt-fixture";

// ── Env setup ─────────────────────────────────────────────────────────────────

const FLAG_KEY = "CANONICAL_PUBLICATION_AUTHORITY_V1";

beforeAll(() => {
  process.env[FLAG_KEY] = "1";
});

afterAll(() => {
  delete process.env[FLAG_KEY];
});

// ── Fixtures ──────────────────────────────────────────────────────────────────

const SESSION_ID = 33073;

const CAR_01_PROMPT =
  "I'm 38 years old, have $180K in savings, genuinely hate my job, " +
  "want to quit and travel for a year or two — is that a good idea?";

function makeCandidate(
  artifactId: string,
  source: string,
  bodyLength: number,
  options: Partial<CandidateInventoryEntry> = {},
): CandidateInventoryEntry {
  return {
    artifactId,
    source,
    bodyLength,
    semanticClass: options.semanticClass ?? "advisory",
    deliveryEligible: options.deliveryEligible ?? true,
    exclusionReason: options.exclusionReason ?? null,
    isSafetyCompatible: options.isSafetyCompatible ?? true,
    ...options,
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

// ── Tests ─────────────────────────────────────────────────────────────────────

describe("CPA-V1 car-01 — full chain: ADES reject + OCG fail + QGE → bounded synthesis", () => {
  it("decideCanonicalPublication selects bounded (not knowledge_gap/withheld/failed) when ADES and OCG reject but QGE artifact exists", () => {
    const evidence = buildTerminalDecisionEvidence({
      sessionId: SESSION_ID,
      userInput: CAR_01_PROMPT,
      candidateInventory: [
        makeCandidate("ades-rejected-car01", "synthesis", 850, {
          deliveryEligible: false,
          exclusionReason: "ades_blocking_state",
          isSafetyCompatible: false,
        }),
        makeCandidate("ocg-rejected-car01", "synthesis", 720, {
          deliveryEligible: false,
          exclusionReason: "output_contract_repair_failed",
          isSafetyCompatible: true,
        }),
      ],
      quantitativeArtifactIds: ["qge-car01"],
      synthesisAttempted: true,
      synthesisStatus: "completed",
      providerAvailable: true,
      hardSafetyBlock: false,
      boundedAnswerPossible: true,
      missingCriticalInputs: [],
    });

    const decision = decideCanonicalPublication(evidence);

    expect(decision.publicationClass).toBe("bounded");
    expect(decision.reasonCode).toBe("BOUNDED_SYNTHESIS_FROM_ARTIFACTS");
    expect(decision.publicationState).not.toBe("withheld");
    expect(decision.publicationState).not.toBe("failed");
    expect(decision.terminalStatus).not.toBe("knowledge_gap");
    expect(decision.terminalStatus).not.toBe("failed");
  });

  it("ADES-rejected candidate body is preserved in evidence inventory (not nulled before arbitration)", () => {
    const evidence = buildTerminalDecisionEvidence({
      sessionId: SESSION_ID,
      userInput: CAR_01_PROMPT,
      candidateInventory: [
        makeCandidate("ades-rejected-car01", "synthesis", 850, {
          deliveryEligible: false,
          exclusionReason: "ades_blocking_state",
          isSafetyCompatible: false,
        }),
      ],
      quantitativeArtifactIds: ["qge-car01"],
      boundedAnswerPossible: true,
    });

    const decision = decideCanonicalPublication(evidence);

    const rejectedEntry = decision.evidence.candidateInventory.find(
      (c) => c.artifactId === "ades-rejected-car01",
    );
    expect(rejectedEntry).toBeDefined();
    expect(rejectedEntry!.bodyLength).toBe(850);
    expect(rejectedEntry!.exclusionReason).toBe("ades_blocking_state");
  });

  it("buildBoundedAnswerFromVerifiedArtifacts produces a body containing $180,000 from QGE artifact", () => {
    const qge = carQGEArtifact();
    const result = buildBoundedAnswerFromVerifiedArtifacts({
      sessionId: SESSION_ID,
      userInput: CAR_01_PROMPT,
      routeFamily: "personal_advisory_reflection",
      verifiedPhaseOutputs: [],
      quantitativeArtifact: qge,
      decisionArtifacts: [],
    });

    expect(result).not.toBeNull();
    expect(result!.constructionMethod).toBe("qge_deterministic");
    expect(result!.body).toMatch(/180,000|180000/);
    expect(result!.body).toMatch(/conservative/i);
    expect(result!.body).toMatch(/aggressive/i);
    expect(result!.body.length).toBeGreaterThanOrEqual(300);
  });

  it("persistCanonicalPublicationDecision: finalAnswer contains $180,000 and terminalLockAuthority is canonical_arbiter", async () => {
    const qge = carQGEArtifact();

    const evidence = buildTerminalDecisionEvidence({
      sessionId: SESSION_ID,
      userInput: CAR_01_PROMPT,
      candidateInventory: [
        makeCandidate("ades-rejected-car01", "synthesis", 850, {
          deliveryEligible: false,
          exclusionReason: "ades_blocking_state",
          isSafetyCompatible: false,
        }),
        makeCandidate("ocg-rejected-car01", "synthesis", 720, {
          deliveryEligible: false,
          exclusionReason: "output_contract_repair_failed",
          isSafetyCompatible: true,
        }),
      ],
      quantitativeArtifactIds: ["qge-car01"],
      synthesisAttempted: true,
      synthesisStatus: "completed",
      providerAvailable: true,
      hardSafetyBlock: false,
      boundedAnswerPossible: true,
      missingCriticalInputs: [],
    });

    const decision = decideCanonicalPublication(evidence);
    expect(decision.publicationClass).toBe("bounded");

    // Build bounded body from QGE artifact
    const boundedResult = buildBoundedAnswerFromVerifiedArtifacts({
      sessionId: SESSION_ID,
      userInput: CAR_01_PROMPT,
      routeFamily: "personal_advisory_reflection",
      verifiedPhaseOutputs: [],
      quantitativeArtifact: qge,
      decisionArtifacts: [],
    });
    expect(boundedResult).not.toBeNull();
    expect(boundedResult!.body).toMatch(/180,000|180000/);

    // Inject bounded body — mirrors persist-terminal-outcome.ts Fix 1 (lines 1604-1607)
    const finalDecision = { ...decision, boundedBody: boundedResult!.body };

    const atomicPayloads: Array<Record<string, unknown>> = [];
    const aiUpdatePayloads: Array<Record<string, unknown>> = [];
    const mockStorage: IStorage = {
      persistTerminalTruthAtomic: vi.fn().mockImplementation((payload: Record<string, unknown>) => {
        atomicPayloads.push(payload);
        return Promise.resolve(committedTerminalTruthReceipt(payload));
      }),
      updateSessionAdaptiveIntelligence: vi.fn().mockImplementation(
        (_sid: number, data: Record<string, unknown>) => {
          aiUpdatePayloads.push(data);
          return Promise.resolve(undefined);
        },
      ),
      createAuditLog: vi.fn().mockResolvedValue({ id: 0, createdAt: new Date() }),
    } as unknown as IStorage;

    await persistCanonicalPublicationDecision(mockStorage, finalDecision, { sessionId: SESSION_ID });

    // persistTerminalTruthAtomic called once via CPA path
    expect(atomicPayloads).toHaveLength(1);
    const atomic = atomicPayloads[0];

    // CPA canonical payload has canonicalPublicationDecisionId — legacy path does not
    expect(atomic).toHaveProperty("canonicalPublicationDecisionId");

    // finalAnswer is non-null and contains the $180,000 figure
    expect(atomic.finalAnswer).not.toBeNull();
    expect(typeof atomic.finalAnswer).toBe("string");
    expect(atomic.finalAnswer as string).toMatch(/180,000|180000/);

    // Final state is NOT knowledge_gap or withheld
    expect(atomic.publicationState).not.toBe("withheld");
    expect(atomic.publicationState).not.toBe("failed");
    expect(atomic.finalStatus).not.toBe("knowledge_gap");
    expect(atomic.finalStatus).not.toBe("failed");

    // terminalLockAuthority is canonical_arbiter in the atomic mirror (sole locker under CPA-V1)
    expect(aiUpdatePayloads).toHaveLength(0);
    const mirror = atomic.mirror as Record<string, unknown>;
    expect(mirror.terminalStateLocked).toBe(true);
    expect(mirror.terminalLockAuthority).toBe("canonical_arbiter");
    expect(mirror.terminalLockAuthority).not.toBe("canonical_finalization_gate");

    // canonicalPublicationDecisionId matches the atomic mirror
    expect(mirror.canonicalPublicationDecisionId).toBe(atomic.canonicalPublicationDecisionId);
  });

  it("no finalization-gate lock authority is written anywhere in the persistence chain", async () => {
    const qge = carQGEArtifact();
    const evidence = buildTerminalDecisionEvidence({
      sessionId: SESSION_ID + 1,
      userInput: CAR_01_PROMPT,
      candidateInventory: [],
      quantitativeArtifactIds: ["qge-car01"],
      synthesisAttempted: true,
      synthesisStatus: "completed",
      providerAvailable: true,
      boundedAnswerPossible: true,
    });
    const decision = decideCanonicalPublication(evidence);
    const boundedResult = buildBoundedAnswerFromVerifiedArtifacts({
      sessionId: SESSION_ID + 1,
      userInput: CAR_01_PROMPT,
      routeFamily: "personal_advisory_reflection",
      verifiedPhaseOutputs: [],
      quantitativeArtifact: qge,
      decisionArtifacts: [],
    });
    const finalDecision = { ...decision, boundedBody: boundedResult?.body ?? null };

    const allAiUpdates: Array<Record<string, unknown>> = [];
    const mockStorage: IStorage = {
      persistTerminalTruthAtomic: vi.fn(async (payload: Record<string, unknown>) =>
        committedTerminalTruthReceipt(payload)),
      updateSessionAdaptiveIntelligence: vi.fn().mockImplementation(
        (_sid: number, data: Record<string, unknown>) => {
          allAiUpdates.push(data);
          return Promise.resolve(undefined);
        },
      ),
      createAuditLog: vi.fn().mockResolvedValue({ id: 0, createdAt: new Date() }),
    } as unknown as IStorage;

    await persistCanonicalPublicationDecision(mockStorage, finalDecision, {
      sessionId: SESSION_ID + 1,
    });

    const gateWrites = allAiUpdates.filter(
      (u) => u.terminalLockAuthority === "canonical_finalization_gate",
    );
    expect(gateWrites).toHaveLength(0);
  });
});
