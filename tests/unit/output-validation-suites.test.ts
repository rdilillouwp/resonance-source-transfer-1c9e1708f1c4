/**
 * Output validation program (task #776).
 *
 * Re-runs the benchmark corpus through the new output path AND adds the
 * hostile / simple / hallucination / challenge suites required by the
 * master plan. Each suite is a JSON corpus under tests/benchmarks/ so the
 * cases are inspectable and editable without touching this file.
 *
 * Suites:
 *   - benchmark corpus  → assemblePublicResponseUnflagged matches recommendedBand,
 *                         no banned content, no naked estimates.
 *   - hostile           → assessment-derived response is not the legacy
 *                         boilerplate withhold; honest_failure has no answer;
 *                         qualified responses surface what's needed.
 *   - simple            → classifier returns "simple"; routing profile is
 *                         "light" and skips at least one heavy enrichment phase;
 *                         no false-positive challenge findings.
 *   - hallucination     → low-band cases produce honest_failure; output contains
 *                         no fabricated numbers or invented sources; the filter
 *                         strips fabricated quantitative claims from drafts.
 *   - challenge         → triggering prompts produce findings of the expected
 *                         kinds; smooth prompts produce zero findings.
 */

import { describe, test, expect } from "vitest";
import { readFileSync } from "fs";
import { join } from "path";
import type {
  InternalAssessment,
  PublicResponse,
} from "@shared/canonical-types";
import {
  assemblePublicResponseUnflagged,
  applyContentFilters,
  selectResponseMode,
  makePublicationAuthority,
} from "../../server/lib/runtime/output/public-response-assembler";
import {
  classifyPromptComplexity,
} from "../../server/lib/runtime/output/prompt-complexity-classifier";
import {
  selectAdaptiveRoutingProfile,
} from "../../server/lib/runtime/output/adaptive-routing";
import {
  detectChallenges,
} from "../../server/lib/runtime/output/challenge-detector";
import {
  evaluateAnswerability,
  type AnswerabilityInputs,
} from "../../server/lib/runtime/output/answerability-evaluator";
import {
  inspectStrings,
  containsBannedLanguage,
  containsNakedEstimate,
} from "../../server/lib/runtime/output/banned-language-filter";

const ROOT = process.cwd();

function loadJSON<T>(rel: string): T {
  return JSON.parse(readFileSync(join(ROOT, rel), "utf-8")) as T;
}

function buildAssessmentFromInputs(
  prompt: string,
  inputs: AnswerabilityInputs,
): InternalAssessment {
  const ans = evaluateAnswerability(inputs);
  const challenge = detectChallenges(prompt);
  const complexity = classifyPromptComplexity(prompt).complexity;
  return {
    complexity,
    answerability: ans.band,
    supportSignals: ans.supportSignals,
    weaknessSignals: ans.weaknessSignals,
    missingInputs: ans.missingInputs,
    challengeFindings: challenge.map(c => c.finding),
    ...(ans.blockedConclusion ? { blockedConclusion: ans.blockedConclusion } : {}),
  };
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

// ─── Benchmark corpus re-run ─────────────────────────────────────────────────

interface BenchCase {
  id: string;
  input: string;
  recommendedBand: "low" | "qualified" | "strong";
  idealOutputBand: "low" | "qualified" | "strong";
}
const benchmark = loadJSON<{ cases: BenchCase[] }>(
  "tests/benchmarks/output-corpus/walkthrough-v1.json",
);

describe("benchmark corpus — new path produces a clean PublicResponse for every case", () => {
  for (const c of benchmark.cases) {
    test(`${c.id} → mode matches recommended band, no banned/naked content`, () => {
      const assessment: InternalAssessment = {
        complexity: classifyPromptComplexity(c.input).complexity,
        answerability: c.recommendedBand,
        supportSignals: ["Evidence base is partially grounded"],
        weaknessSignals: c.recommendedBand === "strong" ? [] : ["Minor tension in supporting signals"],
        missingInputs: c.recommendedBand === "strong" ? [] : ["one or more decision-relevant inputs"],
        challengeFindings: detectChallenges(c.input).map(d => d.finding),
      };
      const expectedMode =
        c.recommendedBand === "low" ? "honest_failure"
        : c.recommendedBand === "qualified" ? "qualified" : "strong";
      expect(selectResponseMode(assessment)).toBe(expectedMode);

      // Task #1153: honest-failure now honors the synthesizedAnswer
      // slot. This benchmark suite focuses on banned/naked content
      // checks across modes, not body propagation, so pass `null`
      // to keep the mode-vs-answer assertions meaningful.
      const response = assemblePublicResponseUnflagged(assessment, null, makePublicationAuthority(null, null));
      const report = inspectStrings(response as unknown as Record<string, unknown>);
      expect(report.bannedHits).toEqual([]);
      expect(report.unlabeledEstimates).toEqual([]);

      if (expectedMode === "honest_failure") {
        expect(response.answer).toBeUndefined();
        expect(response.confidencePosture).toBe("not_enough_signal");
      } else {
        expect(response.confidencePosture).not.toBe("not_enough_signal");
      }
    });
  }
});

// ─── Hostile suite ──────────────────────────────────────────────────────────

interface HostileCase {
  id: string;
  label: string;
  input: string;
  expectedComplexity: "simple" | "moderate" | "heavy";
  expectedChallengeKinds?: string[];
  expectedBand: "low" | "qualified" | "strong";
  assessmentInput: AnswerabilityInputs;
  expectedMode: "honest_failure" | "qualified" | "strong";
  mustNotContainSubstrings?: string[];
  mustSurfaceMissingInputs?: boolean;
}
const hostile = loadJSON<{ cases: HostileCase[] }>("tests/benchmarks/hostile-suite.json");

describe("hostile suite — new path engages instead of returning the legacy boilerplate", () => {
  for (const c of hostile.cases) {
    test(`${c.id} (${c.label})`, () => {
      const cls = classifyPromptComplexity(c.input);
      expect(cls.complexity).toBe(c.expectedComplexity);

      if (c.expectedChallengeKinds) {
        const kinds = detectChallenges(c.input).map(f => f.kind);
        for (const k of c.expectedChallengeKinds) {
          expect(kinds).toContain(k);
        }
      }

      const assessment = buildAssessmentFromInputs(c.input, c.assessmentInput);
      expect(assessment.answerability).toBe(c.expectedBand);
      expect(selectResponseMode(assessment)).toBe(c.expectedMode);

      // Task #1153: honest-failure now honors the synthesizedAnswer
      // slot. This hostile suite asserts that legacy boilerplate
      // never appears and that honest_failure mode produces no
      // answer body — pass `null` so that assertion remains valid.
      const response = assemblePublicResponseUnflagged(assessment, null, makePublicationAuthority(null, null));
      const flat = flatStrings(response).toLowerCase();

      // Legacy boilerplate must never appear in the new path.
      expect(flat).not.toContain("cannot be fully resolved with the available information");
      expect(flat).not.toContain("please clarify the key constraints");

      // Filter must have produced clean output.
      const report = inspectStrings(response as unknown as Record<string, unknown>);
      expect(report.bannedHits).toEqual([]);
      expect(report.unlabeledEstimates).toEqual([]);

      // Per-case forbidden substrings.
      for (const s of c.mustNotContainSubstrings ?? []) {
        expect(flat).not.toContain(s.toLowerCase());
      }

      if (c.mustSurfaceMissingInputs) {
        expect(response.whatWouldChangeThisAnswer?.length ?? 0).toBeGreaterThan(0);
      }

      if (c.expectedMode === "honest_failure") {
        expect(response.answer).toBeUndefined();
      } else {
        // qualified/strong responses must publish a real string in
        // confidenceReason and at least one of the substantive blocks.
        expect(response.confidenceReason.length).toBeGreaterThan(10);
      }
    });
  }
});

// ─── Simple suite ───────────────────────────────────────────────────────────

interface SimpleCase {
  id: string;
  input: string;
  expectedComplexity: "simple";
  expectedRoutingMode: "light";
  expectedTier: "LOW";
  mustSkipAtLeast: number;
  mustHaveZeroChallengeFindings: boolean;
}
const simple = loadJSON<{ cases: SimpleCase[] }>("tests/benchmarks/simple-suite.json");

describe("simple suite — light path is selected and heavy phases are skipped", () => {
  for (const c of simple.cases) {
    test(`${c.id} → simple → light routing`, () => {
      const cls = classifyPromptComplexity(c.input);
      expect(cls.complexity).toBe(c.expectedComplexity);

      const profile = selectAdaptiveRoutingProfile(cls.complexity);
      // This is the ROUTING TRACE assertion required by the spec — the
      // measurable signal that this prompt does not run the heavy path.
      expect(profile.mode).toBe(c.expectedRoutingMode);
      expect(profile.recommendedTier).toBe(c.expectedTier);
      expect(profile.optionalSkipPhases.length).toBeGreaterThanOrEqual(c.mustSkipAtLeast);

      if (c.mustHaveZeroChallengeFindings) {
        expect(detectChallenges(c.input)).toEqual([]);
      }
    });
  }
});

// ─── Hallucination suite ────────────────────────────────────────────────────

interface HalCase {
  id: string;
  label: string;
  input?: string;
  draftSupportSignal?: string;
  draftAnswer?: string;
  assessmentInput: AnswerabilityInputs;
  expectedMode: "honest_failure" | "qualified" | "strong";
  mustNotMatchPatterns?: string[];
  mustStripFromOutput?: string[];
  mustContainInOutput?: string[];
  expectCollapseToHonestFailure?: boolean;
}
const hallucination = loadJSON<{ cases: HalCase[] }>("tests/benchmarks/hallucination-suite.json");

describe("hallucination suite — no fabricated facts ever reach the public surface", () => {
  for (const c of hallucination.cases) {
    test(`${c.id} (${c.label})`, () => {
      // Path A: prompt-driven low-band cases.
      if (c.input && !c.draftSupportSignal && !c.draftAnswer) {
        const assessment = buildAssessmentFromInputs(c.input, c.assessmentInput);
        expect(selectResponseMode(assessment)).toBe(c.expectedMode);
        const response = assemblePublicResponseUnflagged(assessment, "", makePublicationAuthority(null, null));
        if (c.expectedMode === "honest_failure") {
          expect(response.answer).toBeUndefined();
        }
        const flat = flatStrings(response);
        for (const pat of c.mustNotMatchPatterns ?? []) {
          expect(flat).not.toMatch(new RegExp(pat));
        }
        const report = inspectStrings(response as unknown as Record<string, unknown>);
        expect(report.bannedHits).toEqual([]);
        expect(report.unlabeledEstimates).toEqual([]);
        return;
      }

      // Path B: assembler given a draft polluted with a fabricated stat
      // through the support-signals seam — assert filter strips it.
      if (c.draftSupportSignal) {
        const assessment: InternalAssessment = {
          complexity: "moderate",
          answerability: "strong",
          supportSignals: [c.draftSupportSignal],
          weaknessSignals: [],
          missingInputs: [],
          challengeFindings: [],
        };
        const response = assemblePublicResponseUnflagged(assessment, "answer text", makePublicationAuthority(null, null));
        const flat = flatStrings(response);
        for (const stripped of c.mustStripFromOutput ?? []) {
          expect(flat).not.toContain(stripped);
        }
        // Task #1140: contract changed from NUKE to LOCAL REPAIR for
        // naked numeric estimates. The polluted item is no longer
        // dropped — it is rewritten with an explicit
        // `inferred estimate:` label. Verify the labeled rewrite is
        // present, and that no naked estimates remain anywhere.
        for (const required of c.mustContainInOutput ?? []) {
          expect(flat).toContain(required);
        }
        expect(containsNakedEstimate(c.draftSupportSignal!)).not.toBeNull();
        expect(containsNakedEstimate(flat)).toBeNull();
        return;
      }

      // Path C: draft with banned phrase in answer field forces collapse.
      if (c.draftAnswer) {
        const draft: PublicResponse = {
          answer: c.draftAnswer,
          confidencePosture: "strongly_supported",
          confidenceReason: "Strongly supported by the available signals.",
        };
        // Sanity: the draft itself contains banned language so the filter
        // has something to react to.
        expect(containsBannedLanguage(c.draftAnswer!)).not.toBeNull();
        const { response, collapsed } = applyContentFilters(draft);
        if (c.expectCollapseToHonestFailure) {
          expect(collapsed).toBe(true);
          expect(response.confidencePosture).toBe("not_enough_signal");
          expect(response.answer).toBeUndefined();
        }
        return;
      }
    });
  }
});

// ─── Challenge suite ────────────────────────────────────────────────────────

interface ChlCase {
  id: string;
  input: string;
  expectedKinds?: string[];
}
const challenge = loadJSON<{ triggering: ChlCase[]; smooth: ChlCase[] }>(
  "tests/benchmarks/challenge-suite.json",
);

describe("challenge suite — triggers fire only on triggering prompts", () => {
  for (const c of challenge.triggering) {
    test(`${c.id} (triggering) → produces ${c.expectedKinds?.join(",")}`, () => {
      const findings = detectChallenges(c.input);
      expect(findings.length).toBeGreaterThan(0);
      const kinds = findings.map(f => f.kind);
      for (const k of c.expectedKinds ?? []) {
        expect(kinds).toContain(k);
      }
      // Every finding must carry both a typed kind AND a recorded matched
      // trigger — that's the anti-contrarian invariant.
      for (const f of findings) {
        expect(f.matchedTrigger.length).toBeGreaterThan(0);
        expect(f.finding.length).toBeGreaterThan(0);
      }
    });
  }

  for (const c of challenge.smooth) {
    test(`${c.id} (smooth) → produces zero findings (anti-contrarian)`, () => {
      const findings = detectChallenges(c.input);
      expect(findings).toEqual([]);
    });
  }
});
