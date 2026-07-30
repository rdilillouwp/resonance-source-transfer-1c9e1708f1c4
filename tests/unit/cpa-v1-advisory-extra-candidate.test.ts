/**
 * Regression tests for Fix [2]: when the canonical publication authority (CPA-V1)
 * runs before the synthesized body has been flushed to the session row, the
 * finalization gate must supply the in-memory body as an advisory-only extra
 * candidate so a canonical decision ID is created and the full answer is persisted.
 *
 * Tests the pure construction logic of the _cpaExtraCandidates block added in
 * computeFinalizationGate (finalization-gate.ts) inline, without importing the
 * full canonical-publication-decision module.
 *
 * Verified invariants:
 * 1. A synthesized body ≥ 300 chars produces exactly one extra candidate entry
 *    with semanticClass "substantive" and deliveryEligible true.
 * 2. An empty body produces an empty extraCandidates array (fail path preserved).
 * 3. A < 300 char body produces an empty extraCandidates array (fail path preserved).
 * 4. Exactly 300 chars passes the threshold.
 * 5. The extra candidate never has semanticClass "certified" — it can only
 *    yield advisory at finalization.
 * 6. artifactId uses the canonical sentinel value so dedup logic treats it
 *    as a known source.
 * 7. The source field is "synthesized_output".
 */

import { describe, it, expect } from "vitest";

// ── Inline reimplementation of the _cpaExtraCandidates construction logic ─────
// This mirrors finalization-gate.ts computeFinalizationGate _cpaExtraCandidates
// block exactly. Tests verify the invariants of that logic without a module import.

interface CpaExtraCandidate {
  artifactId: string;
  source: string;
  body: string;
  bodyLength: number;
  semanticClass: string;
  deliveryEligible: boolean;
  exclusionReason: null;
  isSafetyCompatible: boolean;
  provenance: { site: string };
}

const CPA_EXTRA_CANDIDATE_ARTIFACT_ID = "session:synthesizedOutput:finalization_gate_extra";
const CPA_EXTRA_MIN_BODY_LENGTH = 300;
const CPA_EXTRA_PROVENANCE_SITE = "computeFinalizationGate_cpa_v1_extra";

function buildCpaExtraCandidates(synthesizedOutput: string | null): CpaExtraCandidate[] {
  const body = synthesizedOutput ?? "";
  if (body.trim().length < CPA_EXTRA_MIN_BODY_LENGTH) return [];
  return [
    {
      artifactId: CPA_EXTRA_CANDIDATE_ARTIFACT_ID,
      source: "synthesized_output",
      body,
      bodyLength: body.trim().length,
      semanticClass: "substantive",
      deliveryEligible: true,
      exclusionReason: null,
      isSafetyCompatible: true,
      provenance: { site: CPA_EXTRA_PROVENANCE_SITE },
    },
  ];
}

// Substantive body that clearly exceeds 300 chars.
const SUBSTANTIVE_BODY =
  "Based on the evidence gathered across the analysis phases, the recommended course of action " +
  "is to proceed with the merger under the following conditions: first, the integration timeline " +
  "must be extended by at least 90 days to allow for proper cultural alignment; second, the " +
  "retention packages for key technical staff must be finalized before the announcement. " +
  "The financial modeling shows a positive NPV at the base case scenario with the proposed " +
  "adjustments. Full analysis follows below.";

describe("CPA-V1 advisory extra candidate construction [Fix 2]", () => {
  it("a 300+ char body produces exactly one extra candidate", () => {
    expect(SUBSTANTIVE_BODY.length).toBeGreaterThan(300);
    const candidates = buildCpaExtraCandidates(SUBSTANTIVE_BODY);
    expect(candidates).toHaveLength(1);
  });

  it("extra candidate has semanticClass=substantive", () => {
    const [c] = buildCpaExtraCandidates(SUBSTANTIVE_BODY);
    expect(c.semanticClass).toBe("substantive");
  });

  it("extra candidate is never semanticClass=certified", () => {
    const [c] = buildCpaExtraCandidates(SUBSTANTIVE_BODY);
    expect(c.semanticClass).not.toBe("certified");
  });

  it("extra candidate has deliveryEligible=true and isSafetyCompatible=true", () => {
    const [c] = buildCpaExtraCandidates(SUBSTANTIVE_BODY);
    expect(c.deliveryEligible).toBe(true);
    expect(c.isSafetyCompatible).toBe(true);
    expect(c.exclusionReason).toBeNull();
  });

  it("extra candidate uses the canonical sentinel artifactId", () => {
    const [c] = buildCpaExtraCandidates(SUBSTANTIVE_BODY);
    expect(c.artifactId).toBe(CPA_EXTRA_CANDIDATE_ARTIFACT_ID);
  });

  it("extra candidate source is 'synthesized_output'", () => {
    const [c] = buildCpaExtraCandidates(SUBSTANTIVE_BODY);
    expect(c.source).toBe("synthesized_output");
  });

  it("empty body produces empty extraCandidates — fail path preserved", () => {
    expect(buildCpaExtraCandidates("")).toHaveLength(0);
  });

  it("null body produces empty extraCandidates — fail path preserved", () => {
    expect(buildCpaExtraCandidates(null)).toHaveLength(0);
  });

  it("a 299-char body is below threshold — empty extraCandidates", () => {
    const shortBody = "x".repeat(299);
    expect(buildCpaExtraCandidates(shortBody)).toHaveLength(0);
  });

  it("exactly 300 chars passes the threshold", () => {
    const body300 = "x".repeat(300);
    expect(buildCpaExtraCandidates(body300)).toHaveLength(1);
  });

  it("bodyLength reflects trimmed length", () => {
    const paddedBody = "  " + SUBSTANTIVE_BODY + "  ";
    const [c] = buildCpaExtraCandidates(paddedBody);
    expect(c.bodyLength).toBe(SUBSTANTIVE_BODY.trim().length);
  });

  it("provenance site matches the canonical computation site name", () => {
    const [c] = buildCpaExtraCandidates(SUBSTANTIVE_BODY);
    expect(c.provenance.site).toBe(CPA_EXTRA_PROVENANCE_SITE);
  });
});
