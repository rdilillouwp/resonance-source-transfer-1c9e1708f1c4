// ═══════════════════════════════════════════════════════════════════════════
// TERMINAL OUTCOME — Task #1048 (Terminal Truth Architecture Rewrite, V2)
//
// THE canonical 4-state terminal contract for a session. This is the only
// type allowed to decide a session's terminal truth (publicationState,
// validationResult, deliveryState, /view shape, adaptiveIntelligence
// mirror, finalization status).
//
// NON-NEGOTIABLES (master spec Part 1, safe-migration spec §1)
//   • Exactly ONE TerminalOutcome per session.
//   • Public publication vocabulary is exactly four values:
//       certified | advisory | withheld | failed
//   • No other module may independently infer publicationState,
//     publicationReasonCode, certificationTier, validationResult,
//     deliveryState, publicOutcome, reportState.releaseStatus, or
//     reportState.certificationStatus. Those are projections of this type.
//   • Pure module — no I/O, no server-only deps. Safe to import from
//     either client or server.
//
// This contract lives ALONGSIDE the legacy `TerminalState` (3-value) +
// `PublicationState` (3-value) types in shared/terminal-state.ts and
// shared/publication-contract.ts. The legacy types remain in source so
// that flag=OFF behavior is byte-identical to today and so legacy DB
// rows still load. Physical removal is deferred per safe-migration spec.
// ═══════════════════════════════════════════════════════════════════════════

// ─── Vocabulary enums (string-literal unions for narrow type checking) ────

export const TERMINAL_OUTCOME_PUBLICATION_STATES = [
  "certified",
  "advisory",
  "withheld",
  "failed",
] as const;
export type TerminalOutcomePublicationState =
  (typeof TERMINAL_OUTCOME_PUBLICATION_STATES)[number];

export const TERMINAL_OUTCOME_STATUSES = [
  "completed",
  "completed_with_errors",
  "withheld",
  "failed",
] as const;
export type TerminalOutcomeStatus = (typeof TERMINAL_OUTCOME_STATUSES)[number];

export const SOURCE_ANSWER_TYPES = [
  "substantive_answer",
  "clarification_request",
  "safety_refusal",
  "empty_or_invalid",
  "runtime_error",
  // advisory_recovery: the answer was delivered via the advisory_recovery
  // path (e.g. synthesis-candidate-contract failure → advisory escape).
  // The content is still substantive; this label identifies the delivery
  // mechanism rather than the content class.
  "advisory_recovery",
] as const;
export type SourceAnswerType = (typeof SOURCE_ANSWER_TYPES)[number];

export const VALIDATION_RESULTS = [
  "CERTIFIED",
  "ADVISORY",
  "WITHHELD",
  "FAILED",
] as const;
export type ValidationResult = (typeof VALIDATION_RESULTS)[number];

export const CONFIDENCE_POSTURES = [
  "high_confidence",
  "useful_but_conditional",
  "not_enough_signal",
  "not_released",
  "runtime_failed",
] as const;
export type ConfidencePosture = (typeof CONFIDENCE_POSTURES)[number];

export const TERMINAL_OUTCOME_DELIVERY_STATES = [
  "delivered_certified",
  "delivered_advisory",
  "withheld",
  "failed",
] as const;
export type TerminalOutcomeDeliveryState =
  (typeof TERMINAL_OUTCOME_DELIVERY_STATES)[number];

// ─── Reason-code vocabulary (narrow but extensible per state) ─────────────

export const TERMINAL_OUTCOME_REASON_CODES = [
  // certified
  "CERTIFIED",
  // advisory — V2-native
  "ADVISORY_VALIDATOR_DOWNGRADED",
  "ADVISORY_CLARIFICATION_REQUEST",
  "ADVISORY_PARTIAL_GROUNDING",
  "ADVISORY_TRUST_DEGRADED",
  // advisory — column-vocab compatibility (Task #1034 / publication-contract)
  // Required so the V2 chokepoint can pass through the canonical column
  // codes that the Task #1034 column↔mirror parity contract pins as the
  // default for advisory writes via persistCanonicalTerminalState.
  "ADVISORY_R6_FIELD_PROJECTION_GAP",
  "ADVISORY_AMBIGUITY_ROUTED",
  // Task #1062: phase-gate recovery cap-exhausted advisory route.
  "ADVISORY_PHASE_GATE_RECOVERY_EXHAUSTED",
  // Task #1244: verified-phase rescue rung delivered the body when
  // `synthesizedOutput` was empty but the last `phase_passed` audit-log
  // body cleared every resolver gate.
  "ADVISORY_VERIFIED_PHASE_RESCUE",
  // Task #898: Decision Validity Certifier (constraint synthesis validator)
  // returned not_certified — four-stage constraint validation explicitly
  // failed the output. Released as advisory so the verified badge only
  // appears when the certifier confirmed every structural gate passed.
  "ADVISORY_DVC_NOT_CERTIFIED",
  // withheld — V2-native
  "WITHHELD_SAFETY_REFUSAL",
  "WITHHELD_EMPTY_OR_INVALID",
  "WITHHELD_CLARIFICATION_REQUEST",
  "WITHHELD_VALIDATOR_BLOCKING",
  "WITHHELD_CROSS_PHASE_CONTRADICTION",
  "WITHHELD_MISSING_CORE_OUTPUT",
  "WITHHELD_OTHER",
  // withheld — column-vocab compatibility
  "WITHHELD_DECISION_ENFORCEMENT",
  "WITHHELD_INFRASTRUCTURE",
  // Task #1272 — per-session orchestration wall-clock cap
  "WITHHELD_ORCHESTRATION_TIMEOUT",
  // Task #1284 — Final Output Quality Gate: bounded repair pass failed on
  // delivery; content withheld rather than silently published.
  "WITHHELD_OUTPUT_CONTRACT_GATE_FAILURE",
  // failed — generic infrastructure failure
  "RUNTIME_FAILURE",
  // failed — Task #1358: structured failure taxonomy visible to audit consumers.
  // FAILED_RECOVERABLE: transient infrastructure fault (AI provider error,
  //   queue timeout, DB transient). Session may succeed on retry.
  // FAILED_TERMINAL: permanent failure (corrupt input, budget exhausted, synthesis
  //   recovery exhausted). No retry path exists. Distinct from RUNTIME_FAILURE
  //   which is reserved for unexpected unclassified errors.
  "FAILED_RECOVERABLE",
  "FAILED_TERMINAL",
] as const;
export type TerminalOutcomeReasonCode =
  (typeof TERMINAL_OUTCOME_REASON_CODES)[number];

// ─── Task #1168 — suppressed-candidate audit shape ────────────────────────
// Captured by the resolver on POLICY-DRIVEN withholds (safety, validator-
// blocking-with-withhold, cross-phase contradiction). The user sees the
// canonical envelope; the original candidates ride along on outcome
// metadata so admin/audit trails can still see what was suppressed.
// Suppression is presentation-level — never data destruction.
export interface SuppressedCandidate {
  /** Which slot the body came from. */
  type: "synth" | "baseline" | "recovery" | "protocol";
  /** Sanitized body that was suppressed. */
  body: string;
  /** Coarse machine-readable reason: "safety_refusal" |
   *  "validator_blocking" | "cross_phase_contradiction". */
  reason: string;
}

// ─── The canonical TerminalOutcome shape ──────────────────────────────────

export interface TerminalOutcome {
  /** Schema discriminator — V2 outcomes carry this so /view and admin
   *  payloads can detect a V2 session vs a legacy projection. */
  schemaVersion: "v2";

  sessionId: number;

  status: TerminalOutcomeStatus;
  publicationState: TerminalOutcomePublicationState;
  publicationReasonCode: TerminalOutcomeReasonCode | string;

  sourceAnswerType: SourceAnswerType;

  /** The exact string the user sees. Already sanitized — must be free of
   *  BLOCK_* markers and operator language. Null only for the failed
   *  envelope when even the safe-fallback message could not be produced
   *  (in practice the resolver always supplies one). */
  finalAnswer: string | null;
  /** Protected vanilla-AI baseline. Never overwritten by V2; kept for
   *  parity in case the projector needs to fall back. */
  standardOutput: string | null;
  /** Sanitized protocol writer output, if any. */
  protocolOutput: string | null;

  userVisibleTitle: string;
  userVisibleSummary: string;

  confidencePosture: ConfidencePosture;
  validationResult: ValidationResult;

  /** Human-readable causes — never raw validator jargon at user-facing
   *  surfaces. Empty for non-advisory outcomes. */
  advisoryCauses: string[];
  withheldCauses: string[];
  /** Exact error class/message for failed runs. Null for non-failed. */
  failureCause: string | null;

  integrityScore: number | null;
  routePhaseCount: number | null;
  phasesCompleted: number | null;

  proofHash: string | null;
  /** Always set so support can correlate logs even on failed runs. */
  debugTraceId: string;

  completedAt: string;

  /** C-3: Set to true when trust-signal extraction threw during finalization.
   *  When true, the session cannot receive publicationState='certified'.
   *  Carried through aligned outcome to persistence boundary assertion. */
  extractionFailed?: boolean;

  // ─── Task #1168 — gate-driven outcome metadata ──────────────────────────
  // Locked semantics:
  //   - `truthIntegrityMetadata` is set whenever the resolver invoked the
  //     truth-integrity gate to produce / validate the body. Always set
  //     for non-runtime-failure outcomes after Task #1168.
  //   - `suppressedCandidates` is set ONLY on POLICY-DRIVEN withholds
  //     (safety, validator-blocking-with-withhold, cross-phase
  //     contradiction). The user sees the canonical envelope; admin /
  //     audit consumers can still inspect what was suppressed.
  //   - `hasBypassBug` flags sessions touched by the pre-Task-#1168
  //     buildWithheldFinalAnswer bypass. Defaults to false on fresh
  //     writes; populated by the controlled migration in Task #1170.
  /** Forwarded TruthIntegrityMetadata. Type imported via `import type`
   *  to avoid a runtime cycle with shared/truth-integrity.ts. */
  truthIntegrityMetadata?:
    | import("./truth-integrity").TruthIntegrityMetadata
    | null;
  suppressedCandidates?: SuppressedCandidate[] | null;
  hasBypassBug?: boolean;

  // ─── Task #1284 — Final Output Quality Gate context ─────────────────────
  // Optional gate-context metadata. When populated by the caller (resolver
  // or persistCanonicalTerminalState), the FINAL_OUTPUT_QUALITY_GATE uses
  // these values for Assertion 2 (refusal check) and Assertion 3 (personal
  // advisory quality floor). When absent, the gate skips those assertions
  // rather than false-positiving on missing context.
  /** Route family identifier (e.g. "personal_advisory_reflection"). */
  routeFamily?: string | null;
  /** Raw user input — used by A2 to determine prompt answerability. When
   *  absent the gate uses sourceAnswerType as a proxy. */
  userInput?: string | null;
  /** Set when synthesis-correction-layer's enforceWhyLogicCorrectness exhausted
   *  all correction passes with valid=false. When true, persistTerminalOutcome
   *  caps the outcome at advisory — certified is not permitted. */
  whyLogicContradicted?: boolean;

  /** Task #2760/#2761 — CPA ordering fix.
   *  Canonical publication decision ID (cpd-*) created by
   *  ensureCanonicalPublicationDecision before terminal persistence.
   *  Threaded to persistTerminalTruthAtomic so the CPA-V1 storage guard
   *  does not fire on normal positive terminal writes.
   *  Null/absent for legacy, resumed, and non-positive sessions. */
  canonicalPublicationDecisionId?: string | null;
}

// ─── Deterministic mappings (publicationState is the source of truth) ────
// These mappings are the contract between persistence and projection. They
// are pure, total, and exhaustive (TS will complain if a publication state
// is added without updating each map).

export function publicationStateToStatus(
  p: TerminalOutcomePublicationState,
): TerminalOutcomeStatus {
  switch (p) {
    case "certified":
      return "completed";
    case "advisory":
      return "completed_with_errors";
    case "withheld":
      return "withheld";
    case "failed":
      return "failed";
  }
}

export function publicationStateToValidationResult(
  p: TerminalOutcomePublicationState,
): ValidationResult {
  switch (p) {
    case "certified":
      return "CERTIFIED";
    case "advisory":
      return "ADVISORY";
    case "withheld":
      return "WITHHELD";
    case "failed":
      return "FAILED";
  }
}

export function publicationStateToDeliveryState(
  p: TerminalOutcomePublicationState,
): TerminalOutcomeDeliveryState {
  switch (p) {
    case "certified":
      return "delivered_certified";
    case "advisory":
      return "delivered_advisory";
    case "withheld":
      return "withheld";
    case "failed":
      return "failed";
  }
}

// ─── Locked user-facing copy (master spec Part 16) ───────────────────────
// These strings are byte-locked. The result page renders them verbatim;
// the cross-surface contract test asserts byte-identity.

export interface TerminalOutcomeBanner {
  title: string;
  summary: string;
}

export const TERMINAL_OUTCOME_BANNERS: Record<
  TerminalOutcomePublicationState,
  TerminalOutcomeBanner
> = {
  certified: {
    title: "Verified analysis",
    summary: "This answer passed all release checks.",
  },
  advisory: {
    title: "Released as guidance",
    summary: "This answer is useful but conditional.",
  },
  withheld: {
    title: "Not released",
    summary: "A reliable answer could not be released.",
  },
  failed: {
    title: "Run failed",
    summary: "The run failed before a reliable answer could be produced.",
  },
};

export function getTerminalOutcomeBanner(
  p: TerminalOutcomePublicationState,
): TerminalOutcomeBanner {
  return TERMINAL_OUTCOME_BANNERS[p];
}

// ─── Public-safe failure envelope text (master spec Part 9) ──────────────
// The exact string surfaced to the user when a runtime error short-circuits
// before synthesis. Locked so the failure path never produces null/empty.

export const FAILURE_ENVELOPE_FINAL_ANSWER =
  "This run failed before a reliable answer could be produced. " +
  "No certified or advisory conclusion was generated.";

// ─── Withheld answer template (master spec Part 12) ──────────────────────

export interface WithheldAnswerParts {
  /** Specific reason the run was held back. */
  why: string;
  /** What would be needed to answer (missing inputs / validation / safety). */
  whatWouldBeNeeded: string;
  /** Optional limited safe statement. */
  whatICanSaySafely?: string;
}

// ─── Task #1168 — single canonical (why, whatWouldBeNeeded) constant ─────
// Every WITHHELD body in production is built from this exact tuple via
// `buildWithheldFinalAnswer`. All cause-specificity moves to
// `withheldCauses[]` / `withholdReason` / view-layer composition. The
// wording matches the existing source-precedence detector
// (`CANNED_NO_USABLE_ANSWER_WHY_FRAGMENT` /
//  `CANNED_NO_USABLE_ANSWER_NEED_FRAGMENT` in shared/source-precedence.ts)
// so the canned-envelope detector continues to recognise the body.
export const PUBLIC_WITHHELD_ANSWER_PARTS: Readonly<WithheldAnswerParts> = {
  why: "the run did not produce a usable answer body",
  whatWouldBeNeeded:
    "a successful re-run, or additional context that lets the analysis ground its answer",
};

export function buildWithheldFinalAnswer(parts: WithheldAnswerParts): string {
  const lines: string[] = [
    "I can't release a reliable answer for this.",
    `Why: ${parts.why}`,
    `What would be needed: ${parts.whatWouldBeNeeded}`,
  ];
  if (parts.whatICanSaySafely && parts.whatICanSaySafely.trim().length > 0) {
    lines.push(`What I can say safely: ${parts.whatICanSaySafely.trim()}`);
  }
  return lines.join("\n\n");
}

// ─── Task #1170 — canonical withhold-body reference constant ──────────────
// Derived once from PUBLIC_WITHHELD_ANSWER_PARTS so runtime invariant
// assertions (server/lib/runtime/output/assert-pipeline-invariants.ts) can
// compare an outcome's body to the locked envelope by reference equality
// without re-importing buildWithheldFinalAnswer at every assertion site.
// Read-only — never persisted directly; the resolver remains the only
// runtime caller of buildWithheldFinalAnswer for the actual write path.
export const CANONICAL_WITHHOLD_FINAL_ANSWER: string = buildWithheldFinalAnswer(
  PUBLIC_WITHHELD_ANSWER_PARTS,
);

// ─── V2 reason-code write-side validator (Task #1048) ────────────────────
// Asserts that a `publicationReasonCode` belongs to the V2 vocabulary AND
// matches its publicationState bucket. The legacy `assertStrictWithholdCodeForWrite`
// (decision-recovery-contract) enforces a different 4-code contract for
// pre-V2 sessions and is NOT applicable to V2 writes — V2 has its own
// 7-code WITHHELD_* enum that the legacy whitelist would unconditionally
// reject. This helper is the V2-side equivalent and MUST be invoked by
// every V2 terminal-truth writer before any column mutation.

const ADVISORY_REASON_CODES: readonly TerminalOutcomeReasonCode[] = [
  // V2-native
  "ADVISORY_VALIDATOR_DOWNGRADED",
  "ADVISORY_CLARIFICATION_REQUEST",
  "ADVISORY_PARTIAL_GROUNDING",
  "ADVISORY_TRUST_DEGRADED",
  // column-vocab compatibility (Task #1034 / publication-contract)
  "ADVISORY_R6_FIELD_PROJECTION_GAP",
  "ADVISORY_AMBIGUITY_ROUTED",
  // Task #1062: phase-gate recovery cap-exhausted advisory route.
  "ADVISORY_PHASE_GATE_RECOVERY_EXHAUSTED",
  // Task #1244: verified-phase rescue rung delivered the body.
  "ADVISORY_VERIFIED_PHASE_RESCUE",
  // Task #898: Decision Validity Certifier (constraint synthesis validator)
  // returned not_certified — four-stage constraint validation failed.
  "ADVISORY_DVC_NOT_CERTIFIED",
];

const WITHHELD_REASON_CODES: readonly TerminalOutcomeReasonCode[] = [
  // V2-native
  "WITHHELD_SAFETY_REFUSAL",
  "WITHHELD_EMPTY_OR_INVALID",
  "WITHHELD_CLARIFICATION_REQUEST",
  "WITHHELD_VALIDATOR_BLOCKING",
  "WITHHELD_CROSS_PHASE_CONTRADICTION",
  "WITHHELD_MISSING_CORE_OUTPUT",
  "WITHHELD_OTHER",
  // column-vocab compatibility
  "WITHHELD_DECISION_ENFORCEMENT",
  "WITHHELD_INFRASTRUCTURE",
  // Task #1272 — per-session orchestration wall-clock cap
  "WITHHELD_ORCHESTRATION_TIMEOUT",
  // Task #1284 — Final Output Quality Gate
  "WITHHELD_OUTPUT_CONTRACT_GATE_FAILURE",
];

// Self-check: every per-state bucket entry must be a member of the
// global TERMINAL_OUTCOME_REASON_CODES whitelist. Catches drift if a
// future bucket update forgets to update the global list (or vice versa).
for (const code of [...ADVISORY_REASON_CODES, ...WITHHELD_REASON_CODES]) {
  if (!(TERMINAL_OUTCOME_REASON_CODES as readonly string[]).includes(code)) {
    throw new Error(
      `[terminal-outcome] bucket allowlist drift: '${code}' is not in TERMINAL_OUTCOME_REASON_CODES`,
    );
  }
}

export function assertTerminalOutcomeReasonCodeForWrite(
  publicationState: TerminalOutcomePublicationState,
  publicationReasonCode: string,
): void {
  if (
    !(TERMINAL_OUTCOME_REASON_CODES as readonly string[]).includes(
      publicationReasonCode,
    )
  ) {
    throw new Error(
      `[terminal-outcome] write rejected: '${publicationReasonCode}' is not a V2 publicationReasonCode (allowed: ${TERMINAL_OUTCOME_REASON_CODES.join(", ")})`,
    );
  }
  const allowed: readonly string[] = (() => {
    switch (publicationState) {
      case "certified":
        return ["CERTIFIED"];
      case "advisory":
        return ADVISORY_REASON_CODES;
      case "withheld":
        return WITHHELD_REASON_CODES;
      case "failed":
        // Task #1358: FAILED_RECOVERABLE (transient infra fault, retry available) and
        // FAILED_TERMINAL (permanent — synthesis recovery exhausted, corrupt input) are
        // both valid publication-reason codes for publicationState='failed'. They were
        // added to TERMINAL_OUTCOME_REASON_CODES in Task #1358 but the per-state switch
        // was not updated, causing assertTerminalOutcomeReasonCodeForWrite to reject
        // both codes at atomic-persist time. This fix closes that incompatibility.
        return ["RUNTIME_FAILURE", "FAILED_RECOVERABLE", "FAILED_TERMINAL"];
    }
  })();
  if (!allowed.includes(publicationReasonCode)) {
    throw new Error(
      `[terminal-outcome] write rejected: publicationState='${publicationState}' incompatible with publicationReasonCode='${publicationReasonCode}' (allowed for this state: ${allowed.join(", ")})`,
    );
  }
}

// ─── Type guards ─────────────────────────────────────────────────────────

export function isTerminalOutcomePublicationState(
  v: unknown,
): v is TerminalOutcomePublicationState {
  return (
    typeof v === "string" &&
    (TERMINAL_OUTCOME_PUBLICATION_STATES as readonly string[]).includes(v)
  );
}

// ─── Column → canonical V2 vocabulary mapping (Task #1080) ───────────────
//
// Single source of truth for projecting the raw `sessions.publication_state`
// column value into the V2 public-facing vocabulary. Both the /view
// projector (`projectFromLegacy` in view-projector.ts) and the /status
// route (`/api/public/status/:id`) consult this helper so the two surfaces
// can never disagree on the same DB row.
//
// Mapping (master spec §1):
//   "certified"        → "certified"
//   "advisory"         → "advisory"
//   "withheld"         → "withheld"
//   "failed"           → "failed"
//   "provisional"      → "advisory"   (legacy projection only — never as
//   "review_required"  → "advisory"    authoritative V2 state)
//   null / undefined / "" / unrecognized → "unknown"
//
// The "unknown" sentinel is intentionally NOT a member of
// `TerminalOutcomePublicationState` — it is the explicit absence-marker
// the V2 contract uses on the wire so callers must handle it instead of
// silently surfacing a stale legacy value.
export function mapColumnToCanonicalPublicationState(
  raw: string | null | undefined,
): TerminalOutcomePublicationState | "unknown" {
  if (typeof raw !== "string") return "unknown";
  const lc = raw.toLowerCase();
  if (isTerminalOutcomePublicationState(lc)) return lc;
  if (lc === "provisional" || lc === "review_required") return "advisory";
  return "unknown";
}

export function isTerminalOutcome(v: unknown): v is TerminalOutcome {
  if (!v || typeof v !== "object") return false;
  const r = v as Record<string, unknown>;
  return (
    r.schemaVersion === "v2" &&
    typeof r.sessionId === "number" &&
    isTerminalOutcomePublicationState(r.publicationState) &&
    typeof r.publicationReasonCode === "string" &&
    typeof r.debugTraceId === "string"
  );
}

// ─── Module self-check (mappings are total and consistent) ───────────────
// Runs at import time so a missing case fails fast in dev/test.
for (const p of TERMINAL_OUTCOME_PUBLICATION_STATES) {
  void publicationStateToStatus(p);
  void publicationStateToValidationResult(p);
  void publicationStateToDeliveryState(p);
  if (!TERMINAL_OUTCOME_BANNERS[p]) {
    throw new Error(`[terminal-outcome] missing banner for state '${p}'`);
  }
}
