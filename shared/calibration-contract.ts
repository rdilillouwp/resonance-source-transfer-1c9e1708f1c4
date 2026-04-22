// Task #967 — Adaptive Decision Calibration contract.
//
// Pure module. No I/O. Safe to import from server (storage / falsifiability
// evaluator / public-response assembler) and from tests. Owns:
//
//   - the deterministic context_key derivation,
//   - the four calibration signals (accuracy, evidence-composition,
//     disagreement-frequency, reversibility),
//   - the bounded adjustments those signals translate into,
//   - the rules that decide when calibration must be skipped (sparse data,
//     materially-disagreeing signals, would-increase-confidence, etc.),
//   - the deterministic mapping from a profile + current-run composition
//     onto a presentation/gating cap.
//
// Non-negotiables (see .local/tasks/task-967.md):
//   * Calibration may only REDUCE confidence / weaken decision strength /
//     tighten downgrade thresholds. It MUST NEVER raise confidence beyond
//     what the current run's evidence supports.
//   * Calibration MUST NEVER rewrite reasoning, content, or past artifacts.
//   * Two equivalent runs in the same context MUST receive the same
//     calibration treatment.
//   * Sparse/noisy data → no calibration applied. Default behavior preserved.

import type {
  ConfidencePosture,
  EvidenceCategory,
  ReversibilityClass,
} from "./canonical-types";

// ── Tunables (single shared location) ──────────────────────────────────────

/** Below this many resolved runs the profile is considered too sparse to
 *  drive any calibration. Skip with reason `sparse_data`. */
export const CALIBRATION_MIN_SAMPLES = 5;

/** A signal "votes cautious" when its computed adjustment lowers the cap
 *  by at least this magnitude (in the [0,1] cap-strength space). */
export const CALIBRATION_SIGNAL_VOTE_THRESHOLD = 0.05;

/** When the four signals cannot agree on a direction (some materially
 *  cautious, some materially bullish), we treat the profile as noisy and
 *  skip calibration with reason `noisy_signals`. "Materially bullish" is
 *  any signal that would suggest raising confidence — we never honor
 *  upward votes, but their presence alongside cautious votes still flags
 *  the profile as inconsistent. */
export const CALIBRATION_NOISE_DIRECTION_GAP = 2;

/** Held-rate floor at or below which we treat the context as historically
 *  unreliable and force the strongest cautious cap. */
export const CALIBRATION_LOW_ACCURACY_HELD_RATE = 0.4;
/** Held-rate ceiling at or above which the context has consistently held
 *  up — we still never raise confidence, but the cautious cap is removed. */
export const CALIBRATION_HIGH_ACCURACY_HELD_RATE = 0.75;

/** Falsified-rate floor at or above which we apply maximum caution. */
export const CALIBRATION_HIGH_FALSIFIED_RATE = 0.35;

/** Material disagreement rate at or above which we tighten downgrade. */
export const CALIBRATION_HIGH_DISAGREEMENT_RATE = 0.5;

/** Verified-evidence ratio at or below which we cap posture even on
 *  otherwise stable contexts. */
export const CALIBRATION_LOW_VERIFIED_RATIO = 0.3;

// ── Context key derivation ─────────────────────────────────────────────────

/** Bucket for an evidence-composition profile so similar runs share a key.
 *  verified-heavy: verified ratio ≥ 0.6
 *  inferred-heavy: inferred ratio ≥ 0.5 and verified < 0.3
 *  assumption-heavy: assumptions ratio ≥ 0.5
 *  mixed: everything else */
export type EvidenceCompositionBucket =
  | "verified_heavy"
  | "mixed"
  | "assumption_heavy"
  | "inferred_heavy";

export interface EvidenceCompositionRatios {
  verified: number;
  assumptions: number;
  inferred: number;
}

export function bucketEvidenceComposition(
  ratios: EvidenceCompositionRatios,
): EvidenceCompositionBucket {
  const v = clamp01(ratios.verified);
  const a = clamp01(ratios.assumptions);
  const i = clamp01(ratios.inferred);
  if (v >= 0.6) return "verified_heavy";
  if (i >= 0.5 && v < 0.3) return "inferred_heavy";
  if (a >= 0.5) return "assumption_heavy";
  return "mixed";
}

/** Inputs to the deterministic context_key function. Same inputs always
 *  produce the same key. */
export interface CalibrationContextInputs {
  /** Coarse decision type (e.g. routeFamily / routeProfile / "unknown"). */
  decisionType: string | null | undefined;
  /** Evidence-composition fractions for the current run. */
  evidence: EvidenceCompositionRatios | null | undefined;
  /** Reversibility class of the recommended action / decision. */
  reversibility: ReversibilityClass | null | undefined;
}

const KEY_VERSION = "v1";

/**
 * Deterministic key for grouping comparable runs. Same inputs → same key.
 * Coarse on purpose so samples accumulate; specific enough to be meaningful.
 */
export function deriveContextKey(input: CalibrationContextInputs): string {
  const decisionType = normalizeDecisionType(input.decisionType);
  const evidenceBucket = input.evidence
    ? bucketEvidenceComposition(input.evidence)
    : "mixed";
  const reversibility = input.reversibility ?? "costly_to_reverse";
  return `${KEY_VERSION}|${decisionType}|${evidenceBucket}|${reversibility}`;
}

function normalizeDecisionType(s: string | null | undefined): string {
  if (typeof s !== "string") return "unknown";
  const trimmed = s.trim().toLowerCase();
  if (trimmed.length === 0) return "unknown";
  return trimmed.replace(/[^a-z0-9_-]/g, "_").slice(0, 64);
}

function clamp01(n: number): number {
  if (!Number.isFinite(n)) return 0;
  if (n < 0) return 0;
  if (n > 1) return 1;
  return n;
}

// ── Calibration profile + signals ──────────────────────────────────────────

/** The shape consumed by the signal computer. Mirrors the persisted row
 *  but does not depend on Drizzle types. */
export interface CalibrationProfileSnapshot {
  contextKey: string;
  totalRuns: number;
  resolvedRuns: number;
  heldRate: number;
  falsifiedRate: number;
  disagreementRate: number;
  avgVerifiedRatio: number;
  avgAssumptionsRatio: number;
  avgInferredRatio: number;
  avgReversibilityClass: ReversibilityClass | null;
}

/** Direction a signal is voting. `cautious` lowers the cap; `bullish`
 *  would raise confidence (NEVER honored — only used to detect noise);
 *  `neutral` means the signal does not move the cap. */
export type SignalDirection = "cautious" | "neutral" | "bullish";

export interface CalibrationSignal {
  id: "accuracy" | "evidence_composition" | "disagreement" | "reversibility";
  direction: SignalDirection;
  /** Magnitude in [0,1] of the cap reduction this signal proposes. */
  capReduction: number;
  /** Short, internal-only diagnostic note. */
  note: string;
}

export interface CalibrationCurrentRun {
  evidence: EvidenceCompositionRatios | null;
  reversibility: ReversibilityClass | null;
  /** True when the current run's own assessment exposes material
   *  disagreement between viable candidates. */
  hasMaterialDisagreement: boolean;
}

export function computeCalibrationSignals(
  profile: CalibrationProfileSnapshot,
  current: CalibrationCurrentRun,
): CalibrationSignal[] {
  const signals: CalibrationSignal[] = [];

  // (1) Accuracy — held vs falsified rate.
  signals.push(computeAccuracySignal(profile));

  // (2) Evidence composition — averaged across past runs, intersected
  //     with the current run's composition.
  signals.push(computeEvidenceCompositionSignal(profile, current.evidence));

  // (3) Disagreement frequency — historical frequency, amplified when the
  //     current run also exposes disagreement.
  signals.push(
    computeDisagreementSignal(profile, current.hasMaterialDisagreement),
  );

  // (4) Reversibility — cautious for irreversible-leaning contexts.
  signals.push(computeReversibilitySignal(profile, current.reversibility));

  return signals;
}

function computeAccuracySignal(p: CalibrationProfileSnapshot): CalibrationSignal {
  const held = clamp01(p.heldRate);
  const falsified = clamp01(p.falsifiedRate);
  if (falsified >= CALIBRATION_HIGH_FALSIFIED_RATE) {
    return {
      id: "accuracy",
      direction: "cautious",
      capReduction: 0.4,
      note: `falsified_rate=${falsified.toFixed(2)} ≥ ${CALIBRATION_HIGH_FALSIFIED_RATE}`,
    };
  }
  if (held <= CALIBRATION_LOW_ACCURACY_HELD_RATE) {
    return {
      id: "accuracy",
      direction: "cautious",
      capReduction: 0.25,
      note: `held_rate=${held.toFixed(2)} ≤ ${CALIBRATION_LOW_ACCURACY_HELD_RATE}`,
    };
  }
  // Strong "bullish" signal: very high held + very low falsified means
  // the historical accuracy is high. Bullish votes are NEVER honored —
  // we use them only for detecting noisy / internally-inconsistent
  // profiles (cautious + bullish = inconsistent → skip).
  if (held >= CALIBRATION_HIGH_ACCURACY_HELD_RATE && falsified < 0.1) {
    return {
      id: "accuracy",
      direction: "bullish",
      capReduction: 0,
      note: `held_rate=${held.toFixed(2)} bullish (never honored)`,
    };
  }
  return { id: "accuracy", direction: "neutral", capReduction: 0, note: "stable" };
}

function computeEvidenceCompositionSignal(
  p: CalibrationProfileSnapshot,
  current: EvidenceCompositionRatios | null,
): CalibrationSignal {
  // Use the lower of (historical avg verified, current verified) as the
  // operative signal — calibration must never override a current run that
  // has more verified evidence than the historical average suggests.
  const histVerified = clamp01(p.avgVerifiedRatio);
  const curVerified = current ? clamp01(current.verified) : histVerified;
  const operativeVerified = Math.min(histVerified, curVerified);
  if (operativeVerified <= CALIBRATION_LOW_VERIFIED_RATIO) {
    return {
      id: "evidence_composition",
      direction: "cautious",
      capReduction: 0.2,
      note: `verified_ratio=${operativeVerified.toFixed(2)} ≤ ${CALIBRATION_LOW_VERIFIED_RATIO}`,
    };
  }
  // Bullish (never honored): historically and currently verified-heavy.
  if (operativeVerified >= 0.7) {
    return {
      id: "evidence_composition",
      direction: "bullish",
      capReduction: 0,
      note: `verified_ratio=${operativeVerified.toFixed(2)} bullish (never honored)`,
    };
  }
  return {
    id: "evidence_composition",
    direction: "neutral",
    capReduction: 0,
    note: `verified_ratio=${operativeVerified.toFixed(2)}`,
  };
}

function computeDisagreementSignal(
  p: CalibrationProfileSnapshot,
  currentHasDisagreement: boolean,
): CalibrationSignal {
  const rate = clamp01(p.disagreementRate);
  if (rate >= CALIBRATION_HIGH_DISAGREEMENT_RATE) {
    return {
      id: "disagreement",
      direction: "cautious",
      capReduction: currentHasDisagreement ? 0.3 : 0.15,
      note: `disagreement_rate=${rate.toFixed(2)} ≥ ${CALIBRATION_HIGH_DISAGREEMENT_RATE}`,
    };
  }
  if (currentHasDisagreement) {
    return {
      id: "disagreement",
      direction: "cautious",
      capReduction: 0.1,
      note: "current_run_has_disagreement",
    };
  }
  // Bullish (never honored): consistently low disagreement context.
  if (rate <= 0.1) {
    return {
      id: "disagreement",
      direction: "bullish",
      capReduction: 0,
      note: `disagreement_rate=${rate.toFixed(2)} bullish (never honored)`,
    };
  }
  return {
    id: "disagreement",
    direction: "neutral",
    capReduction: 0,
    note: `disagreement_rate=${rate.toFixed(2)}`,
  };
}

function computeReversibilitySignal(
  p: CalibrationProfileSnapshot,
  current: ReversibilityClass | null,
): CalibrationSignal {
  // Effective reversibility = the more conservative of (historical, current).
  const histRank = reversibilityRank(p.avgReversibilityClass);
  const curRank = reversibilityRank(current);
  const effective = Math.max(histRank, curRank);
  if (effective >= 2) {
    return {
      id: "reversibility",
      direction: "cautious",
      capReduction: 0.3,
      note: "irreversible_context",
    };
  }
  if (effective === 1) {
    return {
      id: "reversibility",
      direction: "cautious",
      capReduction: 0.1,
      note: "costly_to_reverse_context",
    };
  }
  // Bullish (never honored): both history and current run are reversible.
  return {
    id: "reversibility",
    direction: "bullish",
    capReduction: 0,
    note: "reversible_context bullish (never honored)",
  };
}

function reversibilityRank(c: ReversibilityClass | null | undefined): number {
  if (c === "irreversible") return 2;
  if (c === "costly_to_reverse") return 1;
  return 0; // reversible / unknown
}

// ── Apply calibration ──────────────────────────────────────────────────────

/** Concrete cap that the assembler applies. Any field that is `null` is
 *  not changed from the generator's draft. */
export interface CalibrationApplication {
  applied: boolean;
  /** Why we did or did not apply (sparse_data, noisy_signals, applied,
   *  would_increase_confidence, no_movement). */
  reason: string;
  /** New ceiling for confidence posture. NEVER raises. */
  postureCap: ConfidencePosture | null;
  /** True → strip embedded "decisive factor" + "falsifiability" signals
   *  to weaken the rendered decision strength. */
  weakenDecisionStrength: boolean;
  /** True → tighten downgrade thresholds; the assembler converts any
   *  qualified outcome into honest_failure when this is set. */
  tightenDowngrade: boolean;
  /** Computed signals (kept for telemetry). */
  signals: CalibrationSignal[];
}

const POSTURE_RANK: Record<ConfidencePosture, number> = {
  not_enough_signal: 0,
  useful_but_conditional: 1,
  strongly_supported: 2,
};

/** Pure mapping from a profile + current-run composition to a calibration
 *  application. Deterministic given the same inputs (same signals → same
 *  caps). Falls back to no-op (and records why) for sparse/noisy data. */
export function deriveCalibrationApplication(
  profile: CalibrationProfileSnapshot | null,
  current: CalibrationCurrentRun,
  currentPosture: ConfidencePosture,
): CalibrationApplication {
  if (!profile || profile.resolvedRuns < CALIBRATION_MIN_SAMPLES) {
    return noOp("sparse_data", []);
  }
  const signals = computeCalibrationSignals(profile, current);
  const cautiousVotes = signals.filter(
    s => s.direction === "cautious" && s.capReduction >= CALIBRATION_SIGNAL_VOTE_THRESHOLD,
  );
  const bullishVotes = signals.filter(s => s.direction === "bullish");
  if (cautiousVotes.length > 0 && bullishVotes.length >= CALIBRATION_NOISE_DIRECTION_GAP) {
    return noOp("noisy_signals", signals);
  }

  const totalReduction = cautiousVotes.reduce((acc, s) => acc + s.capReduction, 0);
  let postureCap: ConfidencePosture | null = null;
  let weakenDecisionStrength = false;
  let tightenDowngrade = false;

  if (totalReduction >= 0.55) {
    // Strong evidence the context is unreliable — force not_enough_signal
    // when the draft is anything stronger.
    postureCap = "not_enough_signal";
    weakenDecisionStrength = true;
    tightenDowngrade = true;
  } else if (totalReduction >= 0.25) {
    // Moderate caution — cap at useful_but_conditional and tie-break
    // toward the more cautious outcome on the boundary.
    postureCap = "useful_but_conditional";
    weakenDecisionStrength = true;
    // Tie-break for borderline cases: the spec requires a tighter
    // downgrade threshold whenever an irreversibility-leaning context
    // is involved, even at moderate caution.
    if (signals.some(s => s.id === "reversibility" && s.direction === "cautious")) {
      tightenDowngrade = true;
    }
  } else {
    return noOp("no_movement", signals);
  }

  // Never RAISE confidence. If the proposed cap would not actually be a
  // downgrade, fall back to no-op.
  if (postureCap && POSTURE_RANK[postureCap] >= POSTURE_RANK[currentPosture]) {
    return {
      applied: false,
      reason: "would_increase_confidence",
      postureCap: null,
      weakenDecisionStrength: false,
      tightenDowngrade: false,
      signals,
    };
  }

  return {
    applied: true,
    reason: "applied",
    postureCap,
    weakenDecisionStrength,
    tightenDowngrade,
    signals,
  };
}

function noOp(reason: string, signals: CalibrationSignal[]): CalibrationApplication {
  return {
    applied: false,
    reason,
    postureCap: null,
    weakenDecisionStrength: false,
    tightenDowngrade: false,
    signals,
  };
}

// ── Profile aggregation math ───────────────────────────────────────────────

/** Update aggregates after a single resolved run lands. Pure function so
 *  the storage layer's UPSERT can read prior counters and produce the new
 *  ones in one place (and so we can unit-test the math in isolation). */
export interface CalibrationUpdateInput {
  resolvedStatus: "HELD" | "FALSIFIED" | "INCONCLUSIVE";
  hadMaterialDisagreement: boolean;
  evidence: EvidenceCompositionRatios | null;
  reversibility: ReversibilityClass | null;
}

export function applyResolvedRunToProfile(
  prior: CalibrationProfileSnapshot,
  update: CalibrationUpdateInput,
): CalibrationProfileSnapshot {
  const heldCount = (update.resolvedStatus === "HELD" ? 1 : 0);
  const falsifiedCount = (update.resolvedStatus === "FALSIFIED" ? 1 : 0);
  const inconclusiveCount = (update.resolvedStatus === "INCONCLUSIVE" ? 1 : 0);
  const newResolved = prior.resolvedRuns + 1;
  const newTotalRuns = prior.totalRuns + 1;
  const heldTotal = priorCount(prior.heldRate, prior.resolvedRuns) + heldCount;
  const falsifiedTotal = priorCount(prior.falsifiedRate, prior.resolvedRuns) + falsifiedCount;
  const disagreementTotal =
    priorCount(prior.disagreementRate, prior.resolvedRuns) +
    (update.hadMaterialDisagreement ? 1 : 0);

  const ev = update.evidence ?? { verified: 0, assumptions: 0, inferred: 0 };
  const newAvgVerified =
    (prior.avgVerifiedRatio * prior.resolvedRuns + clamp01(ev.verified)) / newResolved;
  const newAvgAssumptions =
    (prior.avgAssumptionsRatio * prior.resolvedRuns + clamp01(ev.assumptions)) / newResolved;
  const newAvgInferred =
    (prior.avgInferredRatio * prior.resolvedRuns + clamp01(ev.inferred)) / newResolved;

  // Reversibility "average" is the mode, but we approximate by holding the
  // most-cautious class observed — never lets historical averaging hide an
  // irreversible run.
  const incomingRank = reversibilityRank(update.reversibility);
  const priorRank = reversibilityRank(prior.avgReversibilityClass);
  const dominantClass: ReversibilityClass | null =
    incomingRank > priorRank
      ? (update.reversibility ?? prior.avgReversibilityClass)
      : prior.avgReversibilityClass ?? update.reversibility ?? null;

  return {
    contextKey: prior.contextKey,
    totalRuns: newTotalRuns,
    resolvedRuns: newResolved,
    heldRate: heldTotal / newResolved,
    falsifiedRate: falsifiedTotal / newResolved,
    disagreementRate: disagreementTotal / newResolved,
    avgVerifiedRatio: newAvgVerified,
    avgAssumptionsRatio: newAvgAssumptions,
    avgInferredRatio: newAvgInferred,
    avgReversibilityClass: dominantClass,
  };
}

function priorCount(rate: number, n: number): number {
  return Math.round(clamp01(rate) * Math.max(0, n));
}

// ── Public debug shapes ────────────────────────────────────────────────────

export type { ConfidencePosture, EvidenceCategory, ReversibilityClass };
