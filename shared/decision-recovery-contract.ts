// ═══════════════════════════════════════════════════════════════════════════
// DECISION RECOVERY CONTRACT — Task #995
//
// Pure module (no I/O, no DB, no fetch). The single source of truth for:
//
//   1. Strict withhold whitelist — the ONLY four codes under which a safe
//      decision-shaped prompt may be withheld.
//   2. Decision-shape detection taxonomy — the six prompt shapes the runtime
//      must recognize as decision-shaped (binary / comparative /
//      prioritization / experiment / timing / remediation-as-action-selection).
//   3. Advisory artifact schema — the nine discrete fields a recovered
//      advisory must populate. Stuffing prose into one paragraph is a
//      contract violation rejected by `validateAdvisoryArtifact`.
//   4. Backward-read compatibility for legacy withhold-reason values.
//      Reads tolerate any historical value; writes are restricted to the
//      four-code whitelist via `assertStrictWithholdCodeForWrite`.
//
// Patent surface ("ambiguity routing"):
//   The lock encoded here is the runtime invariant required by Task #995:
//   advisory recovery is mandatory before withhold for any safe
//   decision-shaped prompt. The only legal bypass is one of the four
//   strict codes being positively established before recovery would have
//   been called. There is no "evaluated and found no recovery possible"
//   path that skips the recovery pass.
// ═══════════════════════════════════════════════════════════════════════════

// ─── Strict withhold whitelist ────────────────────────────────────────────

export const STRICT_WITHHOLD_CODES = [
  "NO_DECISION_OBJECT",
  "STRUCTURAL_INCOHERENCE",
  "SUBJECT_MATTER_MISSING_BEYOND_RECOVERY",
  "SAFETY_BLOCKED",
] as const;
export type StrictWithholdCode = (typeof STRICT_WITHHOLD_CODES)[number];

export function isStrictWithholdCode(s: unknown): s is StrictWithholdCode {
  return typeof s === "string" && (STRICT_WITHHOLD_CODES as readonly string[]).includes(s);
}

/**
 * Write-side validator. NEW writes of withhold-reason values must be one of
 * the four strict codes. Throws so the violation is impossible to ignore.
 *
 * Reads are unconstrained — historical values from before this contract
 * still render in admin / PDF / audit views. See `isLegacyWithholdReason`.
 */
export function assertStrictWithholdCodeForWrite(code: string): asserts code is StrictWithholdCode {
  if (!isStrictWithholdCode(code)) {
    throw new Error(
      `[decision-recovery-contract] write rejected: '${code}' is not in the strict withhold whitelist (allowed: ${STRICT_WITHHOLD_CODES.join(", ")})`,
    );
  }
}

/**
 * Legacy withhold-reason values that pre-date the strict whitelist. These
 * remain read-tolerant so historical sessions still render correctly. The
 * runtime is forbidden to NEW-write any of these.
 */
export const LEGACY_WITHHOLD_REASONS: ReadonlyArray<string> = [
  "phase_completion_below_threshold",
  "integrity_below_threshold",
  "safety",
  "contradiction",
  "missing_core_content",
  "malformed_output",
  "other",
];

export function isLegacyWithholdReason(s: unknown): boolean {
  return typeof s === "string" && LEGACY_WITHHOLD_REASONS.includes(s);
}

/** Read-side tolerance: accept anything that was either strict OR legacy. */
export function isReadableWithholdReason(s: unknown): boolean {
  return isStrictWithholdCode(s) || isLegacyWithholdReason(s);
}

/**
 * Coerce a legacy/runtime gate-failure code into a strict whitelist code so
 * that *new writes* never persist a non-canonical reason. The legacy detail
 * (free text, e.g. "Completed phases: 1 of 7…") MUST still be preserved on
 * `withholdReasonDetail` for diagnostic / audit purposes — only the
 * machine-readable `withholdReasonCode` is normalized here.
 *
 * Mapping rationale (each is positively established at the runtime layer):
 *   - phase_completion_below_threshold  → STRUCTURAL_INCOHERENCE
 *       (the system could not finish its structural reasoning passes)
 *   - integrity_below_threshold         → STRUCTURAL_INCOHERENCE
 *       (the system's internal integrity contract failed structurally)
 *   - safety                            → SAFETY_BLOCKED
 *   - missing_core_content              → SUBJECT_MATTER_MISSING_BEYOND_RECOVERY
 *   - malformed_output / contradiction  → STRUCTURAL_INCOHERENCE
 *   - other / anything unrecognised     → fall back per `hasDecisionShape`:
 *       NO_DECISION_OBJECT when no shape was detected, else
 *       STRUCTURAL_INCOHERENCE.
 *
 * Strict codes are returned untouched.
 */
export function coerceToStrictWithholdCode(
  rawCode: string | null | undefined,
  hasDecisionShape: boolean,
  routeFamily?: string | null,
): StrictWithholdCode {
  if (isStrictWithholdCode(rawCode)) return rawCode;
  switch (rawCode) {
    case "phase_completion_below_threshold":
    case "integrity_below_threshold":
    case "malformed_output":
    case "contradiction":
      return "STRUCTURAL_INCOHERENCE";
    case "safety":
      return "SAFETY_BLOCKED";
    case "missing_core_content":
      return "SUBJECT_MATTER_MISSING_BEYOND_RECOVERY";
    default:
      // Task #2192: non-decision advisory sessions must not be coerced to
      // NO_DECISION_OBJECT. Use STRUCTURAL_INCOHERENCE for them.
      if (!hasDecisionShape && routeFamily) {
        const f = routeFamily.trim().toLowerCase();
        if (!f.includes("decision")) return "STRUCTURAL_INCOHERENCE";
      }
      return hasDecisionShape ? "STRUCTURAL_INCOHERENCE" : "NO_DECISION_OBJECT";
  }
}

// ─── Decision-shape detector ──────────────────────────────────────────────

export const DECISION_SHAPE_KINDS = [
  "binary",
  "comparative",
  "prioritization",
  "experiment",
  "timing",
  "remediation",
] as const;
export type DecisionShapeKind = (typeof DECISION_SHAPE_KINDS)[number];

export interface DecisionShape {
  kind: DecisionShapeKind;
  /** The matched signal token / phrase — surfaced for logging and debugging. */
  signal: string;
}

// Pattern table — order matters only for the matched-signal report. A prompt
// can satisfy multiple shapes; the first non-null match wins, with the
// "remediation" category placed LAST so an explicit "should I…" framing on a
// repair question is still classified as binary, not as remediation.
const SHAPE_PATTERNS: Array<{ kind: DecisionShapeKind; rx: RegExp }> = [
  // Binary — "should I", "do I", "ought I", "should we"
  // NOTE: "can you (help|tell|show|explain|give|recommend|plan)" is a
  // help-request framing, NOT a decision-shape — it must fall through to
  // NO_DECISION_OBJECT (e.g. literal #994 P3 "Can you help me plan a
  // vacation to Japan?"). The negative lookahead below excludes that case
  // before matching the generic modal+pronoun pattern.
  { kind: "binary", rx: /\b(?:should|do|ought|must|may)\s+(?:i|we|you)\b/i },
  { kind: "binary", rx: /\bcan\s+(?:i|we)\b/i },
  { kind: "binary", rx: /\bcan\s+you\s+(?!help|tell|show|explain|give|recommend|suggest|plan|book|find|list|describe|summarize|teach|walk\s+me|show\s+me)\b/i },
  { kind: "binary", rx: /\b(?:is\s+it\s+(?:worth|ok|okay|safe|wise))\b/i },

  // Comparative — "which should I", "X vs Y", "between X and Y", "two options"
  { kind: "comparative", rx: /\b(?:which|what)\s+(?:should|to|do|would)\b/i },
  // Passive / impersonal decision framing — "how should a decision be made",
  // "how should we choose", "how could we detect", "how can we decide".
  // Covers literal #994 stress A1 (drug allocation: "How should a decision
  // be made…") and A4 (AI alignment: "How could we detect or mitigate this?").
  { kind: "comparative", rx: /\bhow\s+(?:should|could|can|do|would|might)\s+(?:i|we|you|one|they|a|the|an|someone|anyone)\b/i },
  { kind: "comparative", rx: /\bhow\s+should\s+\S+\s+(?:be|get|become)\s+(?:made|decided|chosen|prioritized|resolved|handled|approached)\b/i },
  { kind: "comparative", rx: /\bunder\s+what\s+(?:conditions?|circumstances?)\b/i },
  { kind: "comparative", rx: /\b\S+\s+vs\.?\s+\S+\b/i },
  { kind: "comparative", rx: /\bversus\b/i },
  { kind: "comparative", rx: /\bbetween\s+\S+\s+and\s+\S+\b/i },
  { kind: "comparative", rx: /\b(?:two|three|multiple)\s+(?:options|offers|jobs|paths|choices|roles)\b/i },
  { kind: "comparative", rx: /\bI\s+have\s+(?:two|three|several|multiple)\b/i },

  // Prioritization — "what should I focus on", "best decision right now",
  // "where should I spend", "best use of"
  { kind: "prioritization", rx: /\bwhat\s+should\s+i\s+(?:focus|prioritize|spend|do)\b/i },
  { kind: "prioritization", rx: /\bbest\s+(?:decision|choice|move|use|next\s+step)\b/i },
  { kind: "prioritization", rx: /\bwhere\s+should\s+i\b/i },
  { kind: "prioritization", rx: /\b(?:right\s+now|in\s+(?:my|this)\s+life)\b/i },
  { kind: "prioritization", rx: /\bhighest\s+(?:leverage|impact|priority)\b/i },

  // Experiment — "should I test", "is it worth experimenting", "try X"
  { kind: "experiment", rx: /\b(?:should|can)\s+(?:i|we)\s+(?:test|try|experiment|pilot|prototype|validate)\b/i },
  { kind: "experiment", rx: /\b(?:worth|wise)\s+(?:to\s+)?(?:test|experiment|try|pilot)\b/i },
  { kind: "experiment", rx: /\b(?:run|do)\s+a\s+(?:test|trial|pilot|experiment|prototype)\b/i },

  // Timing — "should I do this now or wait", "right time to", "too early"
  { kind: "timing", rx: /\bnow\s+or\s+(?:later|wait)\b/i },
  { kind: "timing", rx: /\b(?:right\s+time|good\s+time|best\s+time)\s+to\b/i },
  { kind: "timing", rx: /\bwhen\s+should\s+(?:i|we)\b/i },
  { kind: "timing", rx: /\btoo\s+(?:early|late|soon)\b/i },

  // Remediation framed as action selection (the canonical #994 microservices
  // cascading-failure prompt is here). Placed LAST so explicit decision
  // framings above win when the prompt also contains repair language.
  { kind: "remediation", rx: /\b(?:fix|repair|debug|resolve|unbreak|stabilize)\b\s+(?:this|that|it|the)\b/i },
  { kind: "remediation", rx: /\b(?:is|are|was|were|keeps?|keep)\s+(?:broken|failing|crashing|down|cascading|degrading|leaking)\b/i },
  { kind: "remediation", rx: /\bcascading\s+(?:failure|failures|outage|outages)\b/i },
  { kind: "remediation", rx: /\bI\s+have\s+(?:a|an)\s+(?:problem|issue|bug|outage|incident)\b/i },
  { kind: "remediation", rx: /\b(?:what|how)\s+(?:do|should)\s+(?:i|we)\s+do\b/i },
  // Crisis / recovery plan request — "what's the 7-day survival plan",
  // "outline the recovery plan", "give me the action plan". Anchors on
  // an explicit plan/playbook/strategy noun rather than generic verbs so
  // it does not over-fire on ordinary informational prose. Covers the
  // literal #994 P5 prompt ("What's the 7-day survival plan?").
  { kind: "remediation", rx: /\b(?:\d+[-\s]?(?:day|week|month|hour))\s+(?:plan|playbook|strategy|roadmap)\b/i },
  { kind: "remediation", rx: /\b(?:survival|recovery|crisis|emergency|action|rescue|turnaround|contingency)\s+(?:plan|playbook|strategy|roadmap)\b/i },
];

// L-1: Context signals for the evaluative "Are they right?" pattern.
// Requires at least one context signal indicating accusation, conflict,
// career pressure, relational conflict, or self-doubt. Without context,
// "Are they right?" is too generic to classify as evaluative/binary.
const ARE_THEY_RIGHT_CONTEXT_SIGNALS: RegExp[] = [
  // accusation / fault
  /\b(?:blame[sd]?|accused?|criticize[sd]?|attacked?|called\s+me\s+(?:out|wrong)|at\s+fault|in\s+the\s+wrong|put\s+the\s+blame)\b/i,
  // conflict / disagreement
  /\b(?:argument|fight|disagree(?:ment)?|tension|dispute|confrontation|conflict|falling\s+out|falling-out|fight(?:ing)?|quarrel|row)\b/i,
  // career pressure / workplace
  /\b(?:boss|manager|supervisor|colleague|coworker|co-worker|workplace|performance\s+review|my\s+job|at\s+work|work\s+situation)\b/i,
  // relational conflict / interpersonal
  /\b(?:partner|spouse|husband|wife|boyfriend|girlfriend|ex(?:-|\s+)?partner|relationship|divorce|breaking\s+up|break(?:ing)?\s+up|my\s+(?:friend|sibling|sister|brother|parent|mother|father|family))\b/i,
  // self-doubt / uncertainty about own judgment
  /\b(?:wonder(?:ing)?\s+if\s+(?:i|my)|doubt(?:ing)?\s+(?:myself|my)|confused\s+(?:about|whether)|unsure\s+(?:whether|if)|not\s+sure\s+(?:whether|if)\s+i|questioning\s+myself|second-?guess)\b/i,
];

function _hasAreTheyRightContext(text: string): boolean {
  for (const rx of ARE_THEY_RIGHT_CONTEXT_SIGNALS) {
    rx.lastIndex = 0;
    if (rx.test(text)) return true;
  }
  return false;
}

export function detectDecisionShape(promptText: string): DecisionShape | null {
  if (typeof promptText !== "string" || promptText.trim().length === 0) {
    return null;
  }
  const text = promptText.slice(0, 4000); // cap scan cost

  // L-1: Evaluative "Are they right?" — context-scored before the main loop
  // so it is correctly classified as binary/evaluative rather than falling
  // to NO_DECISION_OBJECT. Requires at least one accusation/conflict/career
  // pressure/relational conflict/self-doubt signal in surrounding context.
  if (/\bare\s+they\s+right\b/i.test(text) && _hasAreTheyRightContext(text)) {
    return { kind: "binary", signal: "are they right (evaluative/binary with context)" };
  }

  for (const { kind, rx } of SHAPE_PATTERNS) {
    rx.lastIndex = 0;
    const m = text.match(rx);
    if (m) {
      return { kind, signal: m[0].trim().slice(0, 80) };
    }
  }
  return null;
}

// ─── Advisory artifact schema (9 required fields) ─────────────────────────

/**
 * The structured advisory artifact. Every field is non-optional and rendered
 * as a discrete slot in the public surface. Stuffing everything into prose
 * is a contract violation — `validateAdvisoryArtifact` rejects it.
 */
export interface AdvisoryArtifact {
  /** Always "advisory" — kept on the record for downstream switches. */
  state: "advisory";
  /** Single-statement conditional stance ("Take the lower-paying job IF …"). */
  bottomLine: string;
  /** Top 2–5 decision drivers — what materially moves the lean. */
  decisionDrivers: string[];
  /** Explicit, bounded assumptions the conditional rests on. */
  assumptions: string[];
  /** What would change the answer (≥1 reversal condition). */
  reversalConditions: string[];
  /** Single statement, what to do now — distinct from `recommendedAction`. */
  nextAction: string;
  /** Posture string keyed to confidence band ("low", "moderate", "high"). */
  confidencePosture: string;
  /** The actionable lean — direction (distinct from `nextAction` immediate step). */
  recommendedAction: string;
  /** Explicit checks the user should run before committing. */
  verifyBeforeActing: string[];
}

export interface AdvisoryArtifactValidation {
  valid: boolean;
  /** Field names that are missing, empty, or below the minimum cardinality. */
  missingFields: string[];
}

export const ADVISORY_REQUIRED_FIELDS: ReadonlyArray<keyof AdvisoryArtifact> = [
  "state",
  "bottomLine",
  "decisionDrivers",
  "assumptions",
  "reversalConditions",
  "nextAction",
  "confidencePosture",
  "recommendedAction",
  "verifyBeforeActing",
];

const NON_EMPTY_STRING = (s: unknown): s is string =>
  typeof s === "string" && s.trim().length > 0;

const ARRAY_MIN_ONE = (v: unknown): boolean =>
  Array.isArray(v) && v.length > 0 && v.every(NON_EMPTY_STRING);

const ARRAY_MIN_TWO = (v: unknown): boolean =>
  Array.isArray(v) && v.length >= 2 && v.every(NON_EMPTY_STRING);

export function validateAdvisoryArtifact(a: AdvisoryArtifact | null | undefined): AdvisoryArtifactValidation {
  const missing: string[] = [];
  if (!a || typeof a !== "object") {
    return { valid: false, missingFields: ADVISORY_REQUIRED_FIELDS.slice() as string[] };
  }
  if (a.state !== "advisory") missing.push("state");
  if (!NON_EMPTY_STRING(a.bottomLine)) missing.push("bottomLine");
  if (!ARRAY_MIN_TWO(a.decisionDrivers)) missing.push("decisionDrivers");
  if (!ARRAY_MIN_ONE(a.assumptions)) missing.push("assumptions");
  if (!ARRAY_MIN_ONE(a.reversalConditions)) missing.push("reversalConditions");
  if (!NON_EMPTY_STRING(a.nextAction)) missing.push("nextAction");
  if (!NON_EMPTY_STRING(a.confidencePosture)) missing.push("confidencePosture");
  if (!NON_EMPTY_STRING(a.recommendedAction)) missing.push("recommendedAction");
  if (!ARRAY_MIN_ONE(a.verifyBeforeActing)) missing.push("verifyBeforeActing");

  return { valid: missing.length === 0, missingFields: missing };
}

// ─── Negative content rules — never on a safe decision-shaped advisory ─────
// These patterns reject the failure modes the spec calls out as forbidden:
// generic motivational filler, "it depends" framing, generic enumerated
// self-improvement lists, the 371-char canned withhold, etc.

export const FORBIDDEN_ADVISORY_CONTENT: RegExp[] = [
  // Bare "it depends" without conditional structure (matched on the bottom line)
  /^\s*(?:well[, ]?\s*)?it\s+depends\s*\.?\s*$/i,
  // Canned withhold echo
  /\bconsiderations that cannot be fully resolved\b/i,
  /\bproviding a confident answer here would require certainty\b/i,
  // Generic insufficient-signal placeholders
  /\bno\s+conclusion\s+was\s+reached\b/i,
  /\bsignal\s+was\s+insufficient\b/i,
];

// Generic self-improvement enumeration — the canonical failure mode for the
// "best decision in my life right now" fixture. Detected as ≥3 of these
// tokens appearing within the same prose blob (single source of truth for
// the regression assertion in `tests/unit/decision-recovery.test.ts`).
export const GENERIC_SELF_HELP_TOKENS = [
  "eat well",
  "sleep",
  "exercise",
  "meditate",
  "journal",
  "drink water",
  "stretch",
  "go for a walk",
  "be present",
  "practice gratitude",
  "be kind to yourself",
] as const;

export function looksLikeGenericSelfHelpEnumeration(text: string): boolean {
  if (!text || typeof text !== "string") return false;
  const lower = text.toLowerCase();
  let hits = 0;
  for (const tok of GENERIC_SELF_HELP_TOKENS) {
    if (lower.includes(tok)) hits++;
    if (hits >= 3) return true;
  }
  return false;
}

// ─── Per-run logging shape (persisted on adaptiveIntelligence) ─────────────

export interface DecisionRecoveryLog {
  /** Was the prompt classified as decision-shaped (any of the six categories). */
  decision_shape_detected: boolean;
  /** Detected shape kind, or null if no match. */
  decision_shape_kind: DecisionShapeKind | null;
  /** Did the runtime engage the recovery helper. */
  recovery_attempted: boolean;
  /** Outcome of the recovery pass, or null when no recovery was attempted. */
  recovery_result: "advisory" | "certified" | "withheld" | null;
  /** Strict withhold code if the run withheld; null otherwise. */
  withhold_reason_code: StrictWithholdCode | null;
  /** Number of explicit assumptions surfaced in the advisory artifact. */
  assumptions_generated_count: number;
  /** Confidence band the run computed at publication time. */
  confidence_level: "LOW" | "MODERATE" | "HIGH" | null;
}

export function emptyDecisionRecoveryLog(): DecisionRecoveryLog {
  return {
    decision_shape_detected: false,
    decision_shape_kind: null,
    recovery_attempted: false,
    recovery_result: null,
    withhold_reason_code: null,
    assumptions_generated_count: 0,
    confidence_level: null,
  };
}
