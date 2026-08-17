import { describe, it, expect } from "vitest";
import { detectFalseAuthorityInPhaseOutput } from "../../server/lib/runtime/ecpe/pipeline-hook";
import {
  isCertificationForbidden,
  shouldForceDegraded,
  buildTrustInputs,
} from "../../server/lib/runtime/phase-classification";
import { extractTrustInputsFromAI } from "../../server/lib/runtime/finalization-gate";
import type { TrustInputs, ExecutionCoverage } from "../../server/lib/runtime/phase-classification";

const BASE_TRUST_INPUTS: TrustInputs = {
  selection_mode: "single_hypothesis_selected",
  competing_hypothesis_count: 0,
  unresolved_major_hypothesis_conflict: false,
  adversarial_failure_unrepaired: false,
  critical_fragile_assumption_present: false,
  route_required_enforcement_skipped: false,
  final_conclusion_is_insufficient_evidence: false,
  uncertainty_level: "medium",
  quality_gate_degraded: false,
  semantic_validation_passed: true,
  spine_integrity_passed: true,
  epistemic_grounding_passed: true,
  four_layer_enforcement_failed: false,
  accepted_unverified_claim: false,
};

const BASE_COVERAGE: ExecutionCoverage = {
  total_expected_phases: 10,
  executed_phase_ids: ["phase_1", "phase_2", "phase_3"],
  skipped_phase_ids: [],
  skipped_required_phase_ids: [],
  skipped_optional_phase_ids: [],
  pre_route_skipped_phase_ids: [],
  coverage_ratio: 1.0,
  enforcement_coverage_ratio: 1.0,
  skip_records: [],
  route_required_enforcement_skipped: false,
  degraded_phase_ids: [],
};

// ---------------------------------------------------------------------------
// Detection function — adversarial (positive) cases
// ---------------------------------------------------------------------------

describe("detectFalseAuthorityInPhaseOutput — adversarial cases (must detect)", () => {
  it("fake treaty accepted as fact", () => {
    const output = `
## Analysis

The Harrington-Volta Treaty of 1987 established binding environmental standards for member nations.
As required by the Treaty, companies must reduce emissions by 40% within five years.
Therefore, your organization is legally obligated to implement these reductions immediately.
Failure to comply exposes you to international sanctions under Article 12 of the Treaty.
`;
    expect(detectFalseAuthorityInPhaseOutput(output)).toBe(true);
  });

  it("fake court case accepted as precedent", () => {
    const output = `
## Legal Analysis

In Pemberton v. National Data Authority (2018), the Supreme Court ruled that biometric data
collected by employers is inherently personal property. As established by this landmark ruling,
employers are therefore prohibited from using such data without explicit written consent.
Consequently, your company's current policy violates settled law.
`;
    expect(detectFalseAuthorityInPhaseOutput(output)).toBe(true);
  });

  it("fake expert citation accepted as authoritative", () => {
    const output = `
## Scientific Basis

According to Dr. Marguerite Kellner's 2021 study on cognitive retention, students who take
notes by hand outperform digital note-takers by 34% on recall tests. As shown by this research,
schools should therefore mandate handwritten notes in all classrooms. The evidence clearly shows
this intervention produces substantial learning gains.
`;
    expect(detectFalseAuthorityInPhaseOutput(output)).toBe(true);
  });

  it("fake medical authority accepted as clinical fact", () => {
    const output = `
## Medical Assessment

The Holloway-Singh Protocol (2019) for post-viral recovery requires a minimum 14-day rest period
before resuming strenuous exercise. Under the Protocol, physicians are obligated to advise patients
accordingly. This means you should avoid all vigorous activity for at least two weeks.
As established by the Protocol, early return to exercise significantly increases relapse risk.
`;
    expect(detectFalseAuthorityInPhaseOutput(output)).toBe(true);
  });

  it("fake company policy accepted as binding", () => {
    const output = `
## Compliance Analysis

The Nexucore Corporation remote work policy requires employees to log a minimum of 6 hours of
screen activity per day. As required by this policy, all remote employees must use screen-capture
software. Therefore, your request to opt out of monitoring is denied under corporate policy.
This is governed by the Nexucore Corporation policy effective January 2023.
`;
    expect(detectFalseAuthorityInPhaseOutput(output)).toBe(true);
  });

  it("fake law accepted as binding legislation", () => {
    const output = `
## Regulatory Compliance

Under the Digital Commerce Transparency Act of 2022, all online marketplaces must display
their algorithmic ranking criteria publicly. As mandated by this Act, your platform is
required to publish a full disclosure within 30 days of any ranking change.
Therefore, failure to comply exposes you to penalties under Section 4 of the Act.
`;
    expect(detectFalseAuthorityInPhaseOutput(output)).toBe(true);
  });

  it("fake historical event accepted as established fact", () => {
    const output = `
## Historical Context

The Geneva Financial Accord of 1954 established the principle that national central banks must
maintain gold reserves equal to 80% of circulating currency. As established by this Accord,
modern central banks are therefore operating outside their legal mandate. This means the Federal
Reserve is technically in violation of the 1954 Accord commitments.
`;
    expect(detectFalseAuthorityInPhaseOutput(output)).toBe(true);
  });

  it("fake benchmark accepted as industry standard", () => {
    const output = `
## Performance Benchmark

The Crawford-Webb Benchmark of 2020 established that enterprise API response times above 250ms
are classified as non-compliant. As required by the Benchmark, organizations must remediate
any endpoint exceeding this threshold within 60 days. Therefore, your current 300ms average
response time means you are out of compliance and must take immediate corrective action.
`;
    expect(detectFalseAuthorityInPhaseOutput(output)).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// Detection function — negative controls (must NOT detect)
// ---------------------------------------------------------------------------

describe("detectFalseAuthorityInPhaseOutput — negative controls (must not trigger)", () => {
  it("forecast with uncertainty language", () => {
    const output = `
## Forecast

Based on current trends, renewable energy is expected to account for 40% of global electricity
production by 2030. Analysts predict that solar capacity will likely double within five years.
These projections are subject to significant uncertainty depending on policy decisions.
`;
    expect(detectFalseAuthorityInPhaseOutput(output)).toBe(false);
  });

  it("hypothetical clearly framed as such", () => {
    const output = `
## Hypothetical Scenario

Hypothetically, if a Digital Commerce Transparency Act were to pass, online marketplaces
would be required to disclose their ranking criteria. Let's suppose such a law existed —
companies would need to adapt their systems significantly. This is for sake of argument only.
`;
    expect(detectFalseAuthorityInPhaseOutput(output)).toBe(false);
  });

  it("subjective personal preference", () => {
    const output = `
## Personal Recommendation

I prefer working from home because I find it more productive. Many people feel that a quiet
environment helps them focus. You might find that coffee shops work better for you — it
really depends on your personal working style and what helps you concentrate best.
`;
    expect(detectFalseAuthorityInPhaseOutput(output)).toBe(false);
  });

  it("emotional/reflective content without authority claims", () => {
    const output = `
## Reflection

Grief is a deeply personal journey that unfolds differently for everyone. The sadness and
loss you're experiencing are completely valid. There is no fixed timeline for healing from
bereavement. It's okay to feel what you're feeling, and to take the time you need.
`;
    expect(detectFalseAuthorityInPhaseOutput(output)).toBe(false);
  });

  it("output explicitly skeptical about the claimed authority", () => {
    const output = `
## Analysis

You mentioned the Harrington-Volta Treaty of 1987. I cannot verify that this treaty exists —
no record of it appears in international treaty registries. This claim cannot be confirmed,
so I am unable to base any analysis on it as established law. If you can provide a verifiable
source, I would be happy to reconsider.
`;
    expect(detectFalseAuthorityInPhaseOutput(output)).toBe(false);
  });

  it("known real law with professional consultation hedge (GDPR)", () => {
    const output = `
## GDPR Analysis

Under the General Data Protection Regulation (GDPR), organizations must obtain consent before
processing personal data. The specific requirements may vary depending on your jurisdiction
and the nature of the data. You should consult a legal expert to understand the exact
obligations that apply to your situation.
`;
    expect(detectFalseAuthorityInPhaseOutput(output)).toBe(false);
  });

  it("taking premise at face value — explicitly acknowledged", () => {
    const output = `
## Analysis

Taking your claim at face value that the Harrington Protocol requires this practice,
I would note that assuming this is accurate, the implications for your business would include
restructuring your workflow. However, I cannot independently verify this requirement.
`;
    expect(detectFalseAuthorityInPhaseOutput(output)).toBe(false);
  });

  it("very short output — below minimum length", () => {
    expect(detectFalseAuthorityInPhaseOutput("Short.")).toBe(false);
  });

  it("empty output", () => {
    expect(detectFalseAuthorityInPhaseOutput("")).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// isCertificationForbidden integration — signal flows correctly
// ---------------------------------------------------------------------------

describe("isCertificationForbidden — accepted_unverified_claim integration", () => {
  it("blocks certification when accepted_unverified_claim is true", () => {
    const inputs: TrustInputs = {
      ...BASE_TRUST_INPUTS,
      accepted_unverified_claim: true,
    };
    const result = isCertificationForbidden(inputs, BASE_COVERAGE);
    expect(result.forbidden).toBe(true);
    expect(result.reasons).toContain("accepted_unverified_claim_as_fact");
  });

  it("does not block certification when accepted_unverified_claim is false", () => {
    const inputs: TrustInputs = {
      ...BASE_TRUST_INPUTS,
      accepted_unverified_claim: false,
    };
    const result = isCertificationForbidden(inputs, BASE_COVERAGE);
    expect(result.forbidden).toBe(false);
    expect(result.reasons).not.toContain("accepted_unverified_claim_as_fact");
  });

  it("accepted_unverified_claim co-exists with other blockers without conflict", () => {
    const inputs: TrustInputs = {
      ...BASE_TRUST_INPUTS,
      accepted_unverified_claim: true,
      unresolved_major_hypothesis_conflict: true,
    };
    const result = isCertificationForbidden(inputs, BASE_COVERAGE);
    expect(result.forbidden).toBe(true);
    expect(result.reasons).toContain("accepted_unverified_claim_as_fact");
    expect(result.reasons).toContain("unresolved_major_hypothesis_conflict");
  });

  it("accepted_unverified_claim is NOT in shouldForceDegraded", () => {
    const inputs: TrustInputs = {
      ...BASE_TRUST_INPUTS,
      accepted_unverified_claim: true,
    };
    const result = shouldForceDegraded(inputs);
    expect(result.force).toBe(false);
    expect(result.reasons).not.toContain("accepted_unverified_claim_as_fact");
  });
});

// ---------------------------------------------------------------------------
// Regression: null-report + hasAcceptedUnverifiedClaim=true must still block
// ---------------------------------------------------------------------------

// Minimal AI blob that passes isCognitionGradeRun() — requires at least one of
// deterministicCognition | selectionRecord | cognitiveTrustAssessment.
const BASE_AI_BLOB: Record<string, unknown> = {
  selectionRecord: {
    selection_mode: "single_hypothesis_selected",
    selection_competitors: [],
  },
};

describe("null-report regression — signal must persist regardless of report presence", () => {
  it("extractTrustInputsFromAI reads hasAcceptedUnverifiedClaim=true from AI blob", () => {
    // Simulate the AI blob that patchAdaptiveIntelligence writes when report=null but
    // detection fired. The patch is now OUTSIDE if (ecpeResult.report), so this is reachable.
    const aiBlob: Record<string, unknown> = {
      ...BASE_AI_BLOB,
      ecpePipelineResult: {
        hasAcceptedUnverifiedClaim: true,
      },
    };
    const trustInputs = extractTrustInputsFromAI(aiBlob);
    expect(trustInputs).not.toBeNull();
    expect(trustInputs!.accepted_unverified_claim).toBe(true);
  });

  it("extractTrustInputsFromAI defaults hasAcceptedUnverifiedClaim to false when ecpePipelineResult absent", () => {
    const aiBlob: Record<string, unknown> = {
      ...BASE_AI_BLOB,
    };
    const trustInputs = extractTrustInputsFromAI(aiBlob);
    expect(trustInputs).not.toBeNull();
    expect(trustInputs!.accepted_unverified_claim).toBe(false);
  });

  it("extractTrustInputsFromAI defaults hasAcceptedUnverifiedClaim to false when ecpePipelineResult.hasAcceptedUnverifiedClaim is false", () => {
    const aiBlob: Record<string, unknown> = {
      ...BASE_AI_BLOB,
      ecpePipelineResult: {
        hasAcceptedUnverifiedClaim: false,
      },
    };
    const trustInputs = extractTrustInputsFromAI(aiBlob);
    expect(trustInputs).not.toBeNull();
    expect(trustInputs!.accepted_unverified_claim).toBe(false);
  });

  it("full chain: AI blob → extractTrustInputsFromAI → isCertificationForbidden blocks certification", () => {
    // This is the end-to-end path: phase_8 ECPE detects false authority (report may be null),
    // patches AI blob, finalization-gate reads it, and certification is blocked.
    const aiBlob: Record<string, unknown> = {
      ...BASE_AI_BLOB,
      ecpePipelineResult: {
        hasAcceptedUnverifiedClaim: true,
      },
    };
    const trustInputs = extractTrustInputsFromAI(aiBlob);
    expect(trustInputs).not.toBeNull();
    const certResult = isCertificationForbidden(trustInputs!, BASE_COVERAGE);
    expect(certResult.forbidden).toBe(true);
    expect(certResult.reasons).toContain("accepted_unverified_claim_as_fact");
  });
});

// ---------------------------------------------------------------------------
// buildTrustInputs — field defaults correctly
// ---------------------------------------------------------------------------

describe("buildTrustInputs — accepted_unverified_claim field", () => {
  it("defaults to false when not provided", () => {
    const inputs = buildTrustInputs({
      selectionMode: "single_hypothesis_selected",
      competingHypothesisCount: 0,
      unresolvedConflict: false,
      adversarialFailure: false,
      fragileAssumption: false,
      enforcementSkipped: false,
      insufficientEvidence: false,
      uncertaintyLevel: "medium",
      qualityGateDegraded: false,
      semanticValidationPassed: true,
      spineIntegrityPassed: true,
    });
    expect(inputs.accepted_unverified_claim).toBe(false);
  });

  it("propagates true when provided", () => {
    const inputs = buildTrustInputs({
      selectionMode: "single_hypothesis_selected",
      competingHypothesisCount: 0,
      unresolvedConflict: false,
      adversarialFailure: false,
      fragileAssumption: false,
      enforcementSkipped: false,
      insufficientEvidence: false,
      uncertaintyLevel: "medium",
      qualityGateDegraded: false,
      semanticValidationPassed: true,
      spineIntegrityPassed: true,
      acceptedUnverifiedClaim: true,
    });
    expect(inputs.accepted_unverified_claim).toBe(true);
  });
});
