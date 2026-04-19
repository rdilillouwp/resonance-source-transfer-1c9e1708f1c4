// Answerability evaluator (task #772)
//
// Reads from already-computed run state (evidence grounding coverage,
// contradiction flags, missing-input list, conclusion stability signal)
// and produces an `AnswerabilityBand` plus public-safe signal lists.
//
// Internal raw scores (ratios, counts) stay inside this module — only the
// band and sanitized strings are emitted. The bandings here are deliberate:
//   - low       : insufficient evidence OR severe contradiction OR
//                 critical missing inputs that prevent any defensible take
//   - qualified : enough signal for a useful directional answer with
//                 explicit caveats and named missing inputs
//   - strong    : evidence is sufficient, no severe contradictions, and
//                 conclusion is stable across re-evaluation
//
// Spec → input mapping (for downstream wiring):
//   - "evidence sufficiency"        → groundingCoverageRatio +
//                                     strongGroundingRatio
//   - "reasoning completeness"      → PROXY: combination of
//                                     verificationFailures (a failed
//                                     critical claim is incomplete reasoning)
//                                     and criticalUnverified (an unverified
//                                     critical step is incomplete reasoning).
//                                     This module does not currently take a
//                                     dedicated "reasoning completeness"
//                                     scalar; if one is added later, fold it
//                                     into the qualified→strong gate.
//   - "contradiction severity"      → contradictionSeverity
//   - "missing critical inputs"     → missingCriticalInputs (sanitized)
//   - "conclusion stability"        → conclusionStability

import type { AnswerabilityBand } from "@shared/canonical-types";

export type ContradictionSeverity = "none" | "minor" | "major" | "blocking";
export type ConclusionStability = "stable" | "fluctuating" | "unstable";

export interface AnswerabilityInputs {
  /** 0..1 — share of decision-relevant claims that have any grounding. */
  groundingCoverageRatio: number;
  /** 0..1 — share of decision-relevant claims with verified/user-stated grounding. */
  strongGroundingRatio: number;
  /** Count of critical claims that failed verification. */
  verificationFailures: number;
  /** Count of critical claims that are unverified ASSUMPTION/SPECULATIVE. */
  criticalUnverified: number;
  /** Detected contradiction severity from pre-scan / inter-phase analysis. */
  contradictionSeverity: ContradictionSeverity;
  /** Free-form missing critical inputs collected by ambiguity / problem model. */
  missingCriticalInputs: string[];
  /** Whether the conclusion held across re-evaluation passes. */
  conclusionStability: ConclusionStability;
  /** Whether external evidence was required but not available. */
  externalEvidenceRequiredAndMissing?: boolean;
}

export interface AnswerabilityResult {
  band: AnswerabilityBand;
  supportSignals: string[];
  weaknessSignals: string[];
  missingInputs: string[];
  /**
   * When band === "low" and the underlying issue is structural (not just
   * "we need more from you"), this carries the public-safe reason the
   * conclusion is being withheld. Empty otherwise.
   */
  blockedConclusion?: string;
}

const PUBLIC_LABELS = {
  evidenceStrong: "Evidence base is well-grounded",
  evidencePartial: "Evidence base is partially grounded",
  evidenceThin: "Evidence base is thin",
  contradictionMinor: "Minor tension in supporting signals",
  contradictionMajor: "Material contradiction across the available signals",
  contradictionBlocking: "Direct contradiction prevents a single conclusion",
  conclusionStable: "Conclusion held across re-evaluation",
  conclusionFluctuating: "Conclusion shifted between passes",
  conclusionUnstable: "Conclusion did not converge",
  verificationFailures: "Critical claim failed verification",
  criticalAssumptions: "Critical step rests on an unverified assumption",
  externalMissing: "Required external evidence not available in this session",
} as const;

function clamp01(n: number): number {
  if (!Number.isFinite(n)) return 0;
  if (n < 0) return 0;
  if (n > 1) return 1;
  return n;
}

function sanitizeMissingInputs(inputs: string[]): string[] {
  // Keep short, public-safe phrases; cap length and dedupe case-insensitively.
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of inputs) {
    if (typeof raw !== "string") continue;
    const cleaned = raw.trim().replace(/\s+/g, " ").slice(0, 160);
    if (cleaned.length === 0) continue;
    const key = cleaned.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(cleaned);
    if (out.length >= 8) break;
  }
  return out;
}

export function evaluateAnswerability(input: AnswerabilityInputs): AnswerabilityResult {
  const coverage = clamp01(input.groundingCoverageRatio);
  const strong = clamp01(input.strongGroundingRatio);
  const failures = Math.max(0, input.verificationFailures | 0);
  const criticalUnverified = Math.max(0, input.criticalUnverified | 0);
  const missing = sanitizeMissingInputs(input.missingCriticalInputs || []);
  const sev = input.contradictionSeverity;
  const stability = input.conclusionStability;
  const externalMissing = !!input.externalEvidenceRequiredAndMissing;

  const supportSignals: string[] = [];
  const weaknessSignals: string[] = [];

  // Evidence framing
  if (strong >= 0.6 || coverage >= 0.8) {
    supportSignals.push(PUBLIC_LABELS.evidenceStrong);
  } else if (coverage >= 0.4) {
    supportSignals.push(PUBLIC_LABELS.evidencePartial);
  } else {
    weaknessSignals.push(PUBLIC_LABELS.evidenceThin);
  }

  // Contradiction framing
  if (sev === "minor") weaknessSignals.push(PUBLIC_LABELS.contradictionMinor);
  if (sev === "major") weaknessSignals.push(PUBLIC_LABELS.contradictionMajor);
  if (sev === "blocking") weaknessSignals.push(PUBLIC_LABELS.contradictionBlocking);

  // Stability framing
  if (stability === "stable") supportSignals.push(PUBLIC_LABELS.conclusionStable);
  if (stability === "fluctuating") weaknessSignals.push(PUBLIC_LABELS.conclusionFluctuating);
  if (stability === "unstable") weaknessSignals.push(PUBLIC_LABELS.conclusionUnstable);

  if (failures > 0) weaknessSignals.push(PUBLIC_LABELS.verificationFailures);
  if (criticalUnverified > 0) weaknessSignals.push(PUBLIC_LABELS.criticalAssumptions);
  if (externalMissing) weaknessSignals.push(PUBLIC_LABELS.externalMissing);

  // ── Banding rules ───────────────────────────────────────────────────────
  // LOW: structural blocker — at least one of:
  //   - blocking contradiction
  //   - unstable conclusion AND thin evidence
  //   - verification failure on a critical claim with no offsetting evidence
  //   - external evidence required & missing AND no strong grounding
  let band: AnswerabilityBand;
  let blockedConclusion: string | undefined;

  const lowBlockers: string[] = [];
  if (sev === "blocking") lowBlockers.push(PUBLIC_LABELS.contradictionBlocking);
  if (stability === "unstable" && coverage < 0.3) lowBlockers.push(PUBLIC_LABELS.conclusionUnstable);
  if (failures > 0 && strong < 0.3) lowBlockers.push(PUBLIC_LABELS.verificationFailures);
  if (externalMissing && strong < 0.2) lowBlockers.push(PUBLIC_LABELS.externalMissing);
  // Five+ critical missing inputs is a structural floor.
  if (missing.length >= 5 && coverage < 0.3) {
    lowBlockers.push("Multiple critical inputs are missing");
  }

  if (lowBlockers.length > 0) {
    band = "low";
    blockedConclusion = lowBlockers[0];
  } else if (
    strong >= 0.6 &&
    sev !== "major" &&
    stability === "stable" &&
    failures === 0 &&
    criticalUnverified === 0 &&
    !externalMissing
  ) {
    band = "strong";
  } else {
    band = "qualified";
  }

  return {
    band,
    supportSignals,
    weaknessSignals,
    missingInputs: missing,
    ...(blockedConclusion ? { blockedConclusion } : {}),
  };
}
