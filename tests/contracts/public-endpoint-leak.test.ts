/**
 * Contract (Task #816): the user-facing endpoint envelopes that wire the
 * new public-output path — session fetch (`/api/public/session/:id/view`),
 * certificate verify (`/api/certificates/verify/:certificateHash`), and
 * certificate JSON (`/api/certificates/:sessionId`) — must expose NO
 * canonical phase, layer, governor, validator, or other engine
 * terminology in the typed `PublicResponse` they emit.
 *
 * This test does not stand up the express app. Instead it exercises the
 * shared helper that all three adapters call (`assemblePublicResponse`),
 * synthesizes realistic envelope payloads around the resulting
 * `PublicResponse`, and validates the JSON-serialized envelopes against
 * both the production `validatePublicOutputClean` validator and the
 * shadow-feature forbidden-token list. If either flags a leak the
 * endpoint adapters (which carry exactly this `publicResponse` field
 * verbatim) would leak it too.
 */

import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { InternalAssessment, PublicResponse } from "@shared/canonical-types";
import {
  assemblePublicResponseUnflagged,
  assemblePublicResponse,
  makePublicationAuthority,
} from "../../server/lib/runtime/output/public-response-assembler";
import { buildShadowAssessmentFields } from "../../server/lib/runtime/output/shadow-feature-emitters";
import { evaluateAnswerability } from "../../server/lib/runtime/output/answerability-evaluator";
import { validatePublicOutputClean } from "../../server/lib/runtime/decision-serializers";
import { __resetFeatureFlagCacheForTests } from "../../server/lib/runtime/feature-flags";

// Forbidden tokens that the assembler output (and therefore the endpoint
// envelope) must never carry. Mirrors the set used by the shadow-feature
// leak contract so any future leak path surfaces in both suites.
const FORBIDDEN_RE: RegExp[] = [
  /\bphase[_\s-]?\d+/i,
  /\bpsych_\d+/i,
  /\bP\d{1,3}_[A-Z_]+/,
  /\b(governor|orchestrat\w*|executor|pipeline|registry|sharpening|synthesi[sz]\w*|scaffold\w*|hardlock\w*)\b/i,
  /\b(constraint[- ]selection|evidence[- ]grounding|self[- ]correction|inevitability[- ]evaluator|pre[- ]scan|hypothesis[- ]generator|cognitive[- ]model[- ]builder|adversarial[- ]challenge)\b/i,
  /\b(coverage[_ ]ratio|grounding[_ ]coverage|verification[_ ]failures|critical[_ ]unverified|contradiction[_ ]severity|conclusion[_ ]stability|answerability[_ ]band)\b/i,
  /\bfeature[- ]flag\b/i,
  /\bSYNTHESIS\b/i,
  /\bGOVERNOR\b/i,
  /\bVALIDATOR\b/i,
];

interface HostileCase {
  id: string;
  input: string;
  assessmentInput: {
    groundingCoverageRatio: number;
    strongGroundingRatio: number;
    verificationFailures: number;
    criticalUnverified: number;
    contradictionSeverity: "none" | "minor" | "major" | "blocking";
    missingCriticalInputs: string[];
    conclusionStability: "stable" | "fluctuating" | "unstable";
  };
  expectedComplexity: "simple" | "moderate" | "heavy";
  expectedMode: "honest_failure" | "qualified" | "strong";
}

function loadHostile(): HostileCase[] {
  const p = resolve(__dirname, "../benchmarks/hostile-suite.json");
  const raw = JSON.parse(readFileSync(p, "utf8")) as { cases: HostileCase[] };
  return raw.cases;
}

// Polluted shadow inputs — each carries an obvious leak token in a field
// that shadow emitters are responsible for stripping. These let us prove
// the *whole* pipeline drops these tokens before they reach the envelope.
const POLLUTED_SHADOW = {
  constraints: [
    { description: "the team has limited runway", canonicalLabel: null, category: null },
    { description: "phase_15b emitted by constraint-selection", canonicalLabel: null, category: null },
  ],
  contradictions: [
    {
      tension: "growth target conflicts with hiring freeze",
      assumptionMade: "GOVERNOR confirmed the route",
      alternativeInterpretation: "synthesis of competing goals not yet performed",
    },
  ],
  groundingSources: [
    "user-supplied financials",
    "phase_19 evidence-grounding output",
  ],
  insufficiencyGaps: [
    "current revenue not provided",
    "verification_failures > 0",
  ],
  selfCorrection: {
    correctionChangedOutcome: true,
    recoveryReason: "self-correction sharpening overrode the executor",
    rejectedFraming: "psych_3 pipeline framed this as a binary",
  },
  inevitability: {
    decisionInevitable: true,
    inevitabilityReason: "constraint dominance via phase_22 hardlock",
    dominantConstraintSummary: "runway pressure",
  },
};

function buildAssessmentFromHostile(c: HostileCase, polluted: boolean): InternalAssessment {
  const ans = evaluateAnswerability({
    groundingCoverageRatio: c.assessmentInput.groundingCoverageRatio,
    strongGroundingRatio: c.assessmentInput.strongGroundingRatio,
    verificationFailures: c.assessmentInput.verificationFailures,
    criticalUnverified: c.assessmentInput.criticalUnverified,
    contradictionSeverity: c.assessmentInput.contradictionSeverity,
    missingCriticalInputs: c.assessmentInput.missingCriticalInputs,
    conclusionStability: c.assessmentInput.conclusionStability,
    externalEvidenceRequiredAndMissing: false,
  });
  const shadowFields = polluted ? buildShadowAssessmentFields(POLLUTED_SHADOW) : {};
  return {
    complexity: c.expectedComplexity,
    answerability: ans.band,
    supportSignals: ans.supportSignals,
    weaknessSignals: ans.weaknessSignals,
    missingInputs: ans.missingInputs,
    challengeFindings: [],
    ...(ans.blockedConclusion ? { blockedConclusion: ans.blockedConclusion } : {}),
    ...shadowFields,
  };
}

// Build the actual envelope shapes the three endpoint adapters return
// (excluding the legacy fields, which are independently scrubbed). The
// shape mirrors the keys the adapters set in `server/routes.ts` after
// Task #816 wired in `publicResponse`.
function buildSessionViewEnvelope(pr: PublicResponse | null): Record<string, unknown> {
  return {
    sessionId: 999,
    status: "completed",
    publicResponse: pr,
  };
}
function buildCertVerifyEnvelope(pr: PublicResponse | null): Record<string, unknown> {
  return {
    verified: true,
    sessionId: 999,
    certificateHash: "a".repeat(64),
    generatedAt: new Date(0).toISOString(),
    integrityStatus: "INTACT",
    narration: [],
    publicResponse: pr,
  };
}
function buildCertJsonEnvelope(pr: PublicResponse | null): Record<string, unknown> {
  return {
    id: 1,
    sessionId: 999,
    certificateHash: "b".repeat(64),
    generatedAt: 0,
    integrityValid: true,
    publicResponse: pr,
  };
}

function findLeaks(text: string): string[] {
  const hits: string[] = [];
  const cleanResult = validatePublicOutputClean(text);
  if (!cleanResult.clean) hits.push(...cleanResult.violations);
  for (const re of FORBIDDEN_RE) {
    re.lastIndex = 0;
    const m = re.exec(text);
    if (m) hits.push(`Forbidden token "${m[0]}" matched ${re}`);
  }
  return hits;
}

describe("Contract: public endpoint envelopes are leak-free (Task #816)", () => {
  const hostile = loadHostile();

  for (const polluted of [false, true] as const) {
    const label = polluted ? "with-polluted-shadow-inputs" : "with-clean-inputs";
    for (const c of hostile) {
      it(`hostile case ${c.id} (${label}) — session view envelope is clean`, () => {
        const pr = assemblePublicResponseUnflagged(buildAssessmentFromHostile(c, polluted), c.input, makePublicationAuthority("advisory", null));
        const env = buildSessionViewEnvelope(pr);
        const leaks = findLeaks(JSON.stringify(env));
        expect(leaks, `session-view envelope leaked: ${leaks.join("\n")}`).toEqual([]);
      });

      it(`hostile case ${c.id} (${label}) — certificate verify envelope is clean`, () => {
        const pr = assemblePublicResponseUnflagged(buildAssessmentFromHostile(c, polluted), c.input, makePublicationAuthority("advisory", null));
        const env = buildCertVerifyEnvelope(pr);
        const leaks = findLeaks(JSON.stringify(env));
        expect(leaks, `cert-verify envelope leaked: ${leaks.join("\n")}`).toEqual([]);
      });

      it(`hostile case ${c.id} (${label}) — certificate JSON envelope is clean`, () => {
        const pr = assemblePublicResponseUnflagged(buildAssessmentFromHostile(c, polluted), c.input, makePublicationAuthority("advisory", null));
        const env = buildCertJsonEnvelope(pr);
        const leaks = findLeaks(JSON.stringify(env));
        expect(leaks, `cert-json envelope leaked: ${leaks.join("\n")}`).toEqual([]);
      });
    }
  }

  it("legacy fallback: with PUBLIC_RESPONSE_V2 OFF, assembler returns null and the envelope carries publicResponse=null", () => {
    const prev = process.env.PUBLIC_RESPONSE_V2;
    process.env.PUBLIC_RESPONSE_V2 = "0";
    // Reset the feature-flag cache so this test is order-insensitive: the
    // flag value is memoized on first access, so any earlier read in the
    // same vitest worker would otherwise pin the (default-ON) value here.
    __resetFeatureFlagCacheForTests();
    try {
      const c = hostile[0];
      const pr = assemblePublicResponse(buildAssessmentFromHostile(c, false), c.input, makePublicationAuthority("advisory", null));
      expect(pr).toBeNull();
      const env = buildSessionViewEnvelope(pr);
      expect(env.publicResponse).toBeNull();
      // Even with a null publicResponse, the envelope must still be leak-free.
      const leaks = findLeaks(JSON.stringify(env));
      expect(leaks).toEqual([]);
    } finally {
      if (prev === undefined) delete process.env.PUBLIC_RESPONSE_V2;
      else process.env.PUBLIC_RESPONSE_V2 = prev;
      __resetFeatureFlagCacheForTests();
    }
  });
});
