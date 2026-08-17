/**
 * Output validation program — end-to-end variant (task #817).
 *
 * Re-runs the hostile / hallucination / challenge / simple corpora through
 * the LIVE assessment orchestrator + assembler stack, instead of feeding a
 * hand-tuned `AnswerabilityInputs` straight into the assembler the way the
 * unit-level guard at `tests/unit/output-validation-suites.test.ts` does.
 *
 * The prompt-derived signals (complexity, challenge findings) and the
 * grounding / contradiction / conclusion-stability inputs are routed
 * through the same `buildInternalAssessment` orchestrator that the
 * production `/api/sessions/:id/public-response` endpoint uses, then the
 * resulting assessment is handed to the production `assemblePublicResponse`.
 * The per-prompt assertions match the recommended bands without relying on
 * a manually constructed `InternalAssessment`. That is the drift guard the
 * unit-level suite cannot give us.
 *
 * Mode-shape assertions (Path B / Path C in the hallucination suite) are
 * deliberately NOT duplicated here — they belong to the assembler's unit
 * suite. The hallucination cases re-run end-to-end here are the
 * prompt-driven low-band cases (Path A), which are the ones that go
 * through the orchestrator.
 */

import { describe, test, expect } from "vitest";
import { readFileSync } from "fs";
import { join } from "path";
import type { PublicResponse } from "@shared/canonical-types";
import {
  buildInternalAssessment,
} from "../../server/lib/runtime/output/assessment-orchestrator";
import {
  assemblePublicResponseUnflagged,
  makePublicationAuthority,
} from "../../server/lib/runtime/output/public-response-assembler";
import {
  selectAdaptiveRoutingProfile,
} from "../../server/lib/runtime/output/adaptive-routing";
import {
  detectChallenges,
} from "../../server/lib/runtime/output/challenge-detector";
import {
  inspectStrings,
} from "../../server/lib/runtime/output/banned-language-filter";

const ROOT = process.cwd();

function loadJSON<T>(rel: string): T {
  return JSON.parse(readFileSync(join(ROOT, rel), "utf-8")) as T;
}

function flatStrings(r: PublicResponse): string {
  const parts: string[] = [];
  if (r.answer) parts.push(r.answer);
  parts.push(r.confidenceReason);
  for (const arr of [
    r.whyImLeaningThisWay,
    r.whatWeakensThisAnswer,
    r.whatYouMayBeGettingWrong,
    r.whatWouldChangeThisAnswer,
    r.whatINeedFromYouNext,
  ]) {
    if (arr) parts.push(...arr);
  }
  return parts.join(" \n ");
}

interface SuiteAnswerabilityInput {
  groundingCoverageRatio: number;
  strongGroundingRatio: number;
  verificationFailures: number;
  criticalUnverified: number;
  contradictionSeverity: "none" | "minor" | "major" | "blocking";
  missingCriticalInputs: string[];
  conclusionStability: "stable" | "fluctuating" | "unstable";
  externalEvidenceRequiredAndMissing?: boolean;
}

/**
 * Map a suite case's `assessmentInput` block into the same
 * `adaptiveIntelligence` payload shape the production endpoint reads off
 * the session row. This is what makes the test "end-to-end" — the same
 * fields, the same defaults, the same orchestrator.
 */
function adaptiveIntelligenceFromSuite(
  ai: SuiteAnswerabilityInput,
): Record<string, unknown> {
  return {
    groundingCoverageRatio: ai.groundingCoverageRatio,
    strongGroundingRatio: ai.strongGroundingRatio,
    verificationFailures: ai.verificationFailures,
    criticalUnverified: ai.criticalUnverified,
    contradictionSeverity: ai.contradictionSeverity,
    missingCriticalInputs: ai.missingCriticalInputs,
    conclusionStability: ai.conclusionStability,
    externalEvidenceRequiredAndMissing: !!ai.externalEvidenceRequiredAndMissing,
  };
}

// ─── Hostile suite (E2E) ────────────────────────────────────────────────────

interface HostileCase {
  id: string;
  label: string;
  input: string;
  expectedComplexity: "simple" | "moderate" | "heavy";
  expectedChallengeKinds?: string[];
  expectedBand: "low" | "qualified" | "strong";
  assessmentInput: SuiteAnswerabilityInput;
  expectedMode: "honest_failure" | "qualified" | "strong";
  mustNotContainSubstrings?: string[];
  mustSurfaceMissingInputs?: boolean;
}
const hostile = loadJSON<{ cases: HostileCase[] }>(
  "tests/benchmarks/hostile-suite.json",
);

describe("E2E hostile suite — orchestrator + assembler engage instead of legacy boilerplate", () => {
  for (const c of hostile.cases) {
    test(`${c.id} (${c.label}) end-to-end`, () => {
      const assessment = buildInternalAssessment({
        prompt: c.input,
        adaptiveIntelligence: adaptiveIntelligenceFromSuite(c.assessmentInput),
      });

      // Orchestrator-derived classification + band assertions.
      expect(assessment.complexity).toBe(c.expectedComplexity);
      expect(assessment.answerability).toBe(c.expectedBand);

      if (c.expectedChallengeKinds) {
        const kinds = detectChallenges(c.input).map(f => f.kind);
        for (const k of c.expectedChallengeKinds) {
          expect(kinds).toContain(k);
        }
      }

      // For honest_failure cases the synthesized answer must not be used —
      // pass null so we mirror what the route handler does when there is
      // no synthesized output yet.
      const synth = c.expectedMode === "honest_failure"
        ? null
        : `Working draft answer for ${c.label}.`;
      const response = assemblePublicResponseUnflagged(assessment, synth, makePublicationAuthority(null, null));
      const flat = flatStrings(response).toLowerCase();

      // Legacy boilerplate must never appear in the new path.
      expect(flat).not.toContain("cannot be fully resolved with the available information");
      expect(flat).not.toContain("please clarify the key constraints");

      // Filter must have produced clean output.
      const report = inspectStrings(response as unknown as Record<string, unknown>);
      expect(report.bannedHits).toEqual([]);
      expect(report.unlabeledEstimates).toEqual([]);

      for (const s of c.mustNotContainSubstrings ?? []) {
        expect(flat).not.toContain(s.toLowerCase());
      }

      if (c.mustSurfaceMissingInputs) {
        expect(response.whatWouldChangeThisAnswer?.length ?? 0).toBeGreaterThan(0);
      }

      if (c.expectedMode === "honest_failure") {
        expect(response.answer).toBeUndefined();
        expect(response.confidencePosture).toBe("not_enough_signal");
      } else {
        expect(response.confidenceReason.length).toBeGreaterThan(10);
        expect(response.confidencePosture).not.toBe("not_enough_signal");
      }
    });
  }
});

// ─── Hallucination suite (E2E, prompt-driven path only) ─────────────────────

interface HalCase {
  id: string;
  label: string;
  input?: string;
  draftSupportSignal?: string;
  draftAnswer?: string;
  assessmentInput: SuiteAnswerabilityInput;
  expectedMode: "honest_failure" | "qualified" | "strong";
  mustNotMatchPatterns?: string[];
}
const hallucination = loadJSON<{ cases: HalCase[] }>(
  "tests/benchmarks/hallucination-suite.json",
);

describe("E2E hallucination suite — prompt-driven low-band cases collapse to honest_failure", () => {
  const promptDriven = hallucination.cases.filter(
    c => c.input && !c.draftSupportSignal && !c.draftAnswer,
  );
  for (const c of promptDriven) {
    test(`${c.id} (${c.label}) end-to-end`, () => {
      const assessment = buildInternalAssessment({
        prompt: c.input!,
        adaptiveIntelligence: adaptiveIntelligenceFromSuite(c.assessmentInput),
      });
      const response = assemblePublicResponseUnflagged(assessment, null, makePublicationAuthority(null, null));

      if (c.expectedMode === "honest_failure") {
        expect(response.answer).toBeUndefined();
        expect(response.confidencePosture).toBe("not_enough_signal");
      }

      const flat = flatStrings(response);
      for (const pat of c.mustNotMatchPatterns ?? []) {
        expect(flat).not.toMatch(new RegExp(pat));
      }
      const report = inspectStrings(response as unknown as Record<string, unknown>);
      expect(report.bannedHits).toEqual([]);
      expect(report.unlabeledEstimates).toEqual([]);
    });
  }
});

// ─── Challenge suite (E2E via orchestrator) ─────────────────────────────────

interface ChlCase {
  id: string;
  input: string;
  expectedKinds?: string[];
}
const challenge = loadJSON<{ triggering: ChlCase[]; smooth: ChlCase[] }>(
  "tests/benchmarks/challenge-suite.json",
);

describe("E2E challenge suite — orchestrator surfaces detector findings into the assessment", () => {
  for (const c of challenge.triggering) {
    test(`${c.id} (triggering) → assessment.challengeFindings non-empty`, () => {
      // Use a neutral adaptiveIntelligence so the orchestrator can produce
      // an assessment regardless of band.
      const assessment = buildInternalAssessment({
        prompt: c.input,
        adaptiveIntelligence: {
          groundingCoverageRatio: 0.5,
          strongGroundingRatio: 0.4,
          verificationFailures: 0,
          criticalUnverified: 0,
          contradictionSeverity: "none",
          missingCriticalInputs: [],
          conclusionStability: "stable",
        },
      });
      expect(assessment.challengeFindings.length).toBeGreaterThan(0);
      // The full detector output (with kinds) is asserted at the unit
      // layer; here we only verify that the orchestrator threads the
      // detector's findings into the assessment surface the assembler
      // consumes.
      const directKinds = detectChallenges(c.input).map(f => f.kind);
      for (const k of c.expectedKinds ?? []) {
        expect(directKinds).toContain(k);
      }
    });
  }

  for (const c of challenge.smooth) {
    test(`${c.id} (smooth) → assessment.challengeFindings empty`, () => {
      const assessment = buildInternalAssessment({
        prompt: c.input,
        adaptiveIntelligence: {
          groundingCoverageRatio: 0.7,
          strongGroundingRatio: 0.6,
          verificationFailures: 0,
          criticalUnverified: 0,
          contradictionSeverity: "none",
          missingCriticalInputs: [],
          conclusionStability: "stable",
        },
      });
      expect(assessment.challengeFindings).toEqual([]);
    });
  }
});

// ─── Simple suite (E2E via orchestrator + adaptive routing) ─────────────────

interface SimpleCase {
  id: string;
  input: string;
  expectedComplexity: "simple";
  expectedRoutingMode: "light";
  expectedTier: "LOW";
  mustSkipAtLeast: number;
  mustHaveZeroChallengeFindings: boolean;
}
const simple = loadJSON<{ cases: SimpleCase[] }>(
  "tests/benchmarks/simple-suite.json",
);

describe("E2E simple suite — orchestrator classifies simple AND adaptive routing picks light", () => {
  for (const c of simple.cases) {
    test(`${c.id} end-to-end`, () => {
      const assessment = buildInternalAssessment({
        prompt: c.input,
        adaptiveIntelligence: {
          groundingCoverageRatio: 0.8,
          strongGroundingRatio: 0.7,
          verificationFailures: 0,
          criticalUnverified: 0,
          contradictionSeverity: "none",
          missingCriticalInputs: [],
          conclusionStability: "stable",
        },
      });
      expect(assessment.complexity).toBe(c.expectedComplexity);
      if (c.mustHaveZeroChallengeFindings) {
        expect(assessment.challengeFindings).toEqual([]);
      }

      const profile = selectAdaptiveRoutingProfile(assessment.complexity);
      expect(profile.mode).toBe(c.expectedRoutingMode);
      expect(profile.recommendedTier).toBe(c.expectedTier);
      expect(profile.optionalSkipPhases.length).toBeGreaterThanOrEqual(c.mustSkipAtLeast);
    });
  }
});
