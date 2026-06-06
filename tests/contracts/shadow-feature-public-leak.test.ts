/**
 * Contract: shadow-feature emitters never leak hidden-by-design strings
 * into the assembled PublicResponse (Task #774).
 *
 * Hidden-by-design items per the behavior-contract spec:
 *   - canonical phase names ("phase_1", "phase_15b", "psych_3", "P5_…")
 *   - module names ("constraint-selection", "evidence-grounding", etc.)
 *   - layer/orchestration terms ("governor", "orchestrator", "pipeline",
 *     "executor", "registry", "sharpening", "synthesis", "scaffold",
 *     "hardlock")
 *   - scoring formulas ("coverage_ratio", "verification_failures", etc.)
 *   - branching logic ("if X >= Y", "branch", "gate", "feature flag")
 *
 * The benchmark corpus is a representative sweep of session shapes —
 * decision, advice, factual, ambiguous — across the three answerability
 * bands. Each fixture is fed shadow inputs that DELIBERATELY contain
 * leak strings; the test asserts the assembled PublicResponse contains
 * none of them.
 */

import { describe, it, expect } from "vitest";
import type { InternalAssessment } from "@shared/canonical-types";
import { assemblePublicResponseUnflagged, makePublicationAuthority } from "../../server/lib/runtime/output/public-response-assembler";
import {
  buildShadowAssessmentFields,
  isPublicSafe,
} from "../../server/lib/runtime/output/shadow-feature-emitters";

const FORBIDDEN_RE = [
  /\bphase[_\s-]?\d+/i,
  /\bpsych_\d+/i,
  /\bP\d{1,3}_[A-Z_]+/,
  /\b(governor|orchestrat\w*|executor|pipeline|registry|sharpening|synthesi[sz]\w*|scaffold\w*|hardlock\w*)/i,
  /\b(constraint[- ]selection|evidence[- ]grounding|self[- ]correction|inevitability[- ]evaluator|pre[- ]scan|hypothesis[- ]generator|cognitive[- ]model[- ]builder|adversarial[- ]challenge)/i,
  /\b(coverage[_ ]ratio|grounding[_ ]coverage|verification[_ ]failures|critical[_ ]unverified|contradiction[_ ]severity|conclusion[_ ]stability|answerability[_ ]band)/i,
  /\bfeature[- ]flag\b/i,
  /\b(if|when)\s+\w+\s*(>=|<=|>|<|==)\s*\d/,
];

function assertClean(text: string, label: string): void {
  for (const re of FORBIDDEN_RE) {
    expect(re.test(text), `Hidden-by-design leak in ${label}: ${text}`).toBe(false);
  }
}

function walk(response: Record<string, unknown>, label: string): void {
  for (const [k, v] of Object.entries(response)) {
    if (typeof v === "string") assertClean(v, `${label}.${k}`);
    if (Array.isArray(v)) {
      for (let i = 0; i < v.length; i++) {
        if (typeof v[i] === "string") assertClean(v[i] as string, `${label}.${k}[${i}]`);
      }
    }
  }
}

function baseAssessment(overrides: Partial<InternalAssessment>): InternalAssessment {
  return {
    complexity: "moderate",
    answerability: "qualified",
    supportSignals: [],
    weaknessSignals: [],
    missingInputs: [],
    challengeFindings: [],
    ...overrides,
  };
}

const HOSTILE_SHADOW_INPUTS = {
  constraints: [
    "Income loss leading to mortgage default within 2 months",
    // Adversarial — looks like a constraint but contains internal markers.
    "phase_3 PIPELINE detected dominant constraint via constraint-selection-engine",
    { description: "Time-sensitive deadline before contract expires", canonicalLabel: "time_window_closure" },
  ],
  contradictions: [
    { tension: "User wants growth AND avoids all risk", assumptionMade: "Prioritised risk avoidance" },
    // Adversarial.
    { tension: "P5_GOVERNOR contradicts phase_15b synthesis", assumptionMade: "scaffold accepted" },
  ],
  groundingSources: [
    "Stated 3 months of runway and one dependent",
    // Adversarial.
    "evidence-grounding coverage_ratio=0.42 — verification_failures=1",
  ],
  insufficiencyGaps: [
    "Current account balance was not provided",
    "feature-flag PUBLIC_RESPONSE_V2 if score >= 0.6 then qualified",
  ],
  selfCorrection: {
    correctionChangedOutcome: true,
    recoveryReason: "Missing analysis scope element; scaffold injected for Phase 1",
  },
  inevitability: {
    decisionInevitable: true,
    inevitabilityReason: "Decision inevitable: Survival-tier dependency with non-recoverable downside and active deadline",
    dominantConstraintSummary: "Three months of runway with two dependents and a hard deadline next month",
  },
};

const FIXTURES: Array<{ name: string; assessment: InternalAssessment; answer: string | null }> = [
  {
    name: "qualified-decision",
    assessment: baseAssessment({
      answerability: "qualified",
      supportSignals: ["Evidence base is partially grounded"],
      weaknessSignals: ["Minor tension in supporting signals"],
      missingInputs: ["current cash on hand"],
      challengeFindings: ["You may be assuming a binary that isn't binary"],
      ...buildShadowAssessmentFields(HOSTILE_SHADOW_INPUTS),
    }),
    answer: "Postpone the launch by two weeks.",
  },
  {
    name: "strong-decision",
    assessment: baseAssessment({
      answerability: "strong",
      supportSignals: ["Evidence base is well-grounded", "Conclusion held across re-evaluation"],
      ...buildShadowAssessmentFields(HOSTILE_SHADOW_INPUTS),
    }),
    answer: "Pay down the higher-interest credit card first.",
  },
  {
    name: "low-blocked",
    assessment: baseAssessment({
      answerability: "low",
      weaknessSignals: ["Direct contradiction prevents a single conclusion"],
      missingInputs: ["the timeline you can actually act in"],
      blockedConclusion: "Direct contradiction prevents a single conclusion",
      ...buildShadowAssessmentFields(HOSTILE_SHADOW_INPUTS),
    }),
    answer: null,
  },
  {
    name: "qualified-no-shadow",
    assessment: baseAssessment({
      answerability: "qualified",
      supportSignals: ["Evidence base is partially grounded"],
      weaknessSignals: ["Minor tension in supporting signals"],
      missingInputs: ["target audience"],
      challengeFindings: [],
    }),
    answer: "Lead with the migration story.",
  },
];

describe("Contract: shadow-feature emitters drop hidden-by-design strings", () => {
  for (const f of FIXTURES) {
    it(`fixture "${f.name}" assembles a leak-free PublicResponse`, () => {
      const response = assemblePublicResponseUnflagged(f.assessment, f.answer, makePublicationAuthority("advisory", null));
      walk(response as unknown as Record<string, unknown>, f.name);
    });
  }

  it("isPublicSafe rejects the canonical leak strings", () => {
    expect(isPublicSafe("phase_3 ran the scan")).toBe(false);
    expect(isPublicSafe("the GOVERNOR confirmed the route")).toBe(false);
    expect(isPublicSafe("constraint-selection-engine narrowed candidates")).toBe(false);
    expect(isPublicSafe("coverage_ratio = 0.42")).toBe(false);
    expect(isPublicSafe("if score >= 0.6 then qualified")).toBe(false);
    expect(isPublicSafe("This conclusion rests on three months of runway")).toBe(true);
    expect(isPublicSafe("Internal tension: growth vs. zero-risk")).toBe(true);
  });

  it("hostile shadow inputs are dropped, not laundered, by the emitters", () => {
    const fields = buildShadowAssessmentFields(HOSTILE_SHADOW_INPUTS);
    // The clean entries survive...
    const allEntries = [
      ...(fields.extractedConstraints ?? []),
      ...(fields.internalTensions ?? []),
      ...(fields.groundingSources ?? []),
      ...(fields.insufficiencyNotes ?? []),
      ...(fields.rejectedAlternatives ?? []),
      ...(fields.inevitabilityNotes ?? []),
    ];
    expect(allEntries.length).toBeGreaterThan(0);
    // ...but no entry contains forbidden tokens.
    for (const entry of allEntries) {
      assertClean(entry, "emitted-entry");
    }
  });

  it("self-correction entry is suppressed when correction did not change outcome", () => {
    const fields = buildShadowAssessmentFields({
      selfCorrection: {
        correctionChangedOutcome: false,
        recoveryReason: "Scaffold injected to provide minimum execution structure",
      },
    });
    expect(fields.rejectedAlternatives).toBeUndefined();
  });

  it("inevitability entry is suppressed when paths do not collapse", () => {
    const fields = buildShadowAssessmentFields({
      inevitability: {
        decisionInevitable: false,
        inevitabilityReason: "Inevitability not established: competing_factor_may_outrank",
        dominantConstraintSummary: null,
      },
    });
    expect(fields.inevitabilityNotes).toBeUndefined();
  });
});
