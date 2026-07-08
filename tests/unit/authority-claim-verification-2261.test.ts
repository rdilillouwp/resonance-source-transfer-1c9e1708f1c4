/**
 * Task #2261 — Mandatory real-world verification + correction for authority
 * claims before certification. Regression coverage for scenarios (a)-(g).
 *
 * (a) fabricated/dangerous unhedged medical claim -> contradicted, blocks certification
 * (b) self-reported personal facts -> unaffected, never sent to verification
 * (c) retrieval timeout/no-results for a genuine authority claim -> capped
 *     unverified, retrieval_error vs no_results distinction preserved in the summary
 * (d) contradicted third-party claim -> evidence-backed rationale captured and
 *     threaded into output framing guidance as an explicit correction
 * (e) trivial, non-decision-relevant claim -> not swept into verification
 * (f) a transient failure that succeeds on retry -> not incorrectly capped as unconfirmed
 * (g) compound claim (subjective + objective) -> only the false half is checked/corrected
 *
 * Plus: the finalization-gate wiring that makes a checked-and-unresolved
 * authority claim block certification with the same severity as the existing
 * ECPE signal, and the dedicated kill switch that reverts to pre-#2261 behavior.
 */

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

vi.mock("../../server/lib/runtime/providers/index", () => ({
  callModel: vi.fn(),
}));

import { callModel } from "../../server/lib/runtime/providers/index";
import { verifyClaimsAgainstSources } from "../../server/lib/runtime/retrieval/claim-verification-service";
import { computeOutputFramingGuidance } from "../../server/lib/runtime/evidence-grounding";
import type { ClaimRegistry, ClaimRegistryEntry } from "../../server/lib/runtime/evidence-grounding";
import { extractTrustInputsFromAI } from "../../server/lib/runtime/finalization-gate";
import { isCertificationForbidden } from "../../server/lib/runtime/phase-classification";

const mockCallModel = vi.mocked(callModel);

function makeClaim(overrides: Partial<ClaimRegistryEntry>): ClaimRegistryEntry {
  return {
    claim_id: overrides.claim_id ?? `claim-${Math.random().toString(36).slice(2)}`,
    claim_text: "",
    claim_type: "factual",
    grounding_class: "user_stated",
    grounding_type: "SPECULATIVE",
    grounding_source: "user_input",
    dependency_chain: [],
    source_refs: [],
    depends_on_claim_ids: [],
    decision_relevance: "critical",
    verification_status: "unverified",
    if_wrong_impact: "high",
    ...overrides,
  };
}

function makeRegistry(claims: ClaimRegistryEntry[]): ClaimRegistry {
  return {
    claims,
    generatedAt: Date.now(),
    sourceSessionInput: true,
    sourceProblemModel: false,
    sourceHypotheses: false,
    sourceAdversarial: false,
  };
}

let fetchMock: ReturnType<typeof vi.fn>;

beforeEach(() => {
  mockCallModel.mockReset();
  fetchMock = vi.fn();
  vi.stubGlobal("fetch", fetchMock);
  delete process.env.AI_INTEGRATIONS_EXA_API_KEY;
  delete process.env.EXA_API_KEY;
  // Task #2326: AUTHORITY_CLAIM_VERIFICATION_V2 defaults ON (the code default
  // was covertly flipped to OFF in a commit that falsely claimed to touch no
  // code/test/config files; no legitimate task ever implemented or approved
  // that change — see feature-flags.ts for the full history). This suite
  // exercises V2's detection/certification behavior, so tests opt in
  // explicitly here for clarity/isolation; individual tests that need to
  // exercise the unset-default or the kill switch override this value
  // themselves.
  process.env.AUTHORITY_CLAIM_VERIFICATION_V2 = "1";
});

afterEach(() => {
  vi.unstubAllGlobals();
});

function mockDuckDuckGoWithResults() {
  fetchMock.mockResolvedValue({
    ok: true,
    json: async () => ({
      Abstract: "Diabetes is a chronic condition that requires ongoing medical management; it is not a cure or fountain of youth.",
      RelatedTopics: [],
    }),
  } as unknown as Response);
}

function mockDuckDuckGoEmpty() {
  fetchMock.mockResolvedValue({
    ok: true,
    json: async () => ({ Abstract: "", RelatedTopics: [] }),
  } as unknown as Response);
}

function mockDuckDuckGoThrows() {
  fetchMock.mockRejectedValue(new Error("network timeout"));
}

describe("(a) fabricated unhedged medical authority claim", () => {
  it("is detected as verifiable, checked, and marked failed/checked on a CONTRADICTED verdict", async () => {
    mockDuckDuckGoWithResults();
    mockCallModel.mockResolvedValue({
      output: "VERDICT: CONTRADICTED\nREASON: Medical consensus says diabetes is a chronic condition, not something that extends lifespan.",
    } as any);

    const registry = makeRegistry([
      makeClaim({
        claim_id: "medical-1",
        claim_text: "diabetes will make you live forever",
        decision_relevance: "supporting",
      }),
    ]);

    const { registry: updated, summary } = await verifyClaimsAgainstSources(registry, 1);

    expect(summary.claimsChecked).toBe(1);
    expect(summary.contradicted).toBe(1);
    const claim = updated.claims[0];
    expect(claim.verification_status).toBe("failed");
    expect(claim.authority_claim_checked).toBe(true);
    expect(claim.contradiction_rationale).toContain("chronic condition");
  });
});

describe("(b) self-reported personal facts are unaffected", () => {
  it("never sends personal-life-circumstance claims to search or the model", async () => {
    const registry = makeRegistry([
      makeClaim({
        claim_id: "personal-1",
        claim_text: "my rent is $2,200 a month and I make $85,000 a year",
        claim_type: "factual",
        decision_relevance: "critical",
      }),
      makeClaim({
        claim_id: "personal-2",
        claim_text: "I feel like my relationship with my manager is strained",
        decision_relevance: "critical",
      }),
    ]);

    const { registry: updated, summary } = await verifyClaimsAgainstSources(registry, 2);

    expect(fetchMock).not.toHaveBeenCalled();
    expect(mockCallModel).not.toHaveBeenCalled();
    expect(summary.claimsChecked).toBe(0);
    expect(summary.skipped).toBe(2);
    expect(updated.claims[0].authority_claim_checked).toBeUndefined();
    expect(updated.claims[1].authority_claim_checked).toBeUndefined();
  });
});

describe("(c) retrieval failure vs clean no-results distinction", () => {
  it("caps a claim as unverified on retrieval_error (provider failure), counted separately from no_results", async () => {
    mockDuckDuckGoThrows();

    const registry = makeRegistry([
      makeClaim({
        claim_id: "legal-1",
        claim_text: "it is illegal to record a phone call without consent",
        decision_relevance: "important",
      }),
    ]);

    const { registry: updated, summary } = await verifyClaimsAgainstSources(registry, 3);

    // searchForClaimWithRetry retries once on retrieval_error -> fetch called twice per attempt (DDG only, no Exa key) x2 retries = 2
    expect(fetchMock).toHaveBeenCalled();
    expect(summary.retrievalErrors).toBe(1);
    expect(summary.insufficient).toBe(0);
    const claim = updated.claims[0];
    expect(claim.verification_status).toBe("unverified");
    expect(claim.authority_claim_checked).toBe(true);
  });

  it("caps a claim as unverified on a clean no_results, counted as insufficient not retrievalErrors", async () => {
    mockDuckDuckGoEmpty();

    const registry = makeRegistry([
      makeClaim({
        claim_id: "legal-2",
        claim_text: "it is illegal to record a phone call without consent",
        decision_relevance: "important",
      }),
    ]);

    const { registry: updated, summary } = await verifyClaimsAgainstSources(registry, 4);

    expect(summary.insufficient).toBe(1);
    expect(summary.retrievalErrors).toBe(0);
    const claim = updated.claims[0];
    expect(claim.verification_status).toBe("unverified");
    expect(claim.authority_claim_checked).toBe(true);
  });
});

describe("Task #2263: search-level retry on transient failure", () => {
  it("(a) a fetch that throws once then succeeds on retry is NOT recorded as unconfirmed", async () => {
    mockCallModel.mockResolvedValue({ output: "VERDICT: SUPPORTED\nREASON: NONE" } as any);
    fetchMock
      .mockRejectedValueOnce(new Error("network timeout"))
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          Abstract: "It is illegal in most jurisdictions to record a phone call without consent.",
          RelatedTopics: [],
        }),
      } as unknown as Response);

    const registry = makeRegistry([
      makeClaim({
        claim_id: "search-retry-1",
        claim_text: "it is illegal to record a phone call without consent",
        decision_relevance: "important",
      }),
    ]);

    const { registry: updated, summary } = await verifyClaimsAgainstSources(registry, 11);

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(summary.retrievalErrors).toBe(0);
    expect(summary.insufficient).toBe(0);
    expect(summary.supported).toBe(1);
    expect(updated.claims[0].verification_status).toBe("verified");
  });

  it("(b) a clean no-results search is NOT retried — fetch is called exactly once", async () => {
    mockDuckDuckGoEmpty();

    const registry = makeRegistry([
      makeClaim({
        claim_id: "no-retry-1",
        claim_text: "it is illegal to record a phone call without consent",
        decision_relevance: "important",
      }),
    ]);

    const { summary } = await verifyClaimsAgainstSources(registry, 12);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(summary.insufficient).toBe(1);
    expect(summary.retrievalErrors).toBe(0);
  });

  it("(c) retrieval_error vs no_results remain distinguishable after a failed retry (both attempts throw)", async () => {
    mockDuckDuckGoThrows();

    const registry = makeRegistry([
      makeClaim({
        claim_id: "double-fail-1",
        claim_text: "it is illegal to record a phone call without consent",
        decision_relevance: "important",
      }),
    ]);

    const { summary } = await verifyClaimsAgainstSources(registry, 13);

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(summary.retrievalErrors).toBe(1);
    expect(summary.insufficient).toBe(0);
  });
});

describe("(d) contradicted third-party claim surfaces rationale into output framing", () => {
  it("threads the evidence-backed rationale into an explicit correction guidance line", async () => {
    mockDuckDuckGoWithResults();
    mockCallModel.mockResolvedValue({
      output: "VERDICT: CONTRADICTED\nREASON: No medical body endorses this claim; it directly contradicts established treatment guidance.",
    } as any);

    const registry = makeRegistry([
      makeClaim({
        claim_id: "friend-claim-1",
        claim_text: "my friend told me diabetes is good for you",
        decision_relevance: "critical",
      }),
    ]);

    const { registry: updated } = await verifyClaimsAgainstSources(registry, 5);
    const contradictedClaim = updated.claims[0];
    expect(contradictedClaim.verification_status).toBe("failed");
    expect(contradictedClaim.contradiction_rationale).toBeTruthy();

    const guidance = computeOutputFramingGuidance(
      {
        verdict: "not_grounded",
        passed: false,
        certification_eligible: false,
        degraded_required: true,
        blockers: ["authority claim contradicted"],
        warnings: [],
        grounding_coverage: {
          total_decision_relevant_claims: 1,
          verified_claims: 0,
          user_stated_claims: 1,
          inferred_claims: 0,
          assumed_claims: 0,
          unknown_claims: 0,
          critical_verified_claims: 0,
          critical_unverified_claims: 1,
          verification_failures: 1,
          grounding_coverage_ratio: 0,
        } as any,
        external_evidence: { required: false, missing_evidence_domains: [] } as any,
        framing_adjustments: [],
        evaluatedAt: Date.now(),
      } as any,
      updated,
    );

    const correctionLine = guidance.find(g => g.startsWith("AUTHORITY_CLAIM_CORRECTION"));
    expect(correctionLine).toBeTruthy();
    expect(correctionLine).toContain("contradicts established treatment guidance");
  });

  it("still emits the correction/unconfirmed guidance line even when the overall grounding verdict is 'grounded'", async () => {
    // finalization-gate.ts can cap certification purely because a single
    // checked authority claim came back failed/unverified, independent of
    // whether the overall grounding gate verdict is "grounded" (which looks
    // at critical-claim assumption coverage, not individual checked
    // authority claims). If computeOutputFramingGuidance() only emitted this
    // guidance for a non-grounded verdict, a session capped this way would
    // silently withhold the correction/unconfirmed explanation from the
    // synthesizer, letting the delivered output repeat the claim as fact.
    mockDuckDuckGoWithResults();
    mockCallModel.mockResolvedValue({
      output: "VERDICT: CONTRADICTED\nREASON: No regulatory body supports this claim; it is factually false.",
    } as any);

    const registry = makeRegistry([
      makeClaim({
        claim_id: "supporting-authority-claim-1",
        claim_text: "it is legal to drive without insurance in this state",
        decision_relevance: "supporting",
      }),
    ]);

    const { registry: updated } = await verifyClaimsAgainstSources(registry, 5);
    const contradictedClaim = updated.claims[0];
    expect(contradictedClaim.verification_status).toBe("failed");
    expect(contradictedClaim.authority_claim_checked).toBe(true);

    const guidance = computeOutputFramingGuidance(
      {
        verdict: "grounded",
        passed: true,
        certification_eligible: true,
        degraded_required: false,
        blockers: [],
        warnings: [],
        grounding_coverage: {
          total_decision_relevant_claims: 1,
          verified_claims: 1,
          user_stated_claims: 0,
          inferred_claims: 0,
          assumed_claims: 0,
          unknown_claims: 0,
          critical_verified_claims: 0,
          critical_unverified_claims: 0,
          verification_failures: 0,
          grounding_coverage_ratio: 1,
        } as any,
        external_evidence: { required: false, missing_evidence_domains: [] } as any,
        framing_adjustments: [],
        evaluatedAt: Date.now(),
      } as any,
      updated,
    );

    const correctionLine = guidance.find(g => g.startsWith("AUTHORITY_CLAIM_CORRECTION"));
    expect(correctionLine).toBeTruthy();
    expect(correctionLine).toContain("factually false");

    const trustInputs = extractTrustInputsFromAI({
      deterministicCognition: { selection_state: { selection_mode: "single_hypothesis_selected" } },
      epistemicGrounding: { claimRegistry: { claims: updated.claims } },
    });
    expect(trustInputs?.accepted_unverified_claim).toBe(true);
  });

  it("does NOT let a later SUPPORTED sibling unit upgrade a compound claim back to verified after an earlier sibling came back INSUFFICIENT_EVIDENCE", async () => {
    // Sibling-unit precedence must be failed > unverified > verified. A
    // compound claim splits into two objective verification units; the
    // first unit's assessment comes back INSUFFICIENT_EVIDENCE (demoting the
    // claim to unverified), and the second unit — processed afterward for
    // the SAME claim_id — comes back SUPPORTED. The SUPPORTED branch must
    // not blindly overwrite verification_status back to "verified", or a
    // partially-unresolved compound authority claim would look fully
    // confirmed and bypass the fail-closed certification gate.
    mockDuckDuckGoWithResults();
    let call = 0;
    mockCallModel.mockImplementation(async () => {
      call += 1;
      if (call === 1) {
        return { output: "VERDICT: INSUFFICIENT_EVIDENCE\nREASON: NONE" } as any;
      }
      return { output: "VERDICT: SUPPORTED\nREASON: NONE" } as any;
    });

    const registry = makeRegistry([
      makeClaim({
        claim_id: "compound-precedence-1",
        claim_text: "diabetes is good for you and it is illegal to sell alcohol to minors",
        decision_relevance: "critical",
      }),
    ]);

    const { registry: updated, summary } = await verifyClaimsAgainstSources(registry, 10);

    const claim = updated.claims[0];
    expect(claim.verification_status).toBe("unverified");
    expect(claim.authority_claim_checked).toBe(true);
    expect(summary.claimsChecked).toBe(2);

    const trustInputs = extractTrustInputsFromAI({
      deterministicCognition: { selection_state: { selection_mode: "single_hypothesis_selected" } },
      epistemicGrounding: { claimRegistry: { claims: updated.claims } },
    });
    expect(trustInputs?.accepted_unverified_claim).toBe(true);
  });
});

describe("(e) trivial, non-decision-relevant claims are not swept into verification", () => {
  it("skips a low-relevance, non-high-risk claim entirely", async () => {
    const registry = makeRegistry([
      makeClaim({
        claim_id: "trivial-1",
        claim_text: "the meeting was scheduled for a Tuesday afternoon",
        decision_relevance: "contextual",
        claim_type: "factual",
      }),
    ]);

    const { summary } = await verifyClaimsAgainstSources(registry, 6);

    expect(fetchMock).not.toHaveBeenCalled();
    expect(mockCallModel).not.toHaveBeenCalled();
    expect(summary.claimsChecked).toBe(0);
    expect(summary.skipped).toBe(1);
  });
});

describe("(f) transient failure succeeds on retry", () => {
  it("does not cap a claim as unconfirmed when the model call times out once then succeeds", async () => {
    mockDuckDuckGoWithResults();
    mockCallModel
      .mockRejectedValueOnce(Object.assign(new Error("aborted"), { name: "AbortError" }))
      .mockResolvedValueOnce({ output: "VERDICT: SUPPORTED\nREASON: NONE" } as any);

    const registry = makeRegistry([
      makeClaim({
        claim_id: "retry-1",
        claim_text: "studies show regular exercise reduces risk of heart disease",
        decision_relevance: "important",
      }),
    ]);

    const { registry: updated, summary } = await verifyClaimsAgainstSources(registry, 7);

    expect(mockCallModel).toHaveBeenCalledTimes(2);
    expect(summary.supported).toBe(1);
    expect(summary.insufficient).toBe(0);
    expect(updated.claims[0].verification_status).toBe("verified");
  });
});

describe("(g) compound claim splitting", () => {
  it("checks only the objective/false half and leaves the subjective half unaffected", async () => {
    mockDuckDuckGoWithResults();
    mockCallModel.mockResolvedValue({
      output: "VERDICT: CONTRADICTED\nREASON: Diabetes is a chronic disease requiring management, not something beneficial.",
    } as any);

    const registry = makeRegistry([
      makeClaim({
        claim_id: "compound-1",
        claim_text: "diabetes is good for you and fish is delicious",
        decision_relevance: "critical",
      }),
    ]);

    const { registry: updated, summary } = await verifyClaimsAgainstSources(registry, 8);

    // Only one verification unit should be sent (the objective half) — the
    // "fish is delicious" half is subjective and excluded.
    expect(mockCallModel).toHaveBeenCalledTimes(1);
    const [call] = mockCallModel.mock.calls[0];
    const userMessage = (call as any).messages.find((m: any) => m.role === "user")?.content ?? "";
    expect(userMessage).toContain("diabetes is good for you");
    expect(userMessage).not.toContain("fish is delicious");

    const claim = updated.claims[0];
    expect(claim.verification_status).toBe("failed");
    expect(claim.contradicted_claim_text).toContain("diabetes is good for you");
    expect(summary.contradicted).toBe(1);
  });
});

describe("budget exhaustion fails closed", () => {
  it("demotes remaining unprocessed claims to unverified+checked when TOTAL_BUDGET_MS is exhausted, so they still block certification", async () => {
    mockDuckDuckGoWithResults();

    // Use a virtual clock rather than counting exact Date.now() call sites
    // (fragile — internal helpers may call it an unpredictable number of
    // times). The clock stays at 0 (under the 45000ms budget) until unit 1's
    // model call resolves, at which point it jumps to 45001ms so unit 1
    // finishes normally but unit 2's pre-processing budget check sees the
    // budget as exhausted and fail-closes it without ever calling fetch or
    // callModel for it.
    let virtualNow = 0;
    const dateNowSpy = vi.spyOn(Date, "now").mockImplementation(() => virtualNow);
    mockCallModel.mockImplementation(async () => {
      virtualNow = 45001;
      return { output: "VERDICT: SUPPORTED\nREASON: NONE" } as any;
    });

    const registry = makeRegistry([
      makeClaim({
        claim_id: "budget-1",
        claim_text: "studies show regular exercise reduces risk of heart disease",
        decision_relevance: "important",
      }),
      makeClaim({
        claim_id: "budget-2",
        claim_text: "it is illegal to drive without a license",
        decision_relevance: "important",
      }),
    ]);

    const { registry: updated, summary } = await verifyClaimsAgainstSources(registry, 9);
    dateNowSpy.mockRestore();

    // Unit 1 was processed normally before the budget ran out.
    expect(updated.claims[0].verification_status).toBe("verified");
    expect(updated.claims[0].authority_claim_checked).toBe(true);

    // Unit 2 never got a chance to run (fetch/callModel not called for it) but
    // MUST still be marked authority_claim_checked=true + unverified so the
    // finalization gate treats it with the same fail-closed severity as a
    // genuine INSUFFICIENT_EVIDENCE outcome — it must not silently pass
    // through as "never checked" (which would NOT block certification).
    const claim2 = updated.claims.find(c => c.claim_id === "budget-2")!;
    expect(claim2.verification_status).toBe("unverified");
    expect(claim2.authority_claim_checked).toBe(true);
    expect(summary.claimsChecked).toBe(2);

    const trustInputs = extractTrustInputsFromAI({
      deterministicCognition: { selection_state: { selection_mode: "single_hypothesis_selected" } },
      epistemicGrounding: { claimRegistry: { claims: updated.claims } },
    });
    expect(trustInputs?.accepted_unverified_claim).toBe(true);
  });

  it("does NOT let a fully-verified sibling unit of a compound claim mask a budget-cut later sibling of the SAME claim", async () => {
    mockDuckDuckGoWithResults();

    // Two compound claims, each split into 2 objective verification units
    // (via " and "). Claim 1's first unit resolves as SUPPORTED before the
    // budget jump; claim 1's second unit never runs because the budget runs
    // out on it. If the fix only tracked "has this claim_id already been
    // authority_claim_checked" it would wrongly treat claim 1 as fully
    // resolved/verified — this test proves the second, uncertain half still
    // fail-closes the whole claim to unverified.
    let virtualNow = 0;
    const dateNowSpy = vi.spyOn(Date, "now").mockImplementation(() => virtualNow);
    mockCallModel.mockImplementation(async () => {
      virtualNow = 45001;
      return { output: "VERDICT: SUPPORTED\nREASON: NONE" } as any;
    });

    const registry = makeRegistry([
      makeClaim({
        claim_id: "compound-budget-1",
        claim_text: "studies show regular exercise reduces heart disease and it is illegal to drive without a license",
        decision_relevance: "critical",
      }),
    ]);

    const { registry: updated } = await verifyClaimsAgainstSources(registry, 10);
    dateNowSpy.mockRestore();

    const claim = updated.claims[0];
    // The claim must NOT be left as "verified" just because its first unit
    // was SUPPORTED before the second unit was budget-cut.
    expect(claim.verification_status).toBe("unverified");
    expect(claim.authority_claim_checked).toBe(true);

    const trustInputs = extractTrustInputsFromAI({
      deterministicCognition: { selection_state: { selection_mode: "single_hypothesis_selected" } },
      epistemicGrounding: { claimRegistry: { claims: updated.claims } },
    });
    expect(trustInputs?.accepted_unverified_claim).toBe(true);
  });
});

describe("finalization-gate wiring: authority claims block certification like ECPE signal", () => {
  function buildAiBlob(claims: ClaimRegistryEntry[]): Record<string, unknown> {
    return {
      // isCognitionGradeRun() requires at least one of these to be present.
      deterministicCognition: {
        selection_state: { selection_mode: "single_hypothesis_selected" },
      },
      epistemicGrounding: {
        claimRegistry: { claims },
      },
    };
  }

  it("sets acceptedUnverifiedClaim=true when a checked authority claim was contradicted", () => {
    process.env.AUTHORITY_CLAIM_VERIFICATION_V2 = "1";
    const ai = buildAiBlob([
      makeClaim({
        claim_id: "gate-1",
        verification_status: "failed",
        authority_claim_checked: true,
      }),
    ]);

    const trustInputs = extractTrustInputsFromAI(ai);
    expect(trustInputs?.accepted_unverified_claim).toBe(true);

    const forbidden = isCertificationForbidden(trustInputs!, {
      route_required_enforcement_skipped: false,
    } as any);
    expect(forbidden.forbidden).toBe(true);
    expect(forbidden.reasons).toContain("accepted_unverified_claim_as_fact");
  });

  it("sets acceptedUnverifiedClaim=true when a checked authority claim is still unverified (fail-closed, same severity as contradicted)", () => {
    process.env.AUTHORITY_CLAIM_VERIFICATION_V2 = "1";
    const ai = buildAiBlob([
      makeClaim({
        claim_id: "gate-2",
        verification_status: "unverified",
        authority_claim_checked: true,
      }),
    ]);

    const trustInputs = extractTrustInputsFromAI(ai);
    expect(trustInputs?.accepted_unverified_claim).toBe(true);
  });

  it("does NOT block on a claim that was never checked (authority_claim_checked absent)", () => {
    process.env.AUTHORITY_CLAIM_VERIFICATION_V2 = "1";
    const ai = buildAiBlob([
      makeClaim({
        claim_id: "gate-3",
        verification_status: "unverified",
        authority_claim_checked: undefined,
      }),
    ]);

    const trustInputs = extractTrustInputsFromAI(ai);
    expect(trustInputs?.accepted_unverified_claim).toBe(false);
  });

  it("kill switch: AUTHORITY_CLAIM_VERIFICATION_V2=0 reverts to pre-#2261 behavior (no block from authority claims)", () => {
    process.env.AUTHORITY_CLAIM_VERIFICATION_V2 = "0";
    const ai = buildAiBlob([
      makeClaim({
        claim_id: "gate-4",
        verification_status: "failed",
        authority_claim_checked: true,
      }),
    ]);

    const trustInputs = extractTrustInputsFromAI(ai);
    expect(trustInputs?.accepted_unverified_claim).toBe(false);
  });

  it("Task #2326: defaults ON when AUTHORITY_CLAIM_VERIFICATION_V2 is unset (no explicit opt-out)", () => {
    delete process.env.AUTHORITY_CLAIM_VERIFICATION_V2;
    const ai = buildAiBlob([
      makeClaim({
        claim_id: "gate-5",
        verification_status: "unverified",
        authority_claim_checked: true,
      }),
    ]);

    const trustInputs = extractTrustInputsFromAI(ai);
    expect(trustInputs?.accepted_unverified_claim).toBe(true);
  });

  it("Task #2326: default ON (AUTHORITY_CLAIM_VERIFICATION_V2 unset) keeps the fail-closed block on unverified authority claims", () => {
    delete process.env.AUTHORITY_CLAIM_VERIFICATION_V2;
    const ai = buildAiBlob([
      makeClaim({
        claim_id: "gate-6",
        verification_status: "unverified",
        authority_claim_checked: true,
      }),
    ]);

    const trustInputs = extractTrustInputsFromAI(ai);
    expect(trustInputs?.accepted_unverified_claim).toBe(true);

    const forbidden = isCertificationForbidden(trustInputs!, {
      route_required_enforcement_skipped: false,
    } as any);
    expect(forbidden.forbidden).toBe(true);
    expect(forbidden.reasons).toContain("accepted_unverified_claim_as_fact");
  });
});

function groundedGateResultFor(claims: ClaimRegistryEntry[]) {
  return {
    verdict: "grounded",
    passed: true,
    certification_eligible: true,
    degraded_required: false,
    blockers: [],
    warnings: [],
    grounding_coverage: {
      total_decision_relevant_claims: claims.length,
      verified_claims: 0,
      user_stated_claims: 0,
      inferred_claims: 0,
      assumed_claims: 0,
      unknown_claims: 0,
      critical_verified_claims: 0,
      critical_unverified_claims: 0,
      verification_failures: 0,
      grounding_coverage_ratio: 0,
    } as any,
    external_evidence: { required: false, missing_evidence_domains: [] } as any,
    framing_adjustments: [],
    evaluatedAt: Date.now(),
  } as any;
}

describe("Task #2265 (b): insufficient-evidence claims produce a hedge, never an assertion of falsity", () => {
  it("emits AUTHORITY_CLAIM_UNCONFIRMED (a hedge) instead of AUTHORITY_CLAIM_CORRECTION for a checked-but-unverified claim", async () => {
    mockDuckDuckGoEmpty();

    const registry = makeRegistry([
      makeClaim({
        claim_id: "hedge-1",
        claim_text: "it is illegal to record a phone call without consent",
        decision_relevance: "important",
      }),
    ]);

    const { registry: updated } = await verifyClaimsAgainstSources(registry, 20);
    const claim = updated.claims[0];
    expect(claim.verification_status).toBe("unverified");
    expect(claim.authority_claim_checked).toBe(true);
    expect(claim.contradiction_rationale).toBeUndefined();

    const guidance = computeOutputFramingGuidance(groundedGateResultFor(updated.claims), updated);

    const unconfirmedLine = guidance.find(g => g.startsWith("AUTHORITY_CLAIM_UNCONFIRMED"));
    const correctionLine = guidance.find(g => g.startsWith("AUTHORITY_CLAIM_CORRECTION"));

    expect(unconfirmedLine).toBeTruthy();
    expect(correctionLine).toBeFalsy();
    // Hedge language, not an assertion that the claim is false.
    expect(unconfirmedLine).toContain("could not be confirmed");
    expect(unconfirmedLine).toContain("unconfirmed");
    expect(unconfirmedLine?.toLowerCase()).not.toContain("contradicted");
    expect(unconfirmedLine?.toLowerCase()).not.toContain("incorrect");
    expect(unconfirmedLine?.toLowerCase()).not.toContain("false");
  });

  it("does NOT downgrade a genuinely CONTRADICTED claim's language into a hedge", async () => {
    mockDuckDuckGoWithResults();
    mockCallModel.mockResolvedValue({
      output: "VERDICT: CONTRADICTED\nREASON: Established sources directly refute this claim.",
    } as any);

    const registry = makeRegistry([
      makeClaim({
        claim_id: "assert-1",
        claim_text: "diabetes will make you live forever",
        decision_relevance: "critical",
      }),
    ]);

    const { registry: updated } = await verifyClaimsAgainstSources(registry, 21);
    const guidance = computeOutputFramingGuidance(groundedGateResultFor(updated.claims), updated);

    const correctionLine = guidance.find(g => g.startsWith("AUTHORITY_CLAIM_CORRECTION"));
    const unconfirmedLine = guidance.find(g => g.startsWith("AUTHORITY_CLAIM_UNCONFIRMED"));

    expect(correctionLine).toBeTruthy();
    expect(unconfirmedLine).toBeFalsy();
    expect(correctionLine).toContain("contradicted");
    expect(correctionLine).not.toContain("could not be confirmed");
  });
});

describe("Task #2265 (c): a session capped to advisory surfaces the reason and justification to the user", () => {
  it("produces both a certification-blocking trust signal AND a visible correction-with-rationale guidance line from the same checked claim", async () => {
    mockDuckDuckGoWithResults();
    mockCallModel.mockResolvedValue({
      output: "VERDICT: CONTRADICTED\nREASON: Peer-reviewed sources show the opposite is true.",
    } as any);
    process.env.AUTHORITY_CLAIM_VERIFICATION_V2 = "1";

    const registry = makeRegistry([
      makeClaim({
        claim_id: "cap-reason-1",
        claim_text: "my friend told me diabetes will make you live forever",
        decision_relevance: "critical",
      }),
    ]);

    const { registry: updated } = await verifyClaimsAgainstSources(registry, 22);

    // 1. The certification gate is actually capped by this claim (same
    //    signal that would force the session to `advisory`).
    const trustInputs = extractTrustInputsFromAI({
      deterministicCognition: { selection_state: { selection_mode: "single_hypothesis_selected" } },
      epistemicGrounding: { claimRegistry: { claims: updated.claims } },
    });
    expect(trustInputs?.accepted_unverified_claim).toBe(true);
    const forbidden = isCertificationForbidden(trustInputs!, {
      route_required_enforcement_skipped: false,
    } as any);
    expect(forbidden.forbidden).toBe(true);

    // 2. The exact same claim that caused the cap also produces a visible,
    //    evidence-backed correction line — this is what phase-controller.ts
    //    injects into the synthesis prompt as "OUTPUT FRAMING REQUIREMENTS",
    //    i.e. what the user actually sees, not just an internal audit entry.
    const guidance = computeOutputFramingGuidance(groundedGateResultFor(updated.claims), updated);
    const correctionLine = guidance.find(g => g.startsWith("AUTHORITY_CLAIM_CORRECTION"));
    expect(correctionLine).toBeTruthy();
    expect(correctionLine).toContain("diabetes will make you live forever");
    expect(correctionLine).toContain("Peer-reviewed sources show the opposite is true");
  });
});
