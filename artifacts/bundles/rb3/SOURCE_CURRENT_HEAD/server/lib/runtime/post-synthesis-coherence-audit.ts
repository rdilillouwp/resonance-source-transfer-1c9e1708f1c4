/**
 * Task #570 — Decision Convergence Engine
 *
 * Post-synthesis scoring layer that deterministically evaluates all decision
 * classes and flags divergence between pre- and post-normalization winners.
 *
 * Rules (immutable):
 *  - Reversibility is a deterministic lookup — never AI-derived.
 *  - Scoring formula: score = (rev×0.30) + ((1-dr)×0.30) + (ctrl×0.20) + (feas×0.10) + (up×0.10)
 *  - Hard constraint override: if downside_risk≥0.85 AND control≤0.30,
 *    RELEASE_AS_IS goes to hardBlockedDecisions before scoring.
 *  - Sequential variance: +0.10 added to reversibility BEFORE scoring;
 *    rawScoreBeforeSequentialBonus stores winner's score WITHOUT the bonus.
 *  - preNormalizationWinner: best by raw score ignoring hard blocks.
 *  - postNormalizationWinner: best eligible (non-blocked) by normalized score.
 *  - Divergence condition A: preNormalizationWinner ≠ postNormalizationWinner
 *    (happens when the unconstrained top scorer is hard-blocked).
 *  - Divergence condition B: classifyOutputToDecisionClass(output) ≠ postNormalizationWinner.
 *  - SHA-256 hash of synthesizedOutput is captured before engine runs and
 *    asserted unchanged after.
 *  - Any catch → persist { status:"failed", reason } — never silent omission.
 */

import { createHash } from "crypto";
import {
  DecisionClass,
  REVERSIBILITY_SCORES,
  DIMENSION_WEIGHTS,
  type DecisionClassScore,
  type ConvergenceResult,
  type TypedRejectionReason,
} from "./convergence-types";
import type { DecisionState } from "./decision-state";
import type { AdaptiveIntelligenceShape } from "@shared/adaptive-intelligence-shape";

// ── Classify synthesized output into a DecisionClass ─────────────────────────

const DECISION_CLASS_PATTERNS: Array<{ class: DecisionClass; patterns: RegExp[] }> = [
  { class: DecisionClass.RELEASE_AS_IS, patterns: [/release[\s_-]as[\s_-]is/i, /ship as[\s-]is/i, /launch as[\s-]is/i] },
  { class: DecisionClass.CANCEL,        patterns: [/\bcancel\b/i, /\bdo not proceed\b/i, /\bdo not launch\b/i, /\babandon\b/i, /\bnot proceed\b/i] },
  { class: DecisionClass.SILENT,        patterns: [/\bsilent\b/i, /\bquiet launch\b/i, /\bno announcement\b/i, /\bsoft launch\b/i] },
  { class: DecisionClass.PRIVATE,       patterns: [/\bprivate\b/i, /\binvite.only\b/i, /\blimited access\b/i, /\bclosed beta\b/i] },
  { class: DecisionClass.GEO_LIMIT,     patterns: [/\bgeo.limit/i, /\blimit.{0,20}geograph/i, /\bgeograph.{0,20}limit/i, /\bregional limit/i, /\bregion.restrict/i] },
  { class: DecisionClass.MODIFY,        patterns: [/\bmodify\b/i, /\bredesign\b/i, /\brevise\b/i, /\bchange.{0,20}before\b/i, /\bpivot\b/i] },
  { class: DecisionClass.DELAY,         patterns: [/\bdelay\b/i, /\bpostpon/i, /\bwait\b/i, /\bdefer\b/i, /\bpause\b/i] },
];

export function classifyOutputToDecisionClass(output: string): DecisionClass {
  const normalized = output.slice(0, 2000);
  for (const entry of DECISION_CLASS_PATTERNS) {
    if (entry.patterns.some(p => p.test(normalized))) return entry.class;
  }
  return DecisionClass.DELAY;
}

// ── Dimension resolution (deterministic field precedence) ────────────────────

function resolveDownsideRisk(decisionState: DecisionState, aiRaw: Record<string, unknown>): number {
  const riskProfile = (aiRaw.riskProfile as Record<string, unknown> | undefined) || {};
  const ai = (aiRaw.adaptiveIntelligence as AdaptiveIntelligenceShape | undefined) || {};
  const aiRiskProfile = (ai.riskProfile as Record<string, unknown> | undefined) || {};

  if (typeof riskProfile.downsideRisk === "number") return clamp(riskProfile.downsideRisk);
  if (decisionState.primaryRisk) {
    const riskText = decisionState.primaryRisk.toLowerCase();
    if (riskText.includes("catastrophic") || riskText.includes("irreversible") || riskText.includes("severe")) return 0.85;
    if (riskText.includes("high")) return 0.75;
    if (riskText.includes("medium") || riskText.includes("moderate")) return 0.50;
    if (riskText.includes("low")) return 0.25;
    return 0.50;
  }
  if (typeof aiRiskProfile.downsideRisk === "number") return clamp(aiRiskProfile.downsideRisk);
  return 0.50;
}

function resolveControl(decisionState: DecisionState, aiRaw: Record<string, unknown>): number {
  const ai = (aiRaw.adaptiveIntelligence as AdaptiveIntelligenceShape | undefined) || {};
  if (typeof aiRaw.controlSignal === "number") return clamp(aiRaw.controlSignal);
  if (typeof ai.controlSignal === "number") return clamp(ai.controlSignal);
  if (decisionState.authority && typeof (decisionState.authority as Record<string, unknown>).decisionConfidence === "number") {
    return clamp((decisionState.authority as Record<string, unknown>).decisionConfidence as number / 100);
  }
  const conf = decisionState.stability?.confidenceScore;
  if (typeof conf === "number") return clamp(conf / 100);
  return 0.50;
}

function resolveFeasibility(decisionState: DecisionState, aiRaw: Record<string, unknown>): number {
  const ai = (aiRaw.adaptiveIntelligence as AdaptiveIntelligenceShape | undefined) || {};
  if (typeof aiRaw.feasibilitySignal === "number") return clamp(aiRaw.feasibilitySignal);
  if (typeof ai.feasibilitySignal === "number") return clamp(ai.feasibilitySignal);
  const score = decisionState.execution?.executionReadinessScore;
  if (typeof score === "number") return clamp(score / 100);
  return 0.60;
}

function resolveUpsideOptional(decisionState: DecisionState, aiRaw: Record<string, unknown>): number {
  const ai = (aiRaw.adaptiveIntelligence as AdaptiveIntelligenceShape | undefined) || {};
  if (typeof aiRaw.upsideSignal === "number") return clamp(aiRaw.upsideSignal);
  if (typeof ai.upsideSignal === "number") return clamp(ai.upsideSignal);
  if (decisionState.constraintSelection?.candidates) {
    const candidates = decisionState.constraintSelection.candidates;
    const hasOpportunity = candidates.some(c => c.category === "opportunity");
    return hasOpportunity ? 0.65 : 0.45;
  }
  return 0.50;
}

// ── Helpers ──────────────────────────────────────────────────────────────────

function clamp(v: number): number {
  return Math.max(0, Math.min(1, v));
}

function scoreClass(
  dc: DecisionClass,
  downsideRisk: number,
  control: number,
  feasibility: number,
  upsideOptional: number,
  sequentialMode: boolean,
): { rawScore: number; effectiveReversibility: number } {
  let rev = REVERSIBILITY_SCORES[dc];
  if (sequentialMode) rev = clamp(rev + 0.10);
  const rawScore =
    rev * DIMENSION_WEIGHTS.reversibility +
    (1 - downsideRisk) * DIMENSION_WEIGHTS.downside_risk +
    control * DIMENSION_WEIGHTS.control +
    feasibility * DIMENSION_WEIGHTS.feasibility +
    upsideOptional * DIMENSION_WEIGHTS.upside_optional;
  return { rawScore, effectiveReversibility: rev };
}

/**
 * Pick the best decision class by raw score from all classes, ignoring hard blocks.
 * This is the PRE-normalization winner — unconstrained mathematical top scorer.
 */
function pickPreNormalizationWinner(scores: DecisionClassScore[]): DecisionClass {
  return [...scores].sort((a, b) => b.rawScore - a.rawScore)[0].decisionClass;
}

/**
 * Pick the best eligible (non-blocked) decision class by normalized score.
 * Falls back to the unblocked top by raw score if none are eligible.
 */
function pickPostNormalizationWinner(scores: DecisionClassScore[]): DecisionClass {
  const eligible = scores.filter(s => !s.hardBlocked);
  if (eligible.length === 0) {
    return [...scores].sort((a, b) => b.normalizedScore - a.normalizedScore)[0].decisionClass;
  }
  return [...eligible].sort((a, b) => b.normalizedScore - a.normalizedScore)[0].decisionClass;
}

function pickRejectionReason(winner: DecisionClassScore, loser: DecisionClassScore): TypedRejectionReason {
  if (loser.feasibility < 0.30) return "infeasible";
  if (loser.downsideRisk > winner.downsideRisk + 0.10) return "higher_downside_risk";
  if (loser.control < winner.control - 0.15) return "lower_control";
  if (loser.upsideOptional < winner.upsideOptional - 0.10) return "destroys_optionality";
  return "lower_reversibility";
}

function buildJustification(
  primary: DecisionClass,
  dominantConstraint: string,
  topScores: DecisionClassScore[],
  rejected: DecisionClass | null,
  rejectionReason: TypedRejectionReason | null,
): string {
  const top = topScores.find(s => s.decisionClass === primary) || topScores[0];
  const contributions = [
    { name: "reversibility", score: top.reversibility },
    { name: "downside protection", score: 1 - top.downsideRisk },
    { name: "control", score: top.control },
    { name: "feasibility", score: top.feasibility },
    { name: "optionality", score: top.upsideOptional },
  ];
  contributions.sort((a, b) => b.score - a.score);
  const dims = [contributions[0].name, contributions[1].name];

  const line1 = `${primary} selected.`;
  const line2 = `Dominant constraint: ${dominantConstraint}.`;
  const line3 = `Top score drivers: ${dims.join(", ")}.`;
  const line4 = rejected && rejectionReason
    ? `${rejected} rejected due to ${rejectionReason.replace(/_/g, " ")}.`
    : "";
  return [line1, line2, line3, line4].filter(Boolean).join(" ");
}

// ── Main engine entry point ───────────────────────────────────────────────────
// Task #1769: renamed from `runDecisionConvergenceEngine` to
// `runPostSynthesisCoherenceAudit` to reflect its true role: it is a
// post-synthesis audit of the convergence between the AI-classified decision
// type and the engine's scored winner — not a "convergence engine" that drives
// decisions. The old name implied it was a forcing function; the new name makes
// clear it is a read-only diagnostic audit. No logic change.

export async function runPostSynthesisCoherenceAudit(params: {
  synthesizedOutput: string;
  decisionState: DecisionState;
  aiRaw: Record<string, unknown>;
  sequentialMode: boolean;
}): Promise<ConvergenceResult> {
  const { synthesizedOutput, decisionState, aiRaw, sequentialMode } = params;
  const executedAtMs = Date.now();

  const synthesizedOutputHash = createHash("sha256")
    .update(synthesizedOutput)
    .digest("hex");

  try {
    const downsideRisk    = resolveDownsideRisk(decisionState, aiRaw);
    const control         = resolveControl(decisionState, aiRaw);
    const feasibility     = resolveFeasibility(decisionState, aiRaw);
    const upsideOptional  = resolveUpsideOptional(decisionState, aiRaw);

    // Hard block: RELEASE_AS_IS suppressed when risk is severe and control is low
    const hardBlockedDecisions: DecisionClass[] = [];
    if (downsideRisk >= 0.85 && control <= 0.30) {
      hardBlockedDecisions.push(DecisionClass.RELEASE_AS_IS);
    }

    // Score all classes (sequential bonus applied to reversibility before scoring)
    const allScores: DecisionClassScore[] = Object.values(DecisionClass).map(dc => {
      const hardBlocked = hardBlockedDecisions.includes(dc);
      const { rawScore, effectiveReversibility } = scoreClass(dc, downsideRisk, control, feasibility, upsideOptional, sequentialMode);
      return {
        decisionClass: dc,
        reversibility: effectiveReversibility,
        downsideRisk,
        control,
        feasibility,
        upsideOptional,
        rawScore,
        normalizedScore: 0,
        hardBlocked,
        hardBlockReason: hardBlocked ? "downside_risk≥0.85 AND control≤0.30" : null,
      };
    });

    // Normalize: proportional share of total raw score
    const totalScore = allScores.reduce((sum, s) => sum + s.rawScore, 0);
    for (const s of allScores) {
      s.normalizedScore = totalScore > 0 ? s.rawScore / totalScore : 0;
    }

    // Pre-normalization winner: unconstrained mathematical top scorer (ignores hard blocks)
    const preNormalizationWinner = pickPreNormalizationWinner(allScores);
    // Post-normalization winner: best eligible (non-blocked) class by normalized score
    const postNormalizationWinner = pickPostNormalizationWinner(allScores);

    const primaryDecision = classifyOutputToDecisionClass(synthesizedOutput);
    const dominantConstraint = decisionState.dominantConstraint || decisionState.dominantConstraintCanonical || "unresolved";

    // Divergence condition A: unconstrained winner ≠ constrained winner
    // (occurs when the top-scoring class is hard-blocked)
    const divergenceReasons: string[] = [];
    if (preNormalizationWinner !== postNormalizationWinner) {
      divergenceReasons.push(`pre-normalization winner (${preNormalizationWinner}) ≠ post-normalization winner (${postNormalizationWinner})`);
    }
    // Divergence condition B: AI classified output ≠ engine winner
    if (primaryDecision !== postNormalizationWinner) {
      divergenceReasons.push(`classifyDecisionType(synthesizedOutput)="${primaryDecision}" ≠ convergence winner="${postNormalizationWinner}"`);
    }
    const divergenceFlag = divergenceReasons.length > 0;

    // Rejected alternative: second-best eligible class
    const sortedByNorm = [...allScores].sort((a, b) => b.normalizedScore - a.normalizedScore);
    const winnerScore = allScores.find(s => s.decisionClass === postNormalizationWinner)!;
    const secondScore = sortedByNorm.find(s => !s.hardBlocked && s.decisionClass !== postNormalizationWinner) || null;
    const rejected = secondScore ? secondScore.decisionClass : null;
    const rejectionReason = rejected && secondScore ? pickRejectionReason(winnerScore, secondScore) : null;

    const justification = buildJustification(postNormalizationWinner, dominantConstraint, sortedByNorm, rejected, rejectionReason);

    // Integrity check: synthesizedOutput must not have mutated during execution
    const hashAfter = createHash("sha256").update(synthesizedOutput).digest("hex");
    if (hashAfter !== synthesizedOutputHash) {
      return {
        status: "failed",
        reason: "synthesizedOutput hash changed during convergence engine execution — integrity violation",
        synthesizedOutputHash,
        allScores,
        primaryDecision,
        preNormalizationWinner,
        postNormalizationWinner,
        rejectedAlternative: null,
        rejectionReason: null,
        hardBlockedDecisions,
        divergenceFlag: true,
        divergenceReasons: ["hash_integrity_violation"],
        justification: "",
        dominantConstraint,
        sequentialMode,
        rawScoreBeforeSequentialBonus: null,
        classifyDecisionTypeMatch: false,
        executedAtMs,
      };
    }

    // rawScoreBeforeSequentialBonus: winner's score WITHOUT the sequential +0.10 bonus
    const rawScoreBeforeSequentialBonus = sequentialMode
      ? scoreClass(postNormalizationWinner, downsideRisk, control, feasibility, upsideOptional, false).rawScore
      : null;

    return {
      status: "ok",
      synthesizedOutputHash,
      allScores,
      primaryDecision,
      preNormalizationWinner,
      postNormalizationWinner,
      rejectedAlternative: rejected,
      rejectionReason,
      hardBlockedDecisions,
      divergenceFlag,
      divergenceReasons,
      justification,
      dominantConstraint,
      sequentialMode,
      rawScoreBeforeSequentialBonus,
      classifyDecisionTypeMatch: primaryDecision === postNormalizationWinner,
      executedAtMs,
    };
  } catch (err: unknown) {
    const reason = err instanceof Error ? err.message : String(err);
    return {
      status: "failed",
      reason: reason.slice(0, 500),
      synthesizedOutputHash,
      allScores: [],
      primaryDecision: DecisionClass.DELAY,
      preNormalizationWinner: DecisionClass.DELAY,
      postNormalizationWinner: DecisionClass.DELAY,
      rejectedAlternative: null,
      rejectionReason: null,
      hardBlockedDecisions: [],
      divergenceFlag: false,
      divergenceReasons: [],
      justification: "",
      dominantConstraint: "unresolved",
      sequentialMode,
      rawScoreBeforeSequentialBonus: null,
      classifyDecisionTypeMatch: false,
      executedAtMs,
    };
  }
}
