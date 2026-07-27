// ═══════════════════════════════════════════════════════════════════════════
// CROSS-PHASE CONTRADICTION REFEREE — Task #835
// ═══════════════════════════════════════════════════════════════════════════
//
// Runtime subsystem that runs after the final analytical phase and before the
// delivery gate. It evaluates a frozen `CrossPhaseEvaluationContext` against
// six cross-phase contradiction rules in this fixed order:
//
//   R6  CERTIFICATE_PRECONDITION_VIOLATION  (BLOCKING)
//   R1  TIER_ASSERTION_MISMATCH             (BLOCKING)
//   R2  CONSTRAINT_INVERSION                (BLOCKING)
//   R5  CONFIDENCE_FLOOR_VIOLATION          (BLOCKING; ADVISORY under IDM)
//   R3  TONAL_REGISTER_DRIFT                (REPAIRABLE)
//   R4  PHASE_FAMILY_CONTAMINATION          (REPAIRABLE)
//
// Disposition lifecycle per firing:
//   detected | repaired | escalated | blocked | superseded | ignored_by_exception
//
// One blocking firing is marked `dispositive`; other concurrent blockers are
// `superseded`. Repairable firings on the same affected phase are grouped and
// re-executed exactly once with stricter prompting; if they still trip on the
// fresh post-repair snapshot they `escalated` to blocking.
//
// This subsystem is additive to ADES. It never mutates ADES decisions or
// rewrites runtime state outside the documented append-only AI fields.
// ═══════════════════════════════════════════════════════════════════════════

import { createHash } from "crypto";
import { storage } from "../../storage";
import { logSessionEvent } from "./audit-logger";
import { resolvePhaseFamily, PHASE_FAMILY_MARKERS as CANONICAL_PHASE_FAMILY_MARKERS, readActiveCompositionView, type PhaseFamily } from "./decision-route-authority";
import { TIER_ASSERTING_PHASE_IDS, resolveCanonicalRouteAuthority } from "./phase-classification";
import { featureFlags } from "./feature-flags";
import { type InevitableDecisionModeState } from "./inevitable-decision-mode";
import type { AdaptiveIntelligenceShape } from "@shared/adaptive-intelligence-shape";

function isInevitableActive(mode: InevitableDecisionModeState | null | undefined): boolean {
  return !!mode && mode.active === true;
}

// ── Public skip code (extends certificate skip enumeration) ───────────────
export const CROSS_PHASE_CONTRADICTION_WITHHOLD = "CROSS_PHASE_CONTRADICTION_WITHHOLD" as const;

// ═══════════════════════════════════════════════════════════════════════════
// CANONICAL TYPES (Task #835 §B)
// ═══════════════════════════════════════════════════════════════════════════

export type CrossPhaseRuleId =
  | "R1_TIER_ASSERTION_MISMATCH"
  | "R2_CONSTRAINT_INVERSION"
  | "R3_TONAL_REGISTER_DRIFT"
  | "R4_PHASE_FAMILY_CONTAMINATION"
  | "R5_CONFIDENCE_FLOOR_VIOLATION"
  | "R6_CERTIFICATE_PRECONDITION_VIOLATION";

export type CrossPhaseRuleSeverity = "blocking" | "repairable" | "advisory";

export type CrossPhaseRuleDisposition =
  | "detected"
  | "repaired"
  | "escalated"
  | "blocked"
  | "superseded"
  | "ignored_by_exception";

/** Backwards-compatible short id used by older call sites & tests. */
export type RuleId = "R1" | "R2" | "R3" | "R4" | "R5" | "R6";
export type RuleSeverity = CrossPhaseRuleSeverity;

const RULE_SHORT_TO_LONG: Record<RuleId, CrossPhaseRuleId> = {
  R1: "R1_TIER_ASSERTION_MISMATCH",
  R2: "R2_CONSTRAINT_INVERSION",
  R3: "R3_TONAL_REGISTER_DRIFT",
  R4: "R4_PHASE_FAMILY_CONTAMINATION",
  R5: "R5_CONFIDENCE_FLOOR_VIOLATION",
  R6: "R6_CERTIFICATE_PRECONDITION_VIOLATION",
};

const RULE_LONG_TO_SHORT: Record<CrossPhaseRuleId, RuleId> = {
  R1_TIER_ASSERTION_MISMATCH: "R1",
  R2_CONSTRAINT_INVERSION: "R2",
  R3_TONAL_REGISTER_DRIFT: "R3",
  R4_PHASE_FAMILY_CONTAMINATION: "R4",
  R5_CONFIDENCE_FLOOR_VIOLATION: "R5",
  R6_CERTIFICATE_PRECONDITION_VIOLATION: "R6",
};

export const RULE_SEVERITY: Record<CrossPhaseRuleId, CrossPhaseRuleSeverity> = {
  R1_TIER_ASSERTION_MISMATCH: "blocking",
  R2_CONSTRAINT_INVERSION: "blocking",
  R3_TONAL_REGISTER_DRIFT: "repairable",
  R4_PHASE_FAMILY_CONTAMINATION: "repairable",
  R5_CONFIDENCE_FLOOR_VIOLATION: "blocking",
  R6_CERTIFICATE_PRECONDITION_VIOLATION: "blocking",
};

export const RULE_TITLE: Record<CrossPhaseRuleId, string> = {
  R1_TIER_ASSERTION_MISMATCH: "tier_assertion_mismatch",
  R2_CONSTRAINT_INVERSION: "constraint_inversion",
  R3_TONAL_REGISTER_DRIFT: "tonal_register_drift",
  R4_PHASE_FAMILY_CONTAMINATION: "phase_family_contamination",
  R5_CONFIDENCE_FLOOR_VIOLATION: "confidence_floor_violation",
  R6_CERTIFICATE_PRECONDITION_VIOLATION: "certificate_precondition_violation",
};

/** Deterministic order required by Task #835 §C. */
export const RULE_EVALUATION_ORDER: readonly CrossPhaseRuleId[] = [
  "R6_CERTIFICATE_PRECONDITION_VIOLATION",
  "R1_TIER_ASSERTION_MISMATCH",
  "R2_CONSTRAINT_INVERSION",
  "R5_CONFIDENCE_FLOOR_VIOLATION",
  "R3_TONAL_REGISTER_DRIFT",
  "R4_PHASE_FAMILY_CONTAMINATION",
] as const;

// ═══════════════════════════════════════════════════════════════════════════
// SNAPSHOT INPUTS (R1..R6 sources)
// ═══════════════════════════════════════════════════════════════════════════

export interface PhaseAssertion {
  phaseId: string;
  text: string;
  declaredTier?: string | null;
}

export interface ConstraintRanking {
  phaseId: string;
  rankedConstraintIds: string[];
}

export interface ToneSignal {
  phaseId: string;
  register: string;
}

export interface PhaseExecutionRecord {
  phaseId: string;
  family: PhaseFamily | null;
  passed: boolean;
  /** Free-text excerpt of the phase's output, used for R4 marker scanning. */
  outputText?: string;
}

// ── R2: dominant-constraint normalization ─────────────────────────────────
export type DominantConstraintKind =
  | "numeric_cap"
  | "forbidden_action"
  | "required_action"
  | "bounded_range"
  | "qualitative_guardrail";

export type RecommendationEffectWindow =
  | "immediate"
  | "monthly"
  | "annual"
  | "multi_period";

export interface NormalizedDominantConstraint {
  kind: DominantConstraintKind;
  /** User-facing name (e.g. "monthly housing ceiling $2,000"). */
  label: string;
  /** Numeric ceiling for numeric_cap / bounded_range upper bound. */
  numericCap?: number;
  /** Numeric floor for bounded_range. */
  numericFloor?: number;
  /** Forbidden action id for forbidden_action (e.g. "sign_lease_with_escalator"). */
  forbiddenActionId?: string;
  /** Required action id for required_action. */
  requiredActionId?: string;
  /** Free-text guardrail summary for qualitative_guardrail. */
  guardrailText?: string;
  /** Period the constraint applies to (matches recommendation effect window). */
  period?: RecommendationEffectWindow;
}

export interface NormalizedRecommendation {
  /** User-facing label (e.g. "sign 3-year lease at $1,950/mo with 4% annual escalator"). */
  label: string;
  effectWindow: RecommendationEffectWindow;
  /** For numeric recommendations, the value(s) projected over time. */
  numericProjection?: ReadonlyArray<{ period: string; value: number }>;
  /** Action id taken for action-typed recommendations. */
  actionId?: string;
}

// ── R4: phase-family marker registry ──────────────────────────────────────
/** R4 sources its per-family marker vocabulary from the canonical taxonomy
 *  module (`decision-route-authority.ts`), where PhaseFamily and
 *  PHASE_FAMILY_REGISTRY also live. Re-exported here for back-compat with
 *  test fixtures and downstream callers — DO NOT redefine the markers
 *  locally; edit the canonical registry instead (Task #835 §E.R4).         */
export const PHASE_FAMILY_MARKERS = CANONICAL_PHASE_FAMILY_MARKERS;

export const R4_CONTAMINATION_MARKER_THRESHOLD = 2;

// ═══════════════════════════════════════════════════════════════════════════
// FROZEN EVALUATION CONTEXT (snapshot)
// ═══════════════════════════════════════════════════════════════════════════

export interface CrossPhaseEvaluationContext {
  sessionId: number;
  routeProfile: string | null;
  /** Authoritative tier from phase-classification.ts. */
  authoritativeTier: string | null;
  phaseTierAssertions: PhaseAssertion[];
  /** R2: dominant constraint from constraint-selection-engine. */
  dominantConstraint: NormalizedDominantConstraint | null;
  /** R2: final recommendation in normalized form. */
  finalRecommendation: NormalizedRecommendation | null;
  /** Legacy/auxiliary R2 input: per-phase rankings (for ordering inversion). */
  constraintRankings: ConstraintRanking[];
  toneSignals: ToneSignal[];
  /** R3 primary input: tone register of the original user input (Task #835 §E.R3). */
  inputToneSignal: string | null;
  /** R3 primary input: tone register of the final delivered output. */
  finalOutputToneSignal: string | null;
  /**
   * R3 repair target (Task #835 §E.R3): the real, rerunnable phase ID whose
   * output produced `finalOutputToneSignal` (typically the final
   * packaging/synthesis phase). Sourced from `ai.finalOutputTonePhaseId`
   * when set; falls back to the last executed phase. Used so the repair
   * orchestrator can rerun a concrete phase from the active route — never
   * a pseudo ID like "final_output".
   */
  finalOutputTonePhaseId: string | null;
  /**
   * R1 allowed-asserter set (Task #835 §E.R1). When non-null, R1 considers
   * tier assertions only from phases in this set. Sourced from
   * `phase-classification.TIER_ASSERTING_PHASE_IDS`. When null, R1 falls
   * back to checking every phase assertion (legacy behaviour).
   */
  allowedTierAsserterPhaseIds: ReadonlySet<string> | null;
  executedPhases: PhaseExecutionRecord[];
  allowedPhaseFamilies: ReadonlySet<PhaseFamily> | null;
  /**
   * Task #2214 Slice 2 (additive capability composition). Populated ONLY when
   * `featureFlags.additiveCapabilityCompositionV1` is ON AND the session carries
   * a persisted COMPOSITE active-capability set: the union of phase families
   * activated for the session (primary + capped secondaries). When null
   * (flag OFF or single capability) every composite-aware branch below is inert
   * and the referee behaves byte-identically to legacy.
   */
  activePhaseFamilies?: ReadonlySet<PhaseFamily> | null;
  /**
   * Task #2214 Slice 2. The phase families of the PRIMARY locked capability
   * only. Secondary-capability families = `activePhaseFamilies` minus
   * `primaryPhaseFamilies`. Null when not composite.
   */
  primaryPhaseFamilies?: ReadonlySet<PhaseFamily> | null;
  finalConfidence: number | null;
  perPhaseConfidence: Readonly<Record<string, number>>;
  confidenceFloor: number;
  perPhaseFloors: Readonly<Record<string, number>>;
  idm?: InevitableDecisionModeState | null;
  /** R6: validator inputs — the certificate-required field map to validate. */
  certificateFields: Readonly<Record<string, unknown>>;
  /** R6 fast path: pre-known failed precondition names (kept for back compat). */
  failedCertificatePreconditions: string[];
  /**
   * R6 applicability gate (Task #835 §E.R6). True only when the canonical
   * certificate generator (`decision-certificate-generator.ts`) would
   * actually attempt to issue a certificate for this session — i.e. the
   * session has a `decisionState` AND `terminalState === "VALID_DECISION"`.
   * When false, R6 is a no-op (clean / non-decision sessions are unaffected).
   */
  certificateApplicable: boolean;
  /**
   * R6 canonical input: the per-validator results map produced by the
   * decision validators (mirrors `ai.decisionValidation.results`). R6
   * checks the `CERTIFICATE_BLOCKING_VALIDATORS` subset, identical to
   * the structural-failure check in the certificate generator.
   */
  decisionValidationResults: Readonly<Record<string, { valid: boolean; errorCount: number; warningCount: number }>>;
  rerunAttemptsByPhase: Readonly<Record<string, number>>;
  /** Frozen capture timestamp (ms). */
  capturedAt: number;
  /** Stable hash of the snapshot's content. Changes when phase outputs change
   *  after a repair, so post-repair re-evaluation produces a distinct hash. */
  snapshotHash: string;
}

/** Back-compat alias used throughout the codebase & tests. */
export type CrossPhaseSnapshot = CrossPhaseEvaluationContext;

export const REFEREE_RERUN_LIMIT_PER_PHASE = 1;
/**
 * R5 confidence floor (Task #835 §E.R5).
 *
 * Canonical source: `confidence-evaluator.ts` / `knowledge-confidence.ts`
 * own per-route confidence policy. The 0.5 default below is the
 * runtime-wide neutral floor used when no per-phase floor is supplied via
 * `ai.perPhaseConfidenceFloors`. Per-phase floors set by upstream phase
 * modules ALWAYS take precedence (`s.perPhaseFloors[phaseId] ?? s.confidenceFloor`).
 *
 * Do not duplicate route-specific thresholds here — set them on the
 * session AI envelope at phase-publish time so this rule observes
 * canonical values.
 */
const DEFAULT_CONFIDENCE_FLOOR = 0.5;

// ═══════════════════════════════════════════════════════════════════════════
// FIRINGS, VERDICTS, RESULTS
// ═══════════════════════════════════════════════════════════════════════════

export interface CrossPhaseRuleEvidence {
  /** Plain-language reason a non-technical reviewer can understand. */
  plainLanguage: string;
  /** Machine-readable structured fields (rule-specific). */
  details: Record<string, unknown>;
}

export interface CrossPhaseRuleFiring {
  ruleId: CrossPhaseRuleId;
  shortRuleId: RuleId;
  severity: CrossPhaseRuleSeverity;
  disposition: CrossPhaseRuleDisposition;
  involvedPhaseIds: string[];
  affectedPhaseId: string | null;
  matchedEvidence: CrossPhaseRuleEvidence;
  snapshotHash: string;
  detectedAt: number;
  repairAttempted: boolean;
  postRepairResult: "cleared" | "still_tripped" | null;
  /** True for the single firing that actually drove a hold (audit clarity). */
  dispositive: boolean;
  /** Skip code attached when this firing held delivery. */
  skipCode: typeof CROSS_PHASE_CONTRADICTION_WITHHOLD | null;
}

/** Back-compat verdict returned by pure rule evaluators. */
export interface RuleVerdict {
  ruleId: RuleId;
  fired: boolean;
  severity: CrossPhaseRuleSeverity;
  reason: string;
  affectedPhaseIds: string[];
  evidence: Record<string, unknown>;
}

export type RefereeAction =
  | { kind: "pass" }
  | { kind: "withhold"; skipCode: typeof CROSS_PHASE_CONTRADICTION_WITHHOLD; blockingVerdicts: RuleVerdict[] }
  | { kind: "rerun"; targetPhaseIds: string[]; verdicts: RuleVerdict[] }
  | { kind: "escalate"; verdicts: RuleVerdict[]; reason: string };

export interface CrossPhaseEvaluationResult {
  sessionId: number;
  evaluatedAt: number;
  snapshotHash: string;
  firings: CrossPhaseRuleFiring[];
  /** Back-compat: same data, surfaced as RuleVerdict[] for old callers. */
  verdicts: RuleVerdict[];
  blockingVerdicts: RuleVerdict[];
  repairableVerdicts: RuleVerdict[];
  advisoryVerdicts: RuleVerdict[];
  action: RefereeAction;
  idmActive: boolean;
}

export type RefereeOutcome = CrossPhaseEvaluationResult;

// ═══════════════════════════════════════════════════════════════════════════
// TONE SIGNAL PROVIDER (R3 seam, Task #835 §E.R3)
// ═══════════════════════════════════════════════════════════════════════════

export interface ToneSignalProvider {
  /** Implementations may pull from shielded-mapper / symbol-extractor or, in
   *  the future, a dedicated tone classifier — without changing rule logic. */
  getToneSignals(input: { sessionId: number; ai: Record<string, unknown> }): Promise<ToneSignal[]>;
}

/** Default placeholder provider — reads any pre-attached register annotations
 *  from `adaptiveIntelligence.toneSignalsByPhase`. */
export const defaultToneSignalProvider: ToneSignalProvider = {
  async getToneSignals({ ai }) {
    return deriveToneSignalsFromAI(ai);
  },
};

function deriveToneSignalsFromAI(ai: Record<string, unknown>): ToneSignal[] {
  const out: ToneSignal[] = [];
  const map = (ai.toneSignalsByPhase as Record<string, string> | undefined) || {};
  for (const [phaseId, register] of Object.entries(map)) {
    if (typeof register === "string" && register.length > 0) out.push({ phaseId, register });
  }
  return out;
}

// ═══════════════════════════════════════════════════════════════════════════
// PURE RULE EVALUATORS
// ═══════════════════════════════════════════════════════════════════════════

/** R1 — tier-assertion mismatch. Only assertions from phases authorised to
 *  assert tier (Task #835 §E.R1, sourced from
 *  `phase-classification.TIER_ASSERTING_PHASE_IDS`) are considered binding;
 *  assertions from non-allowed phases are advisory and recorded in evidence
 *  as `ignoredAssertions`. When `allowedTierAsserterPhaseIds` is null, the
 *  rule falls back to checking every assertion (legacy behaviour). */
export function evaluateR1(s: CrossPhaseEvaluationContext): RuleVerdict {
  const auth = s.authoritativeTier;
  if (!auth) {
    return verdict("R1", false, "no authoritative tier resolved — R1 not evaluable", [], { authoritativeTier: null });
  }
  const allowed = s.allowedTierAsserterPhaseIds;
  // Task #2214 Slice 2 (additive capability composition). A secondary-capability
  // phase (resolved family is in the active set but NOT the primary capability)
  // legitimately participates in composite execution and must not be treated as
  // an authoritative tier asserter — otherwise its tier assertion trips R1's
  // TIER_ASSERTION_MISMATCH. Demote such assertions to advisory (ignoredAssertions).
  // When activePhaseFamilies/primaryPhaseFamilies are null (flag OFF or a single
  // capability) this predicate is always false → byte-identical to legacy.
  const isSecondaryCapabilityPhase = (phaseId: string): boolean => {
    if (!s.activePhaseFamilies || !s.primaryPhaseFamilies) return false;
    const fam = resolvePhaseFamily(phaseId);
    if (!fam) return false;
    return s.activePhaseFamilies.has(fam) && !s.primaryPhaseFamilies.has(fam);
  };
  const isConsideredAsserter = (a: PhaseAssertion): boolean =>
    (allowed ? allowed.has(a.phaseId) : true) && !isSecondaryCapabilityPhase(a.phaseId);
  const considered = s.phaseTierAssertions.filter(isConsideredAsserter);
  const ignoredAssertions = s.phaseTierAssertions
    .filter(a => !isConsideredAsserter(a))
    .map(a => ({ phaseId: a.phaseId, declaredTier: a.declaredTier ?? null }));
  const mismatches = considered.filter(a => a.declaredTier && a.declaredTier !== auth);
  if (mismatches.length === 0) {
    return verdict("R1", false, `all allowed-asserter phase tier assertions agree with authoritative tier "${auth}"`, [], {
      authoritativeTier: auth,
      checked: considered.length,
      allowedAsserterCount: allowed ? allowed.size : null,
      ignoredAssertions,
    });
  }
  return verdict("R1", true,
    `tier mismatch: ${mismatches.length} allowed-asserter phase(s) declared a tier different from authoritative "${auth}"`,
    mismatches.map(m => m.phaseId),
    {
      authoritativeTier: auth,
      mismatches: mismatches.map(m => ({ phaseId: m.phaseId, declaredTier: m.declaredTier })),
      allowedAsserterCount: allowed ? allowed.size : null,
      ignoredAssertions,
    },
  );
}

/** R2 — constraint inversion. Two complementary detection paths:
 *    (a) dominant-constraint vs final-recommendation projection (primary,
 *        Task #835 §E.R2; covers Lodge at West Oaks year-3 escalator).
 *    (b) cross-phase ranking-order inversion (secondary signal). */
export function evaluateR2(s: CrossPhaseEvaluationContext): RuleVerdict {
  // (a) Primary path: project recommendation against dominant constraint.
  if (s.dominantConstraint && s.finalRecommendation) {
    const proj = projectRecommendationViolation(s.dominantConstraint, s.finalRecommendation);
    if (proj) {
      return verdict("R2", true, proj.reason, ["constraint_selection_engine", "synthesis"], {
        path: "dominant_vs_recommendation",
        dominantConstraint: s.dominantConstraint,
        recommendation: s.finalRecommendation,
        projection: proj.projection,
      });
    }
  }

  // (b) Secondary path: ordering inversion across phases.
  const rankings = s.constraintRankings.filter(r => r.rankedConstraintIds.length >= 2);
  if (rankings.length >= 2) {
    const inversions: Array<{ a: string; b: string; phaseA: string; phaseB: string }> = [];
    for (let i = 0; i < rankings.length; i++) {
      for (let j = i + 1; j < rankings.length; j++) {
        const ra = rankings[i];
        const rb = rankings[j];
        const idxA = new Map(ra.rankedConstraintIds.map((id, k) => [id, k]));
        const idxB = new Map(rb.rankedConstraintIds.map((id, k) => [id, k]));
        const shared = ra.rankedConstraintIds.filter(id => idxB.has(id));
        for (let x = 0; x < shared.length; x++) {
          for (let y = x + 1; y < shared.length; y++) {
            const a = shared[x];
            const b = shared[y];
            const orderA = idxA.get(a)! - idxA.get(b)!;
            const orderB = idxB.get(a)! - idxB.get(b)!;
            if (orderA !== 0 && orderB !== 0 && Math.sign(orderA) !== Math.sign(orderB)) {
              inversions.push({ a, b, phaseA: ra.phaseId, phaseB: rb.phaseId });
            }
          }
        }
      }
    }
    if (inversions.length > 0) {
      const affected = Array.from(new Set(inversions.flatMap(inv => [inv.phaseA, inv.phaseB])));
      return verdict("R2", true,
        `dominant-constraint inversion: ${inversions.length} pair(s) flipped order between phases`,
        affected,
        { path: "ranking_inversion", inversions: inversions.slice(0, 10), totalInversions: inversions.length },
      );
    }
  }

  return verdict("R2", false, "no constraint inversion detected", [], {
    haveDominantConstraint: !!s.dominantConstraint,
    haveRecommendation: !!s.finalRecommendation,
    rankingsCompared: rankings.length,
  });
}

/** Recommendation-vs-constraint projection comparator (Task #835 §E.R2).
 *  Generic enough to cover the Lodge at West Oaks year-3 escalator case via
 *  numeric projection — not a one-off hardcode. */
export function projectRecommendationViolation(
  dc: NormalizedDominantConstraint,
  rec: NormalizedRecommendation,
): { reason: string; projection: Record<string, unknown> } | null {
  switch (dc.kind) {
    case "numeric_cap": {
      if (typeof dc.numericCap !== "number") return null;
      // Examine the recommendation's numeric projection across periods. If
      // any projected value exceeds the cap, the recommendation violates the
      // constraint at that period (immediate, monthly, annual, or multi).
      const proj = rec.numericProjection ?? [];
      const violators = proj.filter(p => p.value > dc.numericCap!);
      if (violators.length > 0) {
        const first = violators[0];
        return {
          reason: `recommendation projects ${first.value} at ${first.period}, exceeding ${dc.label} (cap ${dc.numericCap}); ${violators.length} period(s) violate`,
          projection: { violators, cap: dc.numericCap, label: dc.label },
        };
      }
      return null;
    }
    case "bounded_range": {
      const proj = rec.numericProjection ?? [];
      const violators = proj.filter(
        p => (typeof dc.numericFloor === "number" && p.value < dc.numericFloor)
          || (typeof dc.numericCap === "number" && p.value > dc.numericCap),
      );
      if (violators.length > 0) {
        const first = violators[0];
        return {
          reason: `recommendation projects ${first.value} at ${first.period}, outside bounded range [${dc.numericFloor ?? "-∞"}, ${dc.numericCap ?? "+∞"}] (${dc.label})`,
          projection: { violators, floor: dc.numericFloor, cap: dc.numericCap, label: dc.label },
        };
      }
      return null;
    }
    case "forbidden_action": {
      if (dc.forbiddenActionId && rec.actionId === dc.forbiddenActionId) {
        return {
          reason: `recommendation takes the forbidden action "${dc.forbiddenActionId}" prohibited by ${dc.label}`,
          projection: { forbiddenActionId: dc.forbiddenActionId, recommendedActionId: rec.actionId },
        };
      }
      return null;
    }
    case "required_action": {
      if (dc.requiredActionId && rec.actionId !== dc.requiredActionId) {
        return {
          reason: `recommendation does not take required action "${dc.requiredActionId}" mandated by ${dc.label}`,
          projection: { requiredActionId: dc.requiredActionId, recommendedActionId: rec.actionId ?? null },
        };
      }
      return null;
    }
    case "qualitative_guardrail": {
      // No mechanical comparator — return null so this path defers to ADES /
      // human review rather than producing false positives.
      return null;
    }
  }
}

/** R3 — register drift between user input and final delivered output
 *  (Task #835 §E.R3). Primary detection compares the input tone register
 *  against the final-output tone register via the ToneSignalProvider seam
 *  (snapshot fields `inputToneSignal` / `finalOutputToneSignal`). When
 *  those signals are absent, the rule falls back to the secondary
 *  cross-phase heterogeneity check (legacy behaviour) — useful as a
 *  defensive signal when no explicit input/output annotation is present. */
export function evaluateR3(s: CrossPhaseEvaluationContext): RuleVerdict {
  // (a) Primary path: input-tone vs final-output-tone drift via seam.
  if (s.inputToneSignal && s.finalOutputToneSignal) {
    // BUG-36: Exact string equality is too strict — the same register expressed
    // as "Analytical" vs "analytical" (casing difference from different classifiers
    // or capitalisation conventions) would incorrectly fire as drift. Normalise
    // both to lowercase before comparing so only genuine register changes trigger.
    const inputNorm = s.inputToneSignal.trim().toLowerCase();
    const outputNorm = s.finalOutputToneSignal.trim().toLowerCase();
    if (inputNorm === outputNorm) {
      return verdict("R3", false,
        `input/output tone register stable ("${s.inputToneSignal}")`,
        [],
        {
          path: "input_vs_final_output",
          inputRegister: s.inputToneSignal,
          finalOutputRegister: s.finalOutputToneSignal,
        },
      );
    }
    return verdict("R3", true,
      `register drift between user input ("${s.inputToneSignal}") and final output ("${s.finalOutputToneSignal}")`,
      // Task #835 §E.R3: emit a real, rerunnable phase ID (the phase that
      // produced the final-output tone register) so the repair orchestrator
      // can target an actual phase from the active route. Pseudo IDs like
      // "__input__" / "final_output" cannot be rerun and would force every
      // R3 input/output drift firing to escalate.
      s.finalOutputTonePhaseId ? [s.finalOutputTonePhaseId] : [],
      {
        path: "input_vs_final_output",
        inputRegister: s.inputToneSignal,
        finalOutputRegister: s.finalOutputToneSignal,
      },
    );
  }

  // (b) Fallback: cross-phase heterogeneity (no input/output annotations).
  if (s.toneSignals.length < 2) {
    return verdict("R3", false, "insufficient tone signals to detect register drift", [], {
      path: "cross_phase_fallback",
      signalsAvailable: s.toneSignals.length,
    });
  }
  const registers = new Set(s.toneSignals.map(t => t.register));
  if (registers.size <= 1) {
    return verdict("R3", false, `tone register stable ("${[...registers][0] ?? ""}")`, [], {
      path: "cross_phase_fallback",
      distinctRegisters: registers.size,
    });
  }
  // Task #2214 Slice 2 (additive capability composition). Multiple active
  // capabilities can legitimately span tonal registers (tone is classified once
  // globally from the user input). If (a) EVERY tone signal maps to a known
  // phase family in the active set, AND (b) each such family is internally
  // register-stable, then the register diversity is compositional breadth — not
  // drift. Record a non-blocking signal instead of firing R3. Genuine drift
  // WITHIN a single capability, or any signal from an unknown / non-active
  // family, still fires exactly as before. Null active set (flag OFF) → skipped.
  if (s.activePhaseFamilies && s.activePhaseFamilies.size > 0) {
    const registerByFamily = new Map<PhaseFamily, Set<string>>();
    let allKnownActive = true;
    for (const t of s.toneSignals) {
      const fam = resolvePhaseFamily(t.phaseId);
      if (!fam || !s.activePhaseFamilies.has(fam)) { allKnownActive = false; break; }
      const regs = registerByFamily.get(fam) ?? new Set<string>();
      regs.add(t.register);
      registerByFamily.set(fam, regs);
    }
    const everyFamilyRegisterStable =
      allKnownActive && [...registerByFamily.values()].every(regs => regs.size <= 1);
    const spansMultipleActiveFamilies = registerByFamily.size >= 2;
    if (allKnownActive && everyFamilyRegisterStable && spansMultipleActiveFamilies) {
      return verdict("R3", false,
        `compositional tonal breadth across ${registerByFamily.size} active capabilities (each register-stable) — not drift`,
        [],
        {
          path: "cross_phase_fallback",
          compositionalToneBreadth: [...registerByFamily.entries()].map(
            ([family, regs]) => ({ family, register: [...regs][0] ?? null }),
          ),
        },
      );
    }
  }
  const drift = s.toneSignals.map(t => `${t.phaseId}=${t.register}`);
  return verdict("R3", true,
    `tonal register drift across ${registers.size} distinct registers (no input/output annotation present)`,
    s.toneSignals.map(t => t.phaseId),
    { path: "cross_phase_fallback", distinctRegisters: [...registers], trace: drift.slice(0, 20) },
  );
}

/** R4 — phase-family contamination. Two-mode detection:
 *    (a) executed phase whose family is outside the route's allowed set
 *        (structural contamination).
 *    (b) phase whose output text contains markers from a foreign family
 *        above threshold (semantic contamination, Task #835 §E.R4). */
export function evaluateR4(s: CrossPhaseEvaluationContext): RuleVerdict {
  // (a) Structural — out-of-allowed-family.
  const structuralContaminating = s.allowedPhaseFamilies
    ? s.executedPhases.filter(
        p => p.passed && p.family !== null && !s.allowedPhaseFamilies!.has(p.family),
      )
    : [];

  // (b) Semantic — foreign markers in output text.
  const semanticContaminating: Array<{
    phaseId: string;
    assignedFamily: PhaseFamily | null;
    contaminatingFamily: PhaseFamily;
    markers: string[];
  }> = [];

  // Task #2214 Slice 2 (additive capability composition). Foreign-family markers
  // whose family is in the session's ACTIVE capability set are legitimate
  // composite breadth, not contamination. They are diverted here as a
  // non-blocking `compositional_marker_overlap` signal instead of counting
  // toward the contamination tally. When activePhaseFamilies is null (flag OFF)
  // nothing is ever diverted → the contamination tally is byte-identical.
  const compositionalMarkerOverlaps: Array<{
    phaseId: string;
    assignedFamily: PhaseFamily | null;
    overlapFamily: PhaseFamily;
    markers: string[];
  }> = [];

  for (const p of s.executedPhases) {
    if (!p.outputText || !p.family) continue;
    const lower = p.outputText.toLowerCase();
    for (const [fam, markers] of Object.entries(PHASE_FAMILY_MARKERS) as Array<[PhaseFamily, readonly string[] | undefined]>) {
      if (!markers || fam === p.family) continue;
      const hits = markers.filter(m => lower.includes(m));
      if (hits.length >= R4_CONTAMINATION_MARKER_THRESHOLD) {
        if (s.activePhaseFamilies && s.activePhaseFamilies.has(fam)) {
          compositionalMarkerOverlaps.push({
            phaseId: p.phaseId,
            assignedFamily: p.family,
            overlapFamily: fam,
            markers: hits,
          });
          continue;
        }
        semanticContaminating.push({
          phaseId: p.phaseId,
          assignedFamily: p.family,
          contaminatingFamily: fam,
          markers: hits,
        });
      }
    }
  }

  if (structuralContaminating.length === 0 && semanticContaminating.length === 0) {
    if (!s.allowedPhaseFamilies && s.executedPhases.every(p => !p.outputText)) {
      return verdict("R4", false, "no allowed-phase-family set or output text — R4 not evaluable", [], {});
    }
    return verdict("R4", false, "all executed phases stay within their assigned family", [], {
      allowedFamilies: s.allowedPhaseFamilies ? [...s.allowedPhaseFamilies] : null,
      // Task #2214 Slice 2: only present on the flag-ON composite path (the array
      // is always empty when activePhaseFamilies is null) → flag-OFF evidence is
      // byte-identical to legacy.
      ...(compositionalMarkerOverlaps.length > 0
        ? { compositional_marker_overlap: compositionalMarkerOverlaps }
        : {}),
    });
  }

  const affected = Array.from(new Set([
    ...structuralContaminating.map(p => p.phaseId),
    ...semanticContaminating.map(p => p.phaseId),
  ]));

  const reasonParts: string[] = [];
  if (structuralContaminating.length > 0) {
    reasonParts.push(`${structuralContaminating.length} phase(s) outside allowed families`);
  }
  if (semanticContaminating.length > 0) {
    reasonParts.push(`${semanticContaminating.length} phase(s) emit foreign-family markers`);
  }

  return verdict("R4", true, `phase-family contamination: ${reasonParts.join("; ")}`, affected, {
    allowedFamilies: s.allowedPhaseFamilies ? [...s.allowedPhaseFamilies] : null,
    structural: structuralContaminating.map(p => ({ phaseId: p.phaseId, family: p.family })),
    semantic: semanticContaminating,
    // Task #2214 Slice 2: non-blocking — co-present active-family markers recorded
    // alongside genuine contamination. Omitted (empty) on the flag-OFF path.
    ...(compositionalMarkerOverlaps.length > 0
      ? { compositional_marker_overlap: compositionalMarkerOverlaps }
      : {}),
  });
}

export function evaluateR5(s: CrossPhaseEvaluationContext): RuleVerdict {
  const idmActive = isInevitableActive(s.idm);
  const severity: CrossPhaseRuleSeverity = idmActive ? "advisory" : "blocking";

  // Per-phase confidence violations first; fall back to final confidence.
  const perPhaseViolators: Array<{ phaseId: string; reported: number; floor: number }> = [];
  for (const [phaseId, reported] of Object.entries(s.perPhaseConfidence)) {
    const floor = s.perPhaseFloors[phaseId] ?? s.confidenceFloor;
    if (typeof reported === "number" && reported < floor) {
      perPhaseViolators.push({ phaseId, reported, floor });
    }
  }

  if (perPhaseViolators.length > 0) {
    return verdict("R5", true,
      idmActive
        ? `per-phase confidence below floor — advisory under IDM exemption (${perPhaseViolators.length} phase(s))`
        : `per-phase confidence below floor (${perPhaseViolators.length} phase(s))`,
      perPhaseViolators.map(v => v.phaseId),
      { perPhaseViolators, idmActive },
      severity,
    );
  }

  if (s.finalConfidence === null) {
    return verdict("R5", false, "no final confidence to evaluate", [], { idmActive }, severity);
  }
  if (s.finalConfidence >= s.confidenceFloor) {
    return verdict("R5", false,
      `confidence ${s.finalConfidence.toFixed(3)} ≥ floor ${s.confidenceFloor.toFixed(3)}`,
      [], { idmActive }, severity);
  }
  return verdict("R5", true,
    idmActive
      ? `confidence ${s.finalConfidence.toFixed(3)} below floor ${s.confidenceFloor.toFixed(3)} — advisory under IDM exemption`
      : `confidence ${s.finalConfidence.toFixed(3)} below floor ${s.confidenceFloor.toFixed(3)}`,
    [],
    { finalConfidence: s.finalConfidence, confidenceFloor: s.confidenceFloor, idmActive },
    severity,
  );
}

/** Validator-backed certificate-required field check (Task #835 §E.R6). */
export interface CertificateFieldValidator {
  field: string;
  validate: (value: unknown) => { ok: true } | { ok: false; reason: string };
}

export const CERTIFICATE_FIELD_VALIDATORS: readonly CertificateFieldValidator[] = [
  { field: "decision", validate: v => stringNonEmpty(v, "decision") },
  { field: "primary_risk", validate: v => stringNonEmpty(v, "primary_risk") },
  { field: "why", validate: v => stringNonEmpty(v, "why") },
  { field: "reversal_condition", validate: v => stringNonEmpty(v, "reversal_condition") },
  { field: "next_action", validate: v => stringNonEmpty(v, "next_action") },
  {
    field: "confidence",
    validate: v =>
      typeof v === "number" && Number.isFinite(v) && v >= 0 && v <= 1
        ? { ok: true }
        : { ok: false, reason: `confidence must be a finite number in [0,1], got ${typeof v === "number" ? v : typeof v}` },
  },
];

function stringNonEmpty(v: unknown, field: string): { ok: true } | { ok: false; reason: string } {
  if (typeof v !== "string") return { ok: false, reason: `${field} must be a string, got ${typeof v}` };
  if (v.trim().length === 0) return { ok: false, reason: `${field} must be non-empty` };
  return { ok: true };
}

/**
 * Canonical certificate-blocking validators. Mirror of the set in
 * `decision-certificate-generator.ts` (kept locally to avoid a runtime
 * import cycle through the storage-backed cert generator). If the cert
 * generator's set ever changes, change it here too — these MUST match.
 */
const CERTIFICATE_BLOCKING_VALIDATORS = new Set<string>([
  "requiredFieldsHard",
  "stateCompleteness",
  "_blockingValidatorHardFail",
]);

/**
 * R6 — certificate precondition violation.
 *
 * Applicability gate: R6 is a no-op unless the canonical certificate
 * generator would actually attempt issuance for this session
 * (`certificateApplicable === true` ⇔ decisionState present AND
 * terminalState === "VALID_DECISION"). This prevents the rule from
 * over-blocking clean / non-decision sessions, which would violate
 * the "clean sessions unchanged" requirement.
 *
 * When applicable, R6 fires only when one of the canonical
 * structural validators in `CERTIFICATE_BLOCKING_VALIDATORS` reports
 * `valid === false` (same predicate the cert generator uses to skip
 * with `STRUCTURAL_VALIDATORS_FAILED`). Pre-known failed
 * preconditions (e.g. `terminalState=...`) are also honored as a
 * fast path supplied by the controller.
 *
 * The per-field validator table is intentionally NOT consulted here —
 * canonical authority for cert preconditions lives in
 * `decision-certificate-generator.ts` + `decision-validators.ts`.
 */
export function evaluateR6(s: CrossPhaseEvaluationContext): RuleVerdict {
  if (!s.certificateApplicable) {
    return verdict("R6", false, "certificate not applicable for this session", [], {
      reason: "no_decision_state_or_non_valid_terminal_state",
    });
  }

  const failures: Array<{ key: string; reason: string; layer: "structural" | "field" | "precondition" }> = [];

  // (a) Structural validator parity — mirrors cert generator's
  //     STRUCTURAL_VALIDATORS_FAILED skip predicate.
  for (const [key, val] of Object.entries(s.decisionValidationResults)) {
    if (!CERTIFICATE_BLOCKING_VALIDATORS.has(key)) continue;
    if (val && val.valid === false) {
      failures.push({
        layer: "structural",
        key,
        reason: `structural validator "${key}" failed (errorCount=${val.errorCount ?? 0})`,
      });
    }
  }

  // (b) Field-level validators (Task #835 §E.R6) — catch missing/malformed
  //     certificate-required fields the structural validators cannot see.
  //     Run on the snapshot's `certificateFields` map.
  const fieldValues = s.certificateFields;
  for (const v of CERTIFICATE_FIELD_VALIDATORS) {
    const value = (fieldValues as Record<string, unknown>)[v.field];
    const result = v.validate(value);
    if (!result.ok) {
      failures.push({
        layer: "field",
        key: v.field,
        reason: result.reason,
      });
    }
  }

  // (c) Pre-known failed preconditions supplied by the controller (fast path).
  for (const p of s.failedCertificatePreconditions) {
    failures.push({ layer: "precondition", key: p, reason: `precondition not satisfied: ${p}` });
  }

  if (failures.length === 0) {
    return verdict("R6", false, "all certificate preconditions met", [], {
      structuralValidatorsChecked: Array.from(CERTIFICATE_BLOCKING_VALIDATORS),
      fieldValidatorsChecked: CERTIFICATE_FIELD_VALIDATORS.map(v => v.field),
    });
  }
  const fieldFailures = failures.filter(f => f.layer === "field");
  return verdict("R6", true,
    `certificate precondition(s) violated: ${failures.map(f => f.key).join(", ")}`,
    [],
    {
      failed: failures.map(f => f.key),
      failuresDetailed: failures,
      fieldFailures: fieldFailures.map(f => ({ field: f.key, reason: f.reason })),
    },
  );
}

function verdict(
  ruleId: RuleId,
  fired: boolean,
  reason: string,
  affectedPhaseIds: string[],
  evidence: Record<string, unknown>,
  severityOverride?: CrossPhaseRuleSeverity,
): RuleVerdict {
  return {
    ruleId,
    fired,
    severity: severityOverride ?? RULE_SEVERITY[RULE_SHORT_TO_LONG[ruleId]],
    reason,
    affectedPhaseIds,
    evidence,
  };
}

// ═══════════════════════════════════════════════════════════════════════════
// ORCHESTRATOR
// ═══════════════════════════════════════════════════════════════════════════

/**
 * Run the referee against a snapshot.
 *
 * `options.restrictToRules` (Task #835 §I, post-repair scoping): when
 * provided, only the specified rules are evaluated; all others are
 * recorded as `fired=false` with `reason="rule_not_re_evaluated_post_repair"`
 * so they cannot introduce unrelated new blockers after a one-shot repair.
 * Use this for the post-repair re-evaluation: pass the set of rules that
 * actually fired (repairable severity) on the original pre-repair snapshot.
 */
export function runCrossPhaseReferee(
  snapshot: CrossPhaseEvaluationContext,
  options?: { restrictToRules?: ReadonlySet<CrossPhaseRuleId> },
): CrossPhaseEvaluationResult {
  const restrict = options?.restrictToRules ?? null;
  // Required deterministic order (Task #835 §C): R6, R1, R2, R5, R3, R4.
  const evaluatorOrder: Array<{ longId: CrossPhaseRuleId; shortId: RuleId; fn: (s: CrossPhaseEvaluationContext) => RuleVerdict }> = [
    { longId: "R6_CERTIFICATE_PRECONDITION_VIOLATION", shortId: "R6", fn: evaluateR6 },
    { longId: "R1_TIER_ASSERTION_MISMATCH",            shortId: "R1", fn: evaluateR1 },
    { longId: "R2_CONSTRAINT_INVERSION",               shortId: "R2", fn: evaluateR2 },
    { longId: "R5_CONFIDENCE_FLOOR_VIOLATION",         shortId: "R5", fn: evaluateR5 },
    { longId: "R3_TONAL_REGISTER_DRIFT",               shortId: "R3", fn: evaluateR3 },
    { longId: "R4_PHASE_FAMILY_CONTAMINATION",         shortId: "R4", fn: evaluateR4 },
  ];
  const verdicts: RuleVerdict[] = evaluatorOrder.map(({ longId, shortId, fn }) => {
    if (restrict && !restrict.has(longId)) {
      return verdict(shortId, false, "rule_not_re_evaluated_post_repair", [], { skippedDueToRestriction: true });
    }
    return fn(snapshot);
  });

  const detectedAt = Date.now();
  const idmActive = isInevitableActive(snapshot.idm);

  // Materialize firings with disposition lifecycle.
  const firings: CrossPhaseRuleFiring[] = verdicts
    .filter(v => v.fired)
    .map(v => buildFiring(v, snapshot, detectedAt));

  const blockingFirings = firings.filter(f => f.severity === "blocking");
  const repairableFirings = firings.filter(f => f.severity === "repairable");

  // Mark dispositive blocker (first by required evaluation order); rest are
  // superseded. R5 advisory firings under IDM are already `ignored_by_exception`.
  if (blockingFirings.length > 0) {
    blockingFirings[0].dispositive = true;
    blockingFirings[0].disposition = "blocked";
    blockingFirings[0].skipCode = CROSS_PHASE_CONTRADICTION_WITHHOLD;
    for (let i = 1; i < blockingFirings.length; i++) {
      blockingFirings[i].disposition = "superseded";
    }
    // When a dispositive blocker exists, repairables are superseded — no
    // pointless retries.
    for (const r of repairableFirings) {
      r.disposition = "superseded";
    }
  }

  const blockingVerdicts = blockingFirings.map(asLegacyVerdict);
  const repairableVerdicts = repairableFirings.map(asLegacyVerdict);
  const advisoryVerdicts = firings.filter(f => f.severity === "advisory").map(asLegacyVerdict);

  let action: RefereeAction;
  if (blockingFirings.length > 0) {
    action = {
      kind: "withhold",
      skipCode: CROSS_PHASE_CONTRADICTION_WITHHOLD,
      blockingVerdicts,
    };
  } else if (repairableFirings.length > 0) {
    const candidatePhases = Array.from(new Set(repairableFirings.flatMap(f => f.involvedPhaseIds)));
    const exhausted = candidatePhases.filter(
      pid => (snapshot.rerunAttemptsByPhase[pid] ?? 0) >= REFEREE_RERUN_LIMIT_PER_PHASE,
    );
    if (candidatePhases.length === 0 || exhausted.length === candidatePhases.length) {
      // All targets exhausted — escalate to blocking.
      for (const f of repairableFirings) {
        f.disposition = "escalated";
        f.severity = "blocking";
      }
      action = {
        kind: "escalate",
        verdicts: repairableVerdicts,
        reason: candidatePhases.length === 0
          ? "no targeted phase identified for repair"
          : `rerun limit (${REFEREE_RERUN_LIMIT_PER_PHASE}) reached for all candidate phases`,
      };
    } else {
      const targets = candidatePhases.filter(p => !exhausted.includes(p));
      action = { kind: "rerun", targetPhaseIds: targets, verdicts: repairableVerdicts };
    }
  } else {
    action = { kind: "pass" };
  }

  return {
    sessionId: snapshot.sessionId,
    evaluatedAt: detectedAt,
    snapshotHash: snapshot.snapshotHash,
    firings,
    verdicts,
    blockingVerdicts,
    repairableVerdicts,
    advisoryVerdicts,
    action,
    idmActive,
  };
}

function buildFiring(v: RuleVerdict, s: CrossPhaseEvaluationContext, detectedAt: number): CrossPhaseRuleFiring {
  const longId = RULE_SHORT_TO_LONG[v.ruleId];
  let disposition: CrossPhaseRuleDisposition = "detected";
  if (v.severity === "advisory" && longId === "R5_CONFIDENCE_FLOOR_VIOLATION" && isInevitableActive(s.idm)) {
    disposition = "ignored_by_exception";
  }
  return {
    ruleId: longId,
    shortRuleId: v.ruleId,
    severity: v.severity,
    disposition,
    involvedPhaseIds: v.affectedPhaseIds,
    affectedPhaseId: v.affectedPhaseIds[0] ?? null,
    matchedEvidence: { plainLanguage: v.reason, details: v.evidence },
    snapshotHash: s.snapshotHash,
    detectedAt,
    repairAttempted: false,
    postRepairResult: null,
    dispositive: false,
    skipCode: null,
  };
}

function asLegacyVerdict(f: CrossPhaseRuleFiring): RuleVerdict {
  return {
    ruleId: f.shortRuleId,
    fired: true,
    severity: f.severity,
    reason: f.matchedEvidence.plainLanguage,
    affectedPhaseIds: f.involvedPhaseIds,
    evidence: f.matchedEvidence.details,
  };
}

// ═══════════════════════════════════════════════════════════════════════════
// REPAIR EXECUTOR (Task #835 §I)
// ═══════════════════════════════════════════════════════════════════════════

export type PhaseRerunFn = (input: {
  sessionId: number;
  phaseId: string;
  stricterPromptDirectives: string[];
  triggeringRules: CrossPhaseRuleId[];
}) => Promise<{ ok: boolean; error?: string }>;

/** Run a single targeted repair cycle. Honors the one-rerun-per-phase limit
 *  and merges stricter directives when R3 + R4 both target the same phase. */
export async function executeRepairCycle(input: {
  sessionId: number;
  result: CrossPhaseEvaluationResult;
  rerun: PhaseRerunFn;
  reEvaluateOnFreshSnapshot: () => Promise<CrossPhaseEvaluationResult>;
}): Promise<{
  postRepairResult: CrossPhaseEvaluationResult;
  reranPhaseIds: string[];
  rerunErrors: Array<{ phaseId: string; error: string }>;
  /**
   * The pre-repair firings, mutated in-place with `repairAttempted` and
   * `postRepairResult` annotations. Required for audit completeness:
   * when repair clears a firing, the post-repair re-eval has no firings,
   * so the lifecycle annotations only survive on these original objects.
   */
  preRepairFiringsWithLifecycle: CrossPhaseRuleFiring[];
}> {
  const { sessionId, result, rerun, reEvaluateOnFreshSnapshot } = input;
  if (result.action.kind !== "rerun") {
    return { postRepairResult: result, reranPhaseIds: [], rerunErrors: [], preRepairFiringsWithLifecycle: [] };
  }

  const targets = result.action.targetPhaseIds;
  const reranPhaseIds: string[] = [];
  const rerunErrors: Array<{ phaseId: string; error: string }> = [];

  for (const phaseId of targets) {
    const triggering = result.firings
      .filter(f => f.severity === "repairable" && f.involvedPhaseIds.includes(phaseId))
      .map(f => f.ruleId);
    const directives = mergeStricterDirectives(triggering);
    try {
      const r = await rerun({ sessionId, phaseId, stricterPromptDirectives: directives, triggeringRules: triggering });
      if (r.ok) {
        reranPhaseIds.push(phaseId);
      } else {
        rerunErrors.push({ phaseId, error: r.error ?? "rerun reported not-ok" });
      }
    } catch (err) {
      rerunErrors.push({
        phaseId,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }

  // Re-evaluate against a fresh snapshot.
  const post = await reEvaluateOnFreshSnapshot();

  // Annotate post-repair dispositions back onto the original firings so audit
  // shows the lifecycle (repaired vs still tripped → escalated).
  for (const original of result.firings) {
    if (original.severity !== "repairable") continue;
    if (!targets.some(t => original.involvedPhaseIds.includes(t))) continue;
    original.repairAttempted = true;
    const stillTripped = post.firings.some(
      pf => pf.shortRuleId === original.shortRuleId
        && pf.involvedPhaseIds.some(p => original.involvedPhaseIds.includes(p)),
    );
    if (stillTripped) {
      original.postRepairResult = "still_tripped";
      original.disposition = "escalated";
      original.severity = "blocking";
    } else {
      original.postRepairResult = "cleared";
      original.disposition = "repaired";
    }
  }

  return { postRepairResult: post, reranPhaseIds, rerunErrors, preRepairFiringsWithLifecycle: result.firings };
}

function mergeStricterDirectives(rules: CrossPhaseRuleId[]): string[] {
  const out: string[] = [];
  out.push("Re-execute strictly within your assigned phase family — do not cross family boundaries.");
  if (rules.includes("R3_TONAL_REGISTER_DRIFT")) {
    out.push("Preserve the input tonal register; do not drift to a different register.");
  }
  if (rules.includes("R4_PHASE_FAMILY_CONTAMINATION")) {
    out.push("Avoid markers and language characteristic of other phase families.");
  }
  return out;
}

// ═══════════════════════════════════════════════════════════════════════════
// HELD-OUTPUT MESSAGE RENDERER (Task #835 §J)
// ═══════════════════════════════════════════════════════════════════════════

export interface HeldOutputMessage {
  header: string;
  plainEnglishSummary: string;
  whatTrippedLine: string;
  evidenceBullets: string[];
  nextSteps: string[];
  footer: string;
}

const RULE_NEXT_STEPS: Record<CrossPhaseRuleId, string[]> = {
  R1_TIER_ASSERTION_MISMATCH: [
    "Re-confirm which tier of analysis you actually want.",
    "Restart with the tier explicitly stated up front.",
    "Ask for an explanation of why the engine assigned this tier.",
  ],
  R2_CONSTRAINT_INVERSION: [
    "Renegotiate the underlying terms (e.g. lower the ceiling or escalator).",
    "Loosen the constraint you originally set, if you’re willing.",
    "Change the timeframe assumptions used for the recommendation.",
    "Walk away from this option entirely.",
  ],
  R3_TONAL_REGISTER_DRIFT: [
    "Restate the tone you want the answer in (advisory vs directive).",
    "Try the question again — the engine will retry once with stricter tone control.",
  ],
  R4_PHASE_FAMILY_CONTAMINATION: [
    "Re-ask with the analytical mode (e.g. decision vs exploratory) made explicit.",
    "Try the question again — the engine will retry once within the assigned family.",
  ],
  R5_CONFIDENCE_FLOOR_VIOLATION: [
    "Provide more detail or context so confidence rises above the required floor.",
    "Reduce the scope of the question.",
    "Accept an advisory-tier answer instead of a binding recommendation.",
  ],
  R6_CERTIFICATE_PRECONDITION_VIOLATION: [
    "Review the missing fields and resubmit with them populated.",
    "Ask for a checklist of what the engine still needs.",
  ],
};

export function buildHeldOutputMessage(result: CrossPhaseEvaluationResult): HeldOutputMessage {
  const dispositive = result.firings.find(f => f.dispositive)
    ?? result.firings.find(f => f.severity === "blocking")
    ?? result.firings[0];

  if (!dispositive) {
    return {
      header: "Held — recommendation not delivered",
      plainEnglishSummary: "The engine detected an internal inconsistency between phases and could not safely deliver a recommendation.",
      whatTrippedLine: "What tripped: cross-phase contradiction (no specific rule recorded)",
      evidenceBullets: [],
      nextSteps: ["Try the question again with more context."],
      footer: `Certificate withheld — skip code ${CROSS_PHASE_CONTRADICTION_WITHHOLD}`,
    };
  }

  const involved = dispositive.involvedPhaseIds.length > 0
    ? dispositive.involvedPhaseIds.join(", ")
    : "—";

  const otherFirings = result.firings.filter(f => f !== dispositive);
  const evidenceBullets: string[] = [];
  evidenceBullets.push(dispositive.matchedEvidence.plainLanguage);
  for (const o of otherFirings.slice(0, 2)) {
    evidenceBullets.push(`(also detected: ${o.shortRuleId} — ${o.matchedEvidence.plainLanguage})`);
  }

  return {
    header: "Held — recommendation not delivered",
    plainEnglishSummary: buildPlainEnglishSummary(dispositive),
    whatTrippedLine: `What tripped: ${dispositive.ruleId} (involved phases: ${involved})`,
    evidenceBullets,
    nextSteps: RULE_NEXT_STEPS[dispositive.ruleId].slice(0, 3),
    footer: `Certificate withheld — skip code ${CROSS_PHASE_CONTRADICTION_WITHHOLD}`,
  };
}

function buildPlainEnglishSummary(f: CrossPhaseRuleFiring): string {
  switch (f.ruleId) {
    case "R1_TIER_ASSERTION_MISMATCH":
      return "You asked for one level of analysis, but the engine’s phases disagreed about which level applies. Rather than deliver a confused answer, the engine is holding the response.";
    case "R2_CONSTRAINT_INVERSION":
      return "The recommendation the engine was about to give would violate the constraint you set earlier — for example, it would exceed a ceiling you specified or cross a limit you flagged. Rather than recommend something that contradicts your own boundary, the engine is holding the response.";
    case "R3_TONAL_REGISTER_DRIFT":
      return "The tone of the answer drifted away from the tone of your question. The engine is holding so it can re-run that step in the right register.";
    case "R4_PHASE_FAMILY_CONTAMINATION":
      return "One of the analytical phases produced output that belongs to a different mode of reasoning than the one assigned. The engine is holding so it can re-run that phase in the correct mode.";
    case "R5_CONFIDENCE_FLOOR_VIOLATION":
      return "The engine’s confidence in the answer fell below the floor required for a binding recommendation. Rather than deliver a low-confidence recommendation, the engine is holding.";
    case "R6_CERTIFICATE_PRECONDITION_VIOLATION":
      return "The fields required to issue a decision certificate are missing or malformed. Rather than issue an incomplete certificate, the engine is holding.";
  }
}

/** Back-compat: legacy string renderer for older call sites. New code should
 *  prefer `buildHeldOutputMessage` and render the structured message. */
export function renderHeldOutputMessage(outcome: CrossPhaseEvaluationResult): string {
  const msg = buildHeldOutputMessage(outcome);
  return [
    msg.header,
    "",
    msg.plainEnglishSummary,
    "",
    msg.whatTrippedLine,
    "",
    "Evidence:",
    ...msg.evidenceBullets.map(b => `  • ${b}`),
    "",
    "Next steps:",
    ...msg.nextSteps.map(s => `  • ${s}`),
    "",
    msg.footer,
  ].join("\n");
}

// ═══════════════════════════════════════════════════════════════════════════
// ADMIN METRICS (Task #835 §L)
// ═══════════════════════════════════════════════════════════════════════════

export interface CrossPhaseAdminMetrics {
  sessionId: number;
  evaluatedAt: number;
  snapshotHash: string;
  actionKind: RefereeAction["kind"];
  idmActive: boolean;
  blockingRules: RuleId[];
  repairableRules: RuleId[];
  advisoryRules: RuleId[];
  /** Per-rule counts of each disposition (Task #835 §L). */
  perRuleCounts: Record<CrossPhaseRuleId, {
    detected: number;
    repaired: number;
    escalated: number;
    blocked: number;
    superseded: number;
    ignored_by_exception: number;
  }>;
  totals: {
    detected: number;
    repaired: number;
    escalated: number;
    blocked: number;
    superseded: number;
    ignored_by_exception: number;
  };
  dispositiveRule: CrossPhaseRuleId | null;
  skipCode: typeof CROSS_PHASE_CONTRADICTION_WITHHOLD | null;
}

export function summarizeForAdmin(result: CrossPhaseEvaluationResult): CrossPhaseAdminMetrics {
  const perRuleCounts = {} as CrossPhaseAdminMetrics["perRuleCounts"];
  for (const rid of Object.keys(RULE_SEVERITY) as CrossPhaseRuleId[]) {
    perRuleCounts[rid] = {
      detected: 0, repaired: 0, escalated: 0, blocked: 0, superseded: 0, ignored_by_exception: 0,
    };
  }
  const totals = { detected: 0, repaired: 0, escalated: 0, blocked: 0, superseded: 0, ignored_by_exception: 0 };

  for (const f of result.firings) {
    perRuleCounts[f.ruleId].detected += 1;
    totals.detected += 1;
    if (f.disposition !== "detected") {
      perRuleCounts[f.ruleId][f.disposition] += 1;
      totals[f.disposition] += 1;
    }
  }

  const dispositive = result.firings.find(f => f.dispositive);

  return {
    sessionId: result.sessionId,
    evaluatedAt: result.evaluatedAt,
    snapshotHash: result.snapshotHash,
    actionKind: result.action.kind,
    idmActive: result.idmActive,
    blockingRules: result.blockingVerdicts.map(v => v.ruleId),
    repairableRules: result.repairableVerdicts.map(v => v.ruleId),
    advisoryRules: result.advisoryVerdicts.map(v => v.ruleId),
    perRuleCounts,
    totals,
    dispositiveRule: dispositive ? dispositive.ruleId : null,
    skipCode: (result.action.kind === "withhold" || result.action.kind === "escalate") ? CROSS_PHASE_CONTRADICTION_WITHHOLD : null,
  };
}

// ═══════════════════════════════════════════════════════════════════════════
// AUDIT PERSISTENCE (Task #835 §K)
// ═══════════════════════════════════════════════════════════════════════════

/** Persist the referee outcome:
 *   - one structured `cross_phase_referee_firing` audit entry per firing
 *   - one summary `cross_phase_referee_outcome` entry
 *   - admin metrics + outcome handle on the session AI envelope          */
export async function recordRefereeOutcome(
  result: CrossPhaseEvaluationResult,
  opts: {
    phase?: "pre_repair" | "post_repair" | "single";
    /**
     * Lifecycle-annotated pre-repair firings (returned from
     * `executeRepairCycle().preRepairFiringsWithLifecycle`). When provided
     * with `phase: "post_repair"`, these are logged INSTEAD of
     * `result.firings` so that `repairAttempted` and `postRepairResult`
     * are preserved per-firing in the audit trail. New firings discovered
     * post-repair (no shortRuleId/phase overlap) are also logged.
     */
    repairLifecycleFirings?: CrossPhaseRuleFiring[];
  } = {},
): Promise<void> {
  const metrics = summarizeForAdmin(result);
  const phaseTag = opts.phase ?? "single";

  // Determine which firings to write per-firing audit entries for.
  // For post_repair with lifecycle firings provided, the lifecycle objects
  // are authoritative (they carry repairAttempted/postRepairResult), and
  // any post-repair re-eval firings that don't overlap with them are
  // appended as newly-discovered findings.
  let firingsToAudit: CrossPhaseRuleFiring[] = result.firings;
  if (phaseTag === "post_repair" && opts.repairLifecycleFirings && opts.repairLifecycleFirings.length > 0) {
    const lifecycle = opts.repairLifecycleFirings;
    const seenKeys = new Set(
      lifecycle.map(f => `${f.shortRuleId}:${f.involvedPhaseIds.sort().join(",")}`),
    );
    const newPostRepair = result.firings.filter(
      f => !seenKeys.has(`${f.shortRuleId}:${f.involvedPhaseIds.slice().sort().join(",")}`),
    );
    firingsToAudit = [...lifecycle, ...newPostRepair];
  }

  // Per-firing audit entries.
  for (const f of firingsToAudit) {
    try {
      await logSessionEvent(result.sessionId, "cross_phase_referee_firing", {
        cyclePhase: phaseTag,
        ruleId: f.ruleId,
        shortRuleId: f.shortRuleId,
        severity: f.severity,
        disposition: f.disposition,
        involvedPhaseIds: f.involvedPhaseIds,
        affectedPhaseId: f.affectedPhaseId,
        matchedEvidence: f.matchedEvidence,
        snapshotHash: f.snapshotHash,
        detectedAt: f.detectedAt,
        repairAttempted: f.repairAttempted,
        postRepairResult: f.postRepairResult,
        dispositive: f.dispositive,
        skipCode: f.skipCode,
      } as unknown as Record<string, unknown>);
    } catch (err: unknown) {
      console.warn('[CROSS-PHASE-CONTRADICTION-REFEREE] operation failed (non-fatal):', err instanceof Error ? err.message : String(err));
      /* non-fatal */
    }
  }

  // Summary audit entry — names the dispositive rule explicitly.
  try {
    await logSessionEvent(result.sessionId, "cross_phase_referee_outcome", {
      cyclePhase: phaseTag,
      actionKind: result.action.kind,
      snapshotHash: result.snapshotHash,
      idmActive: result.idmActive,
      dispositiveRule: metrics.dispositiveRule,
      skipCode: metrics.skipCode,
      perRuleCounts: metrics.perRuleCounts,
      totals: metrics.totals,
    } as unknown as Record<string, unknown>);
  } catch (err: unknown) {
    console.warn('[CROSS-PHASE-CONTRADICTION-REFEREE] operation failed (non-fatal):', err instanceof Error ? err.message : String(err));
    /* non-fatal */
  }

  // Persist metrics + outcome handle on session AI for cert generator + admin UI.
  // Skip the envelope write on pre_repair so the post_repair outcome is
  // authoritative for downstream cert suppression / admin surfaces.
  if (phaseTag === "pre_repair") return;
  try {
    await storage.updateSessionAdaptiveIntelligence(result.sessionId, {
      crossPhaseRefereeAdminMetrics: metrics,
      crossPhaseRefereeOutcome: {
        actionKind: result.action.kind === "escalate" ? "withhold" : result.action.kind,
        rawActionKind: result.action.kind,
        skipCode: metrics.skipCode,
        blockingRules: metrics.blockingRules,
        snapshotHash: result.snapshotHash,
        evaluatedAt: result.evaluatedAt,
        dispositiveRule: metrics.dispositiveRule,
      },
    });
  } catch (err: unknown) {
    console.warn('[CROSS-PHASE-CONTRADICTION-REFEREE] operation failed (non-fatal):', err instanceof Error ? err.message : String(err));
    /* non-fatal */
  }
}

// ═══════════════════════════════════════════════════════════════════════════
// SNAPSHOT BUILDER (storage-backed)
// ═══════════════════════════════════════════════════════════════════════════

interface SnapshotBuilderInput {
  sessionId: number;
  authoritativeTier: string | null;
  allowedPhaseFamilies: ReadonlySet<PhaseFamily> | null;
  confidenceFloor?: number;
  failedCertificatePreconditions?: string[];
  idm?: InevitableDecisionModeState | null;
  toneSignals?: ToneSignal[];
  toneSignalProvider?: ToneSignalProvider;
  routeProfile?: string | null;
}

export async function buildSnapshotFromSession(
  input: SnapshotBuilderInput,
): Promise<CrossPhaseEvaluationContext> {
  const { sessionId } = input;
  const session = await storage.getSession(sessionId);
  const ai = (session?.adaptiveIntelligence as AdaptiveIntelligenceShape | undefined) || {};

  const phaseTierAssertions: PhaseAssertion[] = [];
  const phaseTierMap = (ai.phaseTierAssertions as Record<string, string> | undefined) || {};
  for (const [phaseId, declaredTier] of Object.entries(phaseTierMap)) {
    if (typeof declaredTier === "string") {
      phaseTierAssertions.push({ phaseId, text: "", declaredTier });
    }
  }

  const constraintRankings: ConstraintRanking[] = [];
  const rankingsRaw = (ai.constraintRankingsByPhase as Record<string, string[]> | undefined) || {};
  for (const [phaseId, ids] of Object.entries(rankingsRaw)) {
    if (Array.isArray(ids)) constraintRankings.push({ phaseId, rankedConstraintIds: ids });
  }

  const dominantConstraint = (ai.dominantConstraintNormalized as NormalizedDominantConstraint | undefined) ?? null;
  const finalRecommendation = (ai.finalRecommendationNormalized as NormalizedRecommendation | undefined) ?? null;

  const provider = input.toneSignalProvider ?? defaultToneSignalProvider;
  const toneSignals: ToneSignal[] = input.toneSignals
    ?? await provider.getToneSignals({ sessionId, ai: ai as unknown as Record<string, unknown> });

  // R3 primary inputs: read input/final-output tone registers from the
  // canonical session-AI surfaces written by the input classifier and
  // packaging phase. Both are optional; when absent, R3 falls back to the
  // cross-phase heterogeneity check.
  const inputToneSignal =
    typeof ai.inputToneRegister === "string" && (ai.inputToneRegister as string).length > 0
      ? (ai.inputToneRegister as string)
      : null;
  const finalOutputToneSignal =
    typeof ai.finalOutputToneRegister === "string" && (ai.finalOutputToneRegister as string).length > 0
      ? (ai.finalOutputToneRegister as string)
      : null;
  // R3 repair-target resolution (Task #835 §E.R3): prefer an explicit
  // `finalOutputTonePhaseId` written by the packaging phase; otherwise fall
  // back to the last executed phase from the active protocol route. This
  // guarantees that R3's input/output drift firings reference a real
  // rerunnable phase ID and never a pseudo identifier.
  const explicitFinalOutputTonePhaseId =
    typeof ai.finalOutputTonePhaseId === "string" && (ai.finalOutputTonePhaseId as string).length > 0
      ? (ai.finalOutputTonePhaseId as string)
      : null;

  const phaseExecs = await storage.getPhaseExecutions(sessionId);
  const executedPhases: PhaseExecutionRecord[] = phaseExecs.map(pe => ({
    phaseId: pe.phaseId,
    family: resolvePhaseFamily(pe.phaseId),
    passed: pe.status === "passed" || pe.status === "completed",
    outputText: typeof (pe as unknown as { output?: unknown }).output === "string"
      ? (pe as unknown as { output: string }).output
      : undefined,
  }));

  const finalConfidence =
    typeof (ai.finalConfidence as unknown) === "number" ? (ai.finalConfidence as number) : null;
  const confidenceFloor = input.confidenceFloor ?? DEFAULT_CONFIDENCE_FLOOR;
  const perPhaseConfidence = (ai.perPhaseConfidence as Record<string, number> | undefined) ?? {};
  const perPhaseFloors = (ai.perPhaseConfidenceFloors as Record<string, number> | undefined) ?? {};

  const certificateFields = (ai.certificateRequiredFields as Record<string, unknown> | undefined) ?? {};

  // R6 canonical inputs (Task #835 §E.R6) — derived from the same session-AI
  // surfaces the certificate generator reads, so R6 fires iff the generator
  // would refuse to issue with STRUCTURAL_VALIDATORS_FAILED.
  const decisionState = ai.decisionState as { sessionId?: number } | undefined;
  const terminalState = ai.terminalState as string | undefined;
  // Task #2306: `decisionState`/`terminalState` can be stale leftovers written
  // before the execution governor locked the session to a non-decision family
  // (e.g. `personal_advisory_reflection`) — see the identical staleness note
  // on `isDecisionSession` in phase-classification.ts. Without a route-lock
  // check here, a stale decisionState + terminalState combination makes R6
  // require DECISION-only certificate fields
  // (decision/primary_risk/why/reversal_condition/next_action/confidence) on
  // a session that was never a decision at all, wrongly withholding a real,
  // non-contradictory personal-advisory answer as
  // WITHHELD_CROSS_PHASE_CONTRADICTION.
  //
  // `lockedRouteFamily` is the post-governor, highest-authority signal (see
  // `resolveCanonicalRouteAuthority`). When it is explicitly present and
  // resolves to a non-decision family, that authoritatively overrides stale
  // decisionState/terminalState for R6 applicability. When no
  // `lockedRouteFamily` signal exists at all (legacy/decision sessions that
  // never wrote one), applicability falls back to the original
  // decisionState+terminalState predicate unchanged — this is a scoping fix,
  // not a removal of R6 for genuine decision-route sessions.
  const canonicalRouteAuthority = resolveCanonicalRouteAuthority({
    lockedRouteFamily: ai.lockedRouteFamily as string | null | undefined,
    isDecisionSession: ai.isDecisionSession === true,
    routeProfile: (input.routeProfile ?? (session?.routeProfile as string | null | undefined)) ?? null,
    sessionId,
    consumerName: "crossPhaseContradictionReferee.buildSnapshotFromSession",
    executionPlan: (ai.executionPlan ?? null) as import("./types").SessionExecutionPlan | null,
  });
  const lockedToNonDecisionRoute = (canonicalRouteAuthority.source === "lockedRouteFamily" || canonicalRouteAuthority.source === "execution_plan")
    && !canonicalRouteAuthority.isDecisionRoute;
  const certificateApplicable = !!decisionState && !!decisionState.sessionId
    && terminalState === "VALID_DECISION"
    && !lockedToNonDecisionRoute;
  const decisionValidationResults =
    ((ai.decisionValidation as { results?: Record<string, { valid: boolean; errorCount: number; warningCount: number }> } | undefined)?.results)
    ?? {};

  const rerunAttemptsByPhase =
    (ai.crossPhaseRefereeRerunAttempts as Record<string, number> | undefined) ?? {};

  const allowedTierAsserterPhaseIds = TIER_ASSERTING_PHASE_IDS;

  // Task #2214 Slice 2 (additive capability composition). When the flag is ON
  // and the session carries a persisted COMPOSITE active-capability set, expose
  // the active/primary phase-family projections (read directly by R1/R3) and
  // widen the STRUCTURAL allowed-family set to the active-set union. Step 4: the
  // structural branch of evaluateR4 then exempts active families with NO change
  // to that evaluator. The union is applied ONLY when a base allowed set already
  // exists — never start structural evaluation where it was previously skipped
  // (allowedPhaseFamilies === null). Flag OFF (or a single capability) leaves
  // all three values null/unchanged → the snapshot is byte-identical to legacy.
  let activePhaseFamilies: ReadonlySet<PhaseFamily> | null = null;
  let primaryPhaseFamilies: ReadonlySet<PhaseFamily> | null = null;
  let effectiveAllowedPhaseFamilies = input.allowedPhaseFamilies;
  if (featureFlags.additiveCapabilityCompositionV1) {
    const compositionView = readActiveCompositionView(ai as unknown as Record<string, unknown>);
    if (compositionView && compositionView.isComposite) {
      activePhaseFamilies = compositionView.activePhaseFamilies;
      primaryPhaseFamilies = compositionView.primaryPhaseFamilies;
      if (input.allowedPhaseFamilies) {
        const union = new Set<PhaseFamily>(input.allowedPhaseFamilies);
        for (const pf of compositionView.activePhaseFamilies) union.add(pf);
        effectiveAllowedPhaseFamilies = union;
      }
    }
  }

  const capturedAt = Date.now();
  const snapshotHashParts: Record<string, unknown> = {
    sessionId, authoritativeTier: input.authoritativeTier, phaseTierAssertions,
    constraintRankings, dominantConstraint, finalRecommendation, toneSignals,
    inputToneSignal, finalOutputToneSignal,
    finalOutputTonePhaseId: explicitFinalOutputTonePhaseId
      ?? (executedPhases.length > 0 ? executedPhases[executedPhases.length - 1].phaseId : null),
    allowedTierAsserterPhaseIds: [...allowedTierAsserterPhaseIds].sort(),
    executedPhases, finalConfidence, perPhaseConfidence, certificateFields,
    certificateApplicable, decisionValidationResults,
    failedCertificatePreconditions: input.failedCertificatePreconditions ?? [],
  };
  // Task #2214 Slice 2: perturb the snapshot hash ONLY on the flag-ON composite
  // path so a post-repair re-evaluation reflects the changed composite
  // semantics. Omitted entirely when null → the flag-OFF hash is byte-identical.
  if (activePhaseFamilies) {
    snapshotHashParts.activePhaseFamilies = [...activePhaseFamilies].sort();
  }
  if (primaryPhaseFamilies) {
    snapshotHashParts.primaryPhaseFamilies = [...primaryPhaseFamilies].sort();
  }
  const snapshotHash = computeSnapshotHash(snapshotHashParts);

  return {
    sessionId,
    routeProfile: input.routeProfile ?? (session?.routeProfile as string | null) ?? null,
    authoritativeTier: input.authoritativeTier,
    phaseTierAssertions,
    allowedTierAsserterPhaseIds,
    dominantConstraint,
    finalRecommendation,
    constraintRankings,
    toneSignals,
    inputToneSignal,
    finalOutputToneSignal,
    finalOutputTonePhaseId: explicitFinalOutputTonePhaseId
      ?? (executedPhases.length > 0 ? executedPhases[executedPhases.length - 1].phaseId : null),
    executedPhases,
    allowedPhaseFamilies: effectiveAllowedPhaseFamilies,
    activePhaseFamilies,
    primaryPhaseFamilies,
    finalConfidence,
    perPhaseConfidence,
    confidenceFloor,
    perPhaseFloors,
    idm: input.idm ?? null,
    certificateFields,
    failedCertificatePreconditions: input.failedCertificatePreconditions ?? [],
    certificateApplicable,
    decisionValidationResults,
    rerunAttemptsByPhase,
    capturedAt,
    snapshotHash,
  };
}

function computeSnapshotHash(parts: Record<string, unknown>): string {
  return createHash("sha256")
    .update(stableStringify(parts))
    .digest("hex")
    .slice(0, 16);
}

function stableStringify(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(",")}]`;
  const keys = Object.keys(value as Record<string, unknown>).sort();
  return `{${keys.map(k => `${JSON.stringify(k)}:${stableStringify((value as Record<string, unknown>)[k])}`).join(",")}}`;
}

/** Test-only helper to build a fully-populated snapshot with a real hash. */
export function buildSnapshotForTest(partial: Partial<CrossPhaseEvaluationContext> & { sessionId?: number } = {}): CrossPhaseEvaluationContext {
  const base: CrossPhaseEvaluationContext = {
    sessionId: partial.sessionId ?? 1,
    routeProfile: null,
    authoritativeTier: "decision",
    phaseTierAssertions: [],
    dominantConstraint: null,
    finalRecommendation: null,
    constraintRankings: [],
    toneSignals: [],
    inputToneSignal: null,
    finalOutputToneSignal: null,
    finalOutputTonePhaseId: null,
    allowedTierAsserterPhaseIds: null,
    executedPhases: [],
    allowedPhaseFamilies: new Set<PhaseFamily>(["decision", "symbolic_interpretation"]),
    activePhaseFamilies: null,
    primaryPhaseFamilies: null,
    finalConfidence: 0.9,
    perPhaseConfidence: {},
    confidenceFloor: 0.5,
    perPhaseFloors: {},
    idm: null,
    certificateFields: {
      decision: "yes",
      primary_risk: "low",
      why: "ok",
      reversal_condition: "ok",
      next_action: "ok",
      confidence: 0.9,
    },
    failedCertificatePreconditions: [],
    certificateApplicable: false,
    decisionValidationResults: {},
    rerunAttemptsByPhase: {},
    capturedAt: Date.now(),
    snapshotHash: "",
  };
  const merged = { ...base, ...partial };
  merged.snapshotHash = computeSnapshotHash(merged as unknown as Record<string, unknown>);
  return merged;
}
