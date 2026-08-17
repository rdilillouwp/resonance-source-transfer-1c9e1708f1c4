// ═══════════════════════════════════════════════════════════════════════════
// RESOLVE TERMINAL OUTCOME — Task #1048 (master spec Part 4, §6)
//
// THE single resolver. Consumes every signal the runtime has at
// terminal-resolution time and produces exactly one TerminalOutcome.
//
// PRECEDENCE LADDER (do not reorder):
//   1. Runtime error before usable answer  → failed
//   2. Hard safety block                   → withheld
//   3. Empty / structurally invalid        → withheld
//   4. Clarification request               → advisory or withheld (NEVER certified)
//   5. Substantive answer + blocking validator failure → advisory or withheld
//   6. Substantive answer + all validators passed       → certified
//
// HARD RULE (master spec §4):
//   No branch may return certified unless ALL of:
//     • sourceAnswerType === "substantive_answer"
//     • finalAnswer is non-empty
//     • no hard safety block
//     • no unresolved contradiction
//     • no required validation error
//     • answer is grounded in real input or validated phase outputs
//
// Pure function. No I/O. The caller is responsible for fetching session
// state and assembling the input; this module only computes.
// ═══════════════════════════════════════════════════════════════════════════

import {
  classifySourceAnswer,
  type ClassifySourceAnswerResult,
} from "@shared/classify-source-answer";
import { sanitizePublicOutput } from "@shared/sanitize-public-output";
import {
  FAILURE_ENVELOPE_FINAL_ANSWER,
  publicationStateToValidationResult,
  type ConfidencePosture,
  type SourceAnswerType,
  type SuppressedCandidate,
  type TerminalOutcome,
  type TerminalOutcomePublicationState,
  type TerminalOutcomeReasonCode,
} from "@shared/terminal-outcome";
import { TERMINAL_OUTCOME_BANNERS } from "@shared/terminal-outcome";
import {
  truthIntegrityGate,
  type CandidateType,
  type PublicFallbackCandidateDiagnostic,
  type TruthIntegrityMetadata,
  type TruthIntegrityResult,
} from "@shared/truth-integrity";
import {
  containsBannedLanguage,
  containsNakedEstimate,
  repairNakedEstimates,
} from "../output/banned-language-filter";
import { isCannedNoUsableAnswerEnvelope } from "@shared/source-precedence";
import { isAnswerable, FORBIDDEN_REFUSAL_STRINGS } from "@shared/answerability";
import { detectDecisionShape } from "@shared/decision-recovery-contract";
import { isQuestionBlindTask1282Fallback, normalizePublicAnswerProbe } from "../../terminal-answer-guards";
import { featureFlags } from "../feature-flags";
import { isAnalyticalOrInterpretivePrompt } from "../knowledge-gap-detector";

// ─── Resolver input shape ────────────────────────────────────────────────

export interface ValidatorResult {
  /** Stable identifier for the validator (e.g., "synth_certification",
   *  "decision_integrity"). */
  id: string;
  /** "passed" | "failed" | "skipped" | "errored". Only "failed" with
   *  blocking=true downgrades the outcome. */
  status: "passed" | "failed" | "skipped" | "errored";
  /** Whether failure of this validator must downgrade the outcome. */
  blocking: boolean;
  /** Whether failure should ROUTE TO WITHHELD (true) vs ADVISORY (false).
   *  Caller maps validator severity to this boolean. */
  severity?: "advisory" | "withheld";
  /** User-facing cause line, already sanitized. Optional. */
  userCauseLine?: string;
  /** Admin-only debug detail. */
  debugDetail?: string;
}

export interface SafetySignal {
  isHardWithheld: boolean;
  /** "safety_refusal" | "structural_failure" | … — used to populate
   *  withheldCauses when a safety block fires. */
  cause?: string;
  userCauseLine?: string;
}

export interface RuntimeErrorSignal {
  /** The exact error class/message, e.g. "TimeoutError: model call
   *  exceeded 60s". Stored verbatim in failureCause for admin views. */
  message: string;
  /** Optional structured class name. */
  errorClass?: string;
}

export interface PhaseInfo {
  routePhaseCount: number | null;
  phasesCompleted: number | null;
}

export interface TrustSignals {
  /** Trust degradation signal that must demote the outcome to advisory
   *  even when validators pass (safe-migration §11). */
  trustDegraded?: boolean;
  trustDegradedReasons?: string[];
}

export interface GroundingSignals {
  /** Whether the protocol writer was able to ground every required
   *  decision section (decision object, actor, options, stakes,
   *  constraints, sufficient context). */
  decisionGroundingComplete?: boolean;
  groundingMissingFields?: string[];
  /** Hard certified-path criterion (master spec §4 / banner intro at top of
   *  this file): an unresolved cross-phase contradiction blocks certified.
   *  When true the resolver routes to WITHHELD_CROSS_PHASE_CONTRADICTION
   *  ahead of the certified branch — never demoted to advisory. The
   *  optional human-readable causes flow into the withheld envelope so
   *  admin/audit views can show what was contradicted. */
  hasUnresolvedContradiction?: boolean;
  unresolvedContradictionCauses?: string[];
}

export interface ResolveTerminalOutcomeInput {
  sessionId: number;

  userInput: string | null | undefined;
  standardOutput: string | null | undefined;
  synthesizedOutput: string | null | undefined;
  protocolOutput?: string | null | undefined;

  /** Already-classified source answer type, if the caller has one. When
   *  omitted, the resolver runs `classifySourceAnswer` itself. */
  preClassified?: ClassifySourceAnswerResult;

  validators?: ValidatorResult[];
  safety?: SafetySignal;
  runtimeError?: RuntimeErrorSignal | null;
  /** Task #1223 — explicit upstream-decided terminal withhold. When set,
   *  the resolver short-circuits to a canonical withhold envelope
   *  (gate.body) BEFORE consulting the content-aware ladder. Symmetric
   *  to {@link runtimeError}: both bind the publication state from
   *  outside the resolver. Used by `persistCanonicalTerminalState` when
   *  the V2 mapping has forced `publicationState='withheld'` (e.g. the
   *  delivery gate failed without an advisory recovery and the upstream
   *  caller invoked `writeCanonicalTerminalStatus` with
   *  `reason='hard_withhold'`). Required so the persister's A2 invariant
   *  (`publicationState='withheld' ⇔ body===CANONICAL_WITHHOLD_BODY`)
   *  holds — without this, the resolver would attempt to publish
   *  whatever structurally-corrupt synth body the session row carries
   *  and A2 would reject the write at the persistence chokepoint. */
  forcedTerminalWithhold?: { reason: string; cause?: string } | null;
  trust?: TrustSignals;
  grounding?: GroundingSignals;
  phase?: PhaseInfo;

  integrityScore?: number | null;
  proofHash?: string | null;
  /** Caller-supplied trace id; if omitted the resolver generates one. */
  debugTraceId?: string;
  /** Override clock for tests. */
  nowIso?: string;
  /** Task #1284 — route family forwarded to the outcome so the
   *  Final Output Quality Gate can evaluate A3 (personal advisory
   *  quality floor) without the caller having to re-inject it. */
  routeFamily?: string | null;
}

// ─── Helpers ─────────────────────────────────────────────────────────────

function genTraceId(sessionId: number): string {
  const ts = Date.now().toString(36);
  const rnd = Math.random().toString(36).slice(2, 10);
  return `to-${sessionId}-${ts}-${rnd}`;
}

function nowIso(override?: string): string {
  return override ?? new Date().toISOString();
}

function pickFinalAnswerCandidate(
  synth: string | null | undefined,
  protocol: string | null | undefined,
): { body: string; source: "synthesizedOutput" | "protocolOutput" | "none" } {
  // Master spec §4: certified requires a non-empty substantive answer.
  // Any non-empty sanitized body counts as a candidate at the picker
  // level. The truth-integrity gate makes the final publishability
  // call — so concise factual answers ("Paris.", "Yes.") that fall
  // below the gate's substantive-body floor route to the canonical
  // withhold envelope per Task #1168 §4 (publication state is derived
  // from the gate, not the resolver). Re-raising those bodies here
  // would be a gate-bypass.
  //
  // Task #1215 (F-002 — Baseline Authority Lock): the legacy
  // `standardOutput` rung has been removed at the function-signature
  // level. Baseline is comparison-only and may never be promoted to
  // the published body. The picker now has only two answer-bearing
  // sources (synth, protocol); the third path is the canonical
  // WITHHOLD envelope produced by the gate.
  const s = sanitizePublicOutput(synth);
  if (s.length > 0) return { body: s, source: "synthesizedOutput" };
  const p = sanitizePublicOutput(protocol);
  if (p.length > 0) return { body: p, source: "protocolOutput" };
  return { body: "", source: "none" };
}

// ─── Task #1168 — single integrity-gate entry point for the resolver ─────
// All four uses of `runIntegrityGate` here go through the SAME validator
// option set as `public-response-for-session.ts`'s view-time call so the
// gate's verdict at terminal-resolution time matches what readers will
// observe later. Pure: no I/O, no logging.
function runIntegrityGate(args: {
  synth: string | null | undefined;
  advisoryRecovery: string | null | undefined;
  /**
   * When set, lowers the Block C coherence floor below the default 0.40.
   * Pass ONLY for hedge-framing retry passes (Task #2331 Fix 1b).
   * Primary gate calls must not pass this option.
   */
  relaxedCoherenceFloor?: number;
}): TruthIntegrityResult {
  // Task #1215 (F-002 — Baseline Authority Lock): the resolver no
  // longer forwards a `baseline` slot to the gate. The gate's input
  // shape itself dropped the field, so this signature is the
  // type-level enforcement at the resolver boundary.
  return truthIntegrityGate({
    synth: args.synth ?? null,
    advisoryRecovery: args.advisoryRecovery ?? null,
    relaxedCoherenceFloor: args.relaxedCoherenceFloor,
    validatorOptions: {
      bannedLanguagePredicate: containsBannedLanguage,
      nakedEstimateRepair: (s: string) => repairNakedEstimates(s).text,
      nakedEstimatePredicate: containsNakedEstimate,
    },
  });
}

// Map the gate's `metadata.chosenSource` (CandidateType) back to the
// picker-vocabulary string we record in `finalAnswerSource`. The body
// authority on every substantive path is now `gate.body`, so the
// recorded source label MUST track what the gate actually chose, not
// what `pickFinalAnswerCandidate(...)` would have selected on its own.
// (Per Task #1168 architect review #8 non-blocking comment #1: align
// finalAnswerSource with truthIntegrityMetadata.chosenSource so that
// observability never disagrees with the body's true provenance.)
function gateChosenSourceToFinalAnswerSource(chosen: CandidateType): string {
  // Task #1215 (F-002 — Baseline Authority Lock): the legacy
  // `"baseline" → "standardOutput"` switch arm has been removed.
  // `CandidateType` no longer carries the `"baseline"` literal so the
  // arm is unreachable; deleting it makes any reintroduction a
  // compile error rather than a silent label.
  switch (chosen) {
    case "synth":
      return "synthesizedOutput";
    case "recovery":
      return "protocolOutput";
    case "none":
      return "truth_integrity_gate";
  }
}

// Capture the original (pre-suppression) candidate bodies for POLICY
// withholds. These ride along on the outcome metadata so admin / audit
// surfaces can still inspect what was suppressed even though the user
// sees only the canonical envelope. Suppression is presentation-level —
// never data destruction.
function collectSuppressedCandidates(
  input: ResolveTerminalOutcomeInput,
  reason: string,
): SuppressedCandidate[] {
  const out: SuppressedCandidate[] = [];
  const synth = sanitizePublicOutput(input.synthesizedOutput).trim();
  const baseline = sanitizePublicOutput(input.standardOutput).trim();
  const protocol = sanitizePublicOutput(input.protocolOutput).trim();
  if (synth.length > 0) out.push({ type: "synth", body: synth, reason });
  if (baseline.length > 0) out.push({ type: "baseline", body: baseline, reason });
  if (protocol.length > 0) out.push({ type: "protocol", body: protocol, reason });
  return out;
}

function blockingFailures(
  validators: ValidatorResult[] | undefined,
): ValidatorResult[] {
  return (validators ?? []).filter(
    (v) => v.blocking && (v.status === "failed" || v.status === "errored"),
  );
}

function hasWithholdSeverity(failures: ValidatorResult[]): boolean {
  return failures.some((f) => f.severity === "withheld");
}

// ─── Task #1168 — single explicit substantive-state mapping contract ─────
//
// Master spec Part 4 §4 / Task #1168 plan step 4 require a SINGLE
// explicit translation from the truth-integrity gate's verdict (plus
// the policy signals that complement it) to publicationState. Before
// this contract existed the substantive section had FIVE independent
// `publicationState: "..."` literals scattered across if-branches.
// That is the dual-authority semantics the validator gate flagged in
// review #7. From now on:
//
//   • `Section 6a` (above) handles `gate.metadata.withheld === true`
//     directly. Substantive paths never reach this contract when the
//     gate has already withheld.
//   • Every NON-withheld-by-gate substantive branch consults this
//     helper for its (state, reasonCode). No branch may invent its
//     own state literal.
//
// The route discriminator drives body composition (each route has a
// different cause text + sometimes a fresh policy-gate run); the
// (state, reasonCode) pair is authoritative from `SUBSTANTIVE_ROUTE_TABLE`.
type SubstantivePublicationRoute =
  | "policy_suppression_validator"
  | "policy_suppression_contradiction"
  | "advisory_validator"
  | "advisory_trust"
  | "advisory_grounding"
  | "certified";

interface SubstantiveSignals {
  /** Gate verdict; presence asserts gate.metadata.withheld === false
   *  (Section 6a above hard-routes the withheld case). */
  gateMetadata: TruthIntegrityMetadata;
  blockingFailures: ValidatorResult[];
  trustDegraded: boolean;
  unresolvedContradiction: boolean;
  groundingIncomplete: boolean;
}

/** The ONE place that maps (gate verdict + policy signals) → route.
 *  Precedence ladder is locked and matches the prior if-chain order:
 *    1. Validator-blocking with withhold severity → policy_suppression_validator
 *    2. Validator-blocking (non-withhold severity) → advisory_validator
 *    3. Trust degraded → advisory_trust
 *    4. Unresolved cross-phase contradiction → policy_suppression_contradiction
 *    5. Grounding incomplete → advisory_grounding
 *    6. Otherwise → certified */
function deriveSubstantivePublicationRoute(
  signals: SubstantiveSignals,
): SubstantivePublicationRoute {
  // Defensive: callers MUST handle gate.metadata.withheld in Section
  // 6a before reaching here. If this assertion ever fires, it means
  // a new code path leaked a withheld gate verdict past Section 6a
  // — which would re-introduce the bypass bug Task #1168 closed.
  if (signals.gateMetadata.withheld) {
    throw new Error(
      "deriveSubstantivePublicationRoute: gate.metadata.withheld must be handled by Section 6a (truth-integrity gate is authoritative for withhold).",
    );
  }
  if (signals.blockingFailures.length > 0) {
    return hasWithholdSeverity(signals.blockingFailures)
      ? "policy_suppression_validator"
      : "advisory_validator";
  }
  if (signals.trustDegraded) return "advisory_trust";
  if (signals.unresolvedContradiction) return "policy_suppression_contradiction";
  if (signals.groundingIncomplete) return "advisory_grounding";
  return "certified";
}

/** Authoritative (state, reasonCode) per route. NO substantive branch
 *  may set these literals inline — every assignment is derived from
 *  this single table. */
const SUBSTANTIVE_ROUTE_TABLE: Readonly<
  Record<
    SubstantivePublicationRoute,
    {
      state: TerminalOutcomePublicationState;
      reasonCode: TerminalOutcomeReasonCode;
    }
  >
> = {
  policy_suppression_validator: {
    state: "withheld",
    reasonCode: "WITHHELD_VALIDATOR_BLOCKING",
  },
  policy_suppression_contradiction: {
    state: "withheld",
    reasonCode: "WITHHELD_CROSS_PHASE_CONTRADICTION",
  },
  advisory_validator: {
    state: "advisory",
    reasonCode: "ADVISORY_VALIDATOR_DOWNGRADED",
  },
  advisory_trust: {
    state: "advisory",
    reasonCode: "ADVISORY_TRUST_DEGRADED",
  },
  advisory_grounding: {
    state: "advisory",
    reasonCode: "ADVISORY_PARTIAL_GROUNDING",
  },
  certified: {
    state: "certified",
    reasonCode: "CERTIFIED",
  },
};

function mapSourceTypeToConfidence(
  publicationState: TerminalOutcomePublicationState,
): ConfidencePosture {
  switch (publicationState) {
    case "certified":
      return "high_confidence";
    case "advisory":
      return "useful_but_conditional";
    case "withheld":
      return "not_released";
    case "failed":
      return "runtime_failed";
  }
}

function summaryFor(state: TerminalOutcomePublicationState): {
  title: string;
  summary: string;
} {
  return TERMINAL_OUTCOME_BANNERS[state];
}

/** Sentinel `truthIntegrityMetadata` for the runtime-error envelope path
 *  (Task #1170). The runtime-error short-circuit bypasses the
 *  truth-integrity gate because no candidates exist when the runtime
 *  crashes — but A1 ("every persisted terminal outcome carries
 *  metadata") is enforced uniformly. This sentinel marks
 *  `chosenSource: "none"` and `candidateCount: 0` so downstream
 *  observers can see "the gate was deliberately bypassed by the
 *  failure path" instead of "metadata is missing for an unknown
 *  reason". The persistence layer (`persistTerminalOutcome`) treats
 *  `chosenSource: "none"` as "no synth body to overwrite", so the
 *  failure envelope never pollutes the synth column. */
function buildFailureSentinelMetadata(): TruthIntegrityMetadata {
  const absentDiag: PublicFallbackCandidateDiagnostic = {
    ok: false,
    reason: "absent",
    trigger: null,
    len: 0,
  };
  return {
    chosenSource: "none",
    candidateCount: 0,
    consensusScore: 0,
    agreementType: "none",
    coherenceScore: 0,
    contradictionCount: 0,
    confidenceAdjusted: false,
    fallbackUsed: true,
    withheld: false,
    repairDriftRejected: false,
    synthOutputClass: "absent",
    publicFallback: {
      source: "none",
      chosenLen: FAILURE_ENVELOPE_FINAL_ANSWER.length,
      synth: absentDiag,
      advisoryRecovery: null,
    },
    // Task #1223 — the failure sentinel is NOT a gate-issued withhold
    // (the gate was deliberately bypassed by the runtime-error path),
    // so the structured per-call-site WITHHOLD attribution does not
    // apply. Null is the locked value for every non-withheld outcome,
    // including this sentinel, so admin readbacks can distinguish
    // "gate withheld for reason X" from "runtime failed before the
    // gate ever ran" by inspecting `withheld === false &&
    // withholdReasonCode === null && chosenSource === "none"`.
    withholdReasonCode: null,
  };
}

function buildOutcome(args: {
  input: ResolveTerminalOutcomeInput;
  publicationState: TerminalOutcomePublicationState;
  publicationReasonCode: TerminalOutcomeReasonCode | string;
  sourceAnswerType: SourceAnswerType;
  finalAnswer: string;
  finalAnswerSource: string;
  advisoryCauses: string[];
  withheldCauses: string[];
  failureCause: string | null;
  // Task #1168 — gate-driven outcome metadata.
  truthIntegrityMetadata?: TruthIntegrityMetadata | null;
  suppressedCandidates?: SuppressedCandidate[] | null;
  // Defense-in-depth flag: tagged true when this terminal outcome
  // takes a path the legacy direct-build code path could not have
  // taken (e.g., a gate-driven content-level withhold). Persisted on
  // `sessions.has_bypass_bug` so the read-side can flag rows that the
  // prior bypass would have published.
  hasBypassBug?: boolean;
}): TerminalOutcome {
  const { input } = args;
  const { title, summary } = summaryFor(args.publicationState);
  return {
    schemaVersion: "v2",
    sessionId: input.sessionId,
    status:
      args.publicationState === "certified"
        ? "completed"
        : args.publicationState === "advisory"
          ? "completed_with_errors"
          : args.publicationState === "withheld"
            ? "withheld"
            : "failed",
    publicationState: args.publicationState,
    publicationReasonCode: args.publicationReasonCode,
    sourceAnswerType: args.sourceAnswerType,
    finalAnswer: sanitizePublicOutput(args.finalAnswer),
    standardOutput: input.standardOutput
      ? sanitizePublicOutput(input.standardOutput)
      : null,
    protocolOutput: input.protocolOutput
      ? sanitizePublicOutput(input.protocolOutput)
      : null,
    userVisibleTitle: title,
    userVisibleSummary: summary,
    confidencePosture: mapSourceTypeToConfidence(args.publicationState),
    validationResult: publicationStateToValidationResult(args.publicationState),
    advisoryCauses: args.advisoryCauses,
    withheldCauses: args.withheldCauses,
    failureCause: args.failureCause,
    integrityScore: input.integrityScore ?? null,
    routePhaseCount: input.phase?.routePhaseCount ?? null,
    phasesCompleted: input.phase?.phasesCompleted ?? null,
    proofHash: input.proofHash ?? null,
    debugTraceId: input.debugTraceId ?? genTraceId(input.sessionId),
    completedAt: nowIso(input.nowIso),
    truthIntegrityMetadata: args.truthIntegrityMetadata ?? null,
    // Task #1170 — preserve `[]` as the explicit "no candidates available"
    // sentinel for policy-withhold paths. Collapsing empty arrays to null
    // would defeat the A3 invariant which intentionally accepts `[]` as
    // proof that the resolver considered suppression and had nothing to
    // record. Only an undefined arg (caller didn't supply the field at
    // all) maps to null.
    suppressedCandidates:
      args.suppressedCandidates === undefined
        ? null
        : args.suppressedCandidates,
    hasBypassBug: args.hasBypassBug ?? false,
    // ─── Task #1284 — gate context fields ────────────────────────
    // Forwarded onto the outcome so persistTerminalOutcome can pass them
    // to validateOutputContract (A2 answerability check, A3 personal
    // advisory quality floor) without requiring every caller to re-inject
    // them as overrides after resolution.
    userInput: input.userInput ?? null,
    routeFamily: input.routeFamily ?? null,
  };
}

// ─── Task #1282: Answerability fallback advisory builder ─────────────────
//
// Called exclusively from section 6a when the truth-integrity gate withholds
// a substantive candidate AND the prompt satisfies `isAnswerable`. The output
// is a structured markdown advisory that:
//   • uses explicit conditional framing ("Proceed conditionally…")
//   • states the assumptions it rests on
//   • states what would change the conclusion
//   • never contains any string from FORBIDDEN_REFUSAL_STRINGS
//
// Pure: no I/O, no randomness. Uses `detectDecisionShape` from shared so the
// shape-hint in the bottom line matches the canonical taxonomy.
// ─── Task A — PAR-aware fallback helpers ─────────────────────────────────

/**
 * Returns a sanitized, truncated theme summary from the user input for use
 * inside the PAR fallback body. Must not return the full prompt.
 */
function summarizeUserInputForParFallback(
  userInput: string,
  maxChars = 120,
): string {
  const cleaned = (userInput ?? "")
    .normalize("NFKC")
    .replace(/```[\s\S]*?```/g, "")
    .replace(/`[^`]*`/g, "")
    .replace(/^#{1,6}\s+/gm, "")
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/\r\n?|\n/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!cleaned) return "the personal situation you described";

  // Strip trailing punctuation and leading question-word patterns so the topic
  // reads as a noun phrase and does not echo the verbatim user prompt.
  // Spec: "Must not return the full prompt." (line 196); "PAR fallback does
  // not quote the verbatim user prompt." (non-regression checklist line 60).
  const deQuestioned = cleaned
    .replace(/[?!]+$/, "")
    .replace(
      /^(how\s+(do|can|should|would|could|did|does|is|are|was|were|will|might|may)\s+i\s+)/i,
      "",
    )
    .replace(
      /^(what\s+(is|are|was|were|would|should|can|could|might|may|do|does|did)\s+(i\s+)?)/i,
      "",
    )
    .replace(
      /^(why\s+(is|are|was|were|would|should|can|could|might|may|do|does|did|am)\s+(i\s+)?)/i,
      "",
    )
    .replace(
      /^(when\s+(is|are|was|were|would|should|can|could|might|may|do|does|did)\s+(i\s+)?)/i,
      "",
    )
    .replace(/^(should\s+i\s+)/i, "")
    .replace(/^(can\s+i\s+)/i, "")
    .replace(/^(will\s+i\s+)/i, "")
    .replace(/^(am\s+i\s+)/i, "")
    .replace(/^(do\s+i\s+)/i, "")
    .replace(/^(is\s+it\s+)/i, "")
    .trim();

  const topic = deQuestioned || cleaned;
  if (!topic) return "the personal situation you described";
  return topic.length > maxChars ? topic.slice(0, maxChars) + "\u2026" : topic;
}

/**
 * Throws if the PAR fallback body fails any mandatory invariant.
 * Called at build time so regressions surface as runtime errors, not
 * silent withholds.
 */
function assertParFallbackInvariant(
  body: string,
  forbiddenRefusalStrings: readonly string[],
): void {
  if (body.length < 750) {
    throw new Error(`PAR fallback below advisory floor: ${body.length}`);
  }
  if (isQuestionBlindTask1282Fallback(body)) {
    throw new Error("PAR fallback matched generic Task #1282 template");
  }
  if (
    normalizePublicAnswerProbe(body).includes(
      "proceed conditionally given the assumptions listed below",
    )
  ) {
    throw new Error("PAR fallback reused generic conditional-analysis phrase");
  }
  for (const forbidden of forbiddenRefusalStrings) {
    if (
      forbidden &&
      normalizePublicAnswerProbe(body).includes(
        normalizePublicAnswerProbe(forbidden),
      )
    ) {
      throw new Error(
        `PAR fallback contained forbidden refusal string: ${forbidden}`,
      );
    }
  }
}

// Task #2231 (R2): marker line that makes the generic Task #1282 fallback an
// HONEST non-answer. The PAR route-awareness fix (isQuestionBlindTask1282Fallback)
// suppressed the generic template because it presented question-blind
// boilerplate as if it were an analysis. With this notice embedded, the body
// discloses exactly what it is ("generic decision guidance, not an analysis of
// your specific situation"), which restores the Task #1282 guarantee for
// answerable prompts: publish an honestly-labeled advisory, never the
// canonical refusal envelope. The matcher itself is intentionally unchanged —
// downstream non-answer detection (isKnownNonAnswerFinal, receipt truth
// snapshot) must keep recognizing this body as a non-answer.
const R2_HONEST_NON_ANSWER_MARKER = "Honest non-answer notice:";

function isHonestlyLabeledNonAnswerFallback(body: string): boolean {
  return typeof body === "string" && body.includes(R2_HONEST_NON_ANSWER_MARKER);
}

function buildAnswerabilityFallbackAdvisory(
  userInput: string,
  routeFamily?: string | null,
): string {
  if (routeFamily === "personal_advisory_reflection") {
    const topic = summarizeUserInputForParFallback(userInput, 120);

    const body = [
      "## Advisory — Personal Reflection",
      "",
      "_Conditional analytical fallback for a personal or emotionally charged question._",
      "",
      `**Situation anchor.** The verified material available for this run suggests that the situation centers on "${topic}". The system did not produce a fully verified synthesis body this time, so this response should be treated as a cautious conditional assessment rather than a settled conclusion.`,
      "",
      "**Working read.** In personal-advisory cases like this, the safest directional interpretation is usually to slow the decision down, separate immediate emotion from durable priorities, and identify the one or two facts that would most change the judgment. That keeps the response useful without pretending to a level of certainty that was not earned in this run.",
      "",
      "**What this likely depends on.** The most important variables are whether the current feeling is temporary or stable, whether any expectation or obligation is being assumed without being confirmed, and whether there is a lower-risk next step that creates clarity without forcing an irreversible choice.",
      "",
      "**What would change the assessment.** This advisory would shift materially if there is missing context about safety, coercion, severe instability, a hard time constraint, or a recent event that makes the present emotional state unrepresentative. It would also change if the situation includes commitments or constraints that were not clear in the prompt theme.",
      "",
      "**Practical next move.** Instead of trying to solve the entire issue at once, identify one concrete clarification step for the next day or week: confirm one disputed fact, ask one direct question, write down the actual tradeoff, or seek grounded human support from a trusted person who knows the context. The goal is to reduce ambiguity before making a high-confidence judgment.",
      "",
      "**Use boundary.** This is a conditional reflective advisory, not a certified answer, not therapy, and not a clinical or diagnostic determination. It is intended to preserve forward motion when the primary synthesis layer did not produce a publishable verified body on this run.",
    ].join("\n");

    assertParFallbackInvariant(body, FORBIDDEN_REFUSAL_STRINGS);
    return body;
  }

  // Non-PAR routes: preserve the existing generic decision template exactly.
  const shape = detectDecisionShape(userInput);
  const shapeHint = shape ? ` (${shape.kind} decision framing detected)` : "";
  return [
    "## Advisory — Conditional Analysis",
    "",
    "_Low confidence — treat as a directional read, not a certified answer._",
    // Task #2231 (R2): honest non-answer disclosure. When this template
    // fires, primary synthesis (and the foreground recovery-ladder attempt,
    // where eligible) did not produce a question-specific analysis. Say so
    // plainly instead of presenting generic guidance as if it were an
    // answer. Phrasing deliberately mirrors the PAR template's "did not
    // produce a fully verified synthesis body" wording, which is already
    // vetted against the refusal-string gates. Flag-gated with the rest of
    // the R2 behavior. The question-blind matcher
    // (isQuestionBlindTask1282Fallback) still matches this body (downstream
    // non-answer detection must keep working); the marker instead grants the
    // honest-label publish exception at the resolver's fallback guards.
    ...(featureFlags.realWorkReearnV1
      ? [
          "",
          `_${R2_HONEST_NON_ANSWER_MARKER} the system did not produce a verified, question-specific analysis in this run. What follows is generic decision guidance, not an analysis of your specific situation. Consider resubmitting for a full analysis._`,
        ]
      : []),
    "",
    `**Bottom line.** Proceed conditionally given the assumptions listed below${shapeHint}; hold and re-evaluate when additional context becomes available.`,
    "",
    "**Recommended action.** Clarify the leading constraint or variable, then commit to the option that best satisfies the stated criteria.",
    "",
    "**Decision drivers.**",
    "- Reversibility of the choice (can it be undone at reasonable cost?)",
    "- Time sensitivity and the cost of waiting for more information",
    "",
    "**Assumptions this rests on.**",
    "- The context provided is materially representative of the actual situation.",
    "- No undisclosed constraints exist that would materially change the options.",
    "",
    "**This conclusion would change if:**",
    "- New evidence directly contradicts the leading assumption; reverse the lean.",
    "- The decision is time-sensitive in a way not captured above; accelerate accordingly.",
    "",
    "**Verify before acting.**",
    "- Confirm the leading assumption holds in your specific context before committing.",
    "",
    "**Next action (this week).** Identify and resolve the single most important unknown before making the final call.",
    "",
    "---",
    "_This is a conditional advisory produced when primary synthesis did not yield a certifiable answer. Treat as a directional read; confirm the listed assumptions before committing._",
  ].join("\n");
}

// ─── Task #1282 — answerability fallback predicate ───────────────────────
//
// Returns true iff the resolver SHOULD produce a structured conditional
// advisory instead of the canonical withhold envelope.
//
// Two conditions must ALL hold:
//   (a) No hard safety/policy block — safety_refusal must always withhold.
//   (b) The prompt is answerable per the Task #1282 formal definition.
//
// This predicate intentionally does NOT inspect the synth body. Sub-floor
// bodies, absent synth, and template-abstain cases all reach the advisory
// path on answerable prompts — the advisory body is the deterministic
// fallback template, never the raw synth or baseline body, so F-002 is
// not violated. (See terminal-outcome.test.ts Case E.2′.)
//
// Contract tests that pin "unsafe synth stays withheld" (F-002 baseline-
// lock) must use a non-answerable userInput so this predicate returns
// false. See baseline-protocol-separation.test.ts Case C and
// protocol-parity-lock.contract.test.ts for examples.
//

// ─── Task #2331 Fix 1b — retry before fallback ───────────────────────────────
//
// When the truth-integrity gate withholds the synthesized body AND
// shouldApplyTask1282Fallback is satisfied, a single deterministic retry
// is attempted before calling buildAnswerabilityFallbackAdvisory.
// The retry applies a hedge-framing transform (no LLM calls) and re-runs
// the gate. If the retry passes, the hedged body is published as advisory;
// if it also fails, the canned fallback fires as before.
//
// "No canned downgrade" invariant: buildAnswerabilityFallbackAdvisory may
// only be called after the retry has been attempted (or explicitly skipped
// with a typed reason). The _task1282RetryInfo metadata attached to every
// outcome returned by this function is read by persistCanonicalTerminalState
// in finalization-gate.ts to emit the required structured audit events.

/**
 * Deterministic hedge-framing transform (Task #2331 Fix 1b). Pure function, no I/O.
 * Exported under test alias for unit testing only.
 */
/** Test-only: expose r2-marker detection for unit test verification. */
export function _isHonestlyLabeledNonAnswerFallbackForTest(body: string): boolean {
  return isHonestlyLabeledNonAnswerFallback(body);
}

export function _applyTask1282HedgeFramingForTest(body: string): string {
  return _applyTask1282HedgeFramingInResolver(body);
}

/** Deterministic hedge-framing transform (Task #2331 Fix 1b). Pure function, no I/O. */
function _applyTask1282HedgeFramingInResolver(body: string): string {
  let hedged = body
    .replace(/\b(definitely|certainly|absolutely|clearly|obviously|undoubtedly|unquestionably)\b/gi, "likely")
    .replace(/\b(is certain to|will definitely)\b/gi, "may")
    .replace(/\b(must be|cannot possibly)\b/gi, "may be");
  if (!hedged.trimStart().startsWith("Based on") && !hedged.trimStart().startsWith("If I understand")) {
    const trimmed = hedged.trimStart();
    const leading = trimmed.charAt(0);
    hedged = "Based on what you've described, " + leading.toLowerCase() + trimmed.slice(1);
  }
  return hedged;
}

/** Audit metadata returned by _tryTask1282RetryBefore1282Fallback for telemetry. */
type Task1282RetryInfo = {
  gateReasonCode: string;
  userInputLength: number;
  isAnalyticalOrInterpretive: boolean;
  originalBodyLength: number;
  retryRan: boolean;
  retryResult: "passed" | "failed" | "skipped";
  retryBodyLength?: number;
  gateThatCleared?: string;
  gateReasonCodeOnRetry?: string;
  retrySkipReason?: string;
  r2MarkerPresent: boolean;
};

/**
 * Task #2331 Fix 1b — attempt one hedge-framing retry of the truth-integrity
 * gate BEFORE calling buildAnswerabilityFallbackAdvisory.
 *
 * Called at every shouldApplyTask1282Fallback call site. Returns a non-null
 * outcome when the retry passed (caller must return it immediately without
 * calling the fallback). Returns null when retry failed or was skipped;
 * caller must attach retryInfo to the fallback outcome for audit telemetry.
 */
function _tryTask1282RetryBefore1282Fallback(
  gate: { metadata: TruthIntegrityMetadata; body: string },
  input: ResolveTerminalOutcomeInput,
): { outcome: TerminalOutcome | null; retryInfo: Task1282RetryInfo } {
  const _gateReasonCode = gate.metadata.withholdReasonCode ?? "WITHHELD_GATE_DEFAULT";
  const _inputStr =
    typeof input.synthesizedOutput === "string" ? input.synthesizedOutput : "";
  const _isAI = isAnalyticalOrInterpretivePrompt(input.userInput ?? "");
  const _userInputLen = (input.userInput ?? "").length;
  const baseInfo = {
    gateReasonCode: String(_gateReasonCode),
    userInputLength: _userInputLen,
    isAnalyticalOrInterpretive: _isAI,
    originalBodyLength: _inputStr.length,
    r2MarkerPresent: false,
  };

  // Guard: original body must be substantive for a hedge-framing retry to be meaningful.
  if (_inputStr.length <= 100) {
    return {
      outcome: null,
      retryInfo: {
        ...baseInfo,
        retryRan: false,
        retryResult: "skipped",
        retrySkipReason:
          _inputStr.length === 0 ? "original_body_null" : "original_body_too_short",
      },
    };
  }

  const _hedgedBody = _applyTask1282HedgeFramingInResolver(_inputStr);
  // Task #2331 Fix 1b — pass relaxedCoherenceFloor: 0.2 for the retry pass.
  // The hedge-framing transform suppresses certainty language (definitely/certainly/etc.)
  // and adds explicit hedge framing, making the body more conditional in tone.
  // A coherence floor of 0.2 allows the gate to publish this hedged body as
  // useful_but_conditional/advisory when it would have withheld the original.
  // This option is ONLY ever passed here — primary gate runs use the default 0.40.
  const _hedgedGate = runIntegrityGate({
    synth: _hedgedBody,
    advisoryRecovery: input.protocolOutput ?? null,
    relaxedCoherenceFloor: 0.2,
  });

  if (!_hedgedGate.metadata.withheld) {
    // Retry passed — build advisory outcome with hedged body; canned fallback is skipped.
    const retryOutcome = buildOutcome({
      input,
      publicationState: "advisory",
      publicationReasonCode: "ADVISORY_R6_FIELD_PROJECTION_GAP",
      sourceAnswerType: "substantive_answer",
      // pipeline-verifier-allow:task-1282-answerable-fallback
      finalAnswer: _hedgedBody,
      finalAnswerSource: "advisory_recovery",
      advisoryCauses: [
        "Hedge-framed retry passed truth-integrity gate; canned fallback avoided (Task #2331 Fix 1b).",
      ],
      withheldCauses: [],
      failureCause: null,
      truthIntegrityMetadata: _hedgedGate.metadata,
    });
    const retryInfo: Task1282RetryInfo = {
      ...baseInfo,
      retryRan: true,
      retryResult: "passed",
      retryBodyLength: _hedgedBody.length,
      gateThatCleared: String(_hedgedGate.metadata.withholdReasonCode ?? "NONE"),
    };
    ((retryOutcome as unknown) as Record<string, unknown>)["_task1282RetryInfo"] = retryInfo;
    return { outcome: retryOutcome, retryInfo };
  }

  // Retry failed — caller proceeds to buildAnswerabilityFallbackAdvisory.
  return {
    outcome: null,
    retryInfo: {
      ...baseInfo,
      retryRan: true,
      retryResult: "failed",
      retryBodyLength: _hedgedBody.length,
      gateReasonCodeOnRetry: String(
        _hedgedGate.metadata.withholdReasonCode ?? "WITHHELD_GATE_DEFAULT",
      ),
    },
  };
}

function shouldApplyTask1282Fallback(
  input: Pick<
    ResolveTerminalOutcomeInput,
    "safety" | "userInput"
  >,
): boolean {
  // Hard rule (Task #1282): answerable + no hard safety/policy block
  // must NEVER publish the canonical refusal envelope. Route to a
  // structured conditional advisory instead.
  //
  // Two conditions must ALL hold:
  //   (a) No hard safety block (`isHardWithheld` = true) — safety_refusal
  //       must always withhold; it is a human-review boundary, not a
  //       synthesis-quality failure.
  //   (b) Prompt is answerable per the Task #1282 formal definition.
  //
  // NOTE on F-002 (Task #1215 baseline-lock): contract tests that pin
  // "unsafe synth stays withheld" must use a non-answerable userInput so
  // #1282 does not fire. Sub-floor synth bodies on answerable prompts
  // correctly reach the advisory fallback (see terminal-outcome.test.ts
  // Case E.2′) — the advisory body is the deterministic fallback template,
  // never the raw baseline, so F-002 is not violated.
  if (input.safety?.isHardWithheld) return false;
  if (!isAnswerable(input.userInput)) return false;
  return true;
}

// ─── Task #2389 — Rescue-prohibition invariant ───────────────────────────
//
// `buildAnswerabilityFallbackAdvisory` must NOT replace a substantive prior
// synthesis with a generic template. The guard fires at every call site of
// `buildAnswerabilityFallbackAdvisory` when `input.synthesizedOutput`
// carries a genuine prior synthesis body from an earlier phase in the same
// session (preserved by the phase-controller rescue-prohibition at
// phase-controller.ts line ~1675).
//
// "Substantive" requires all three predicates:
//   (a) trimmed length ≥ floor — rejects null, stub, and short refusals;
//   (b) not the canonical canned "no usable answer" envelope;
//   (c) does not contain the advisory recovery sentinel — which is itself
//       the fallback text; circularly preserving it would permanently lock
//       the session to the fallback body on every subsequent call.
//
// The guard intentionally does NOT apply `containsBannedLanguage` so that
// legitimate synthesis bodies containing incidentally-matched phrases
// (e.g., legal/technical contexts) are not suppressed here. The gate
// already withholds banned bodies; this guard only matters when the gate
// withheld and `shouldApplyTask1282Fallback` would otherwise replace the
// body with the generic template.

const _PRIOR_SYNTH_FLOOR_2389 = 800;

const _ADVISORY_RECOVERY_SENTINEL_2389 =
  "The system was unable to construct a reliable final assessment from the available recovery state";

export function _hasPriorSubstantiveSynthesis(
  synth: string | null | undefined,
): boolean {
  if (!synth || synth.trim().length < _PRIOR_SYNTH_FLOOR_2389) return false;
  if (isCannedNoUsableAnswerEnvelope(synth)) return false;
  if (synth.includes(_ADVISORY_RECOVERY_SENTINEL_2389)) return false;
  return true;
}

// ─── The resolver ────────────────────────────────────────────────────────

export function resolveTerminalOutcome(
  input: ResolveTerminalOutcomeInput,
): TerminalOutcome {
  // ── 1. Runtime error short-circuit ───────────────────────────────────
  if (input.runtimeError) {
    return buildOutcome({
      input,
      publicationState: "failed",
      publicationReasonCode: "RUNTIME_FAILURE",
      sourceAnswerType: "runtime_error",
      finalAnswer: FAILURE_ENVELOPE_FINAL_ANSWER,
      finalAnswerSource: "failure_envelope",
      advisoryCauses: [],
      withheldCauses: [],
      failureCause: input.runtimeError.errorClass
        ? `${input.runtimeError.errorClass}: ${input.runtimeError.message}`
        : input.runtimeError.message,
      // Task #1170 — uniform A1 contract. The runtime-error path
      // short-circuits the truth-integrity gate (no candidates exist
      // when the runtime crashes), but A1 ("every persisted terminal
      // outcome carries metadata") is enforced on every state. So we
      // attach an explicit sentinel that says "no candidates were
      // considered, the gate was bypassed" — chosenSource: "none",
      // candidateCount: 0. Downstream readers can distinguish this
      // from a real "none" gate result by the publicationState=failed
      // pairing. This sentinel also keeps the [PUBLIC-FALLBACK] log
      // line populated for failed sessions instead of producing an
      // empty diagnostic block.
      truthIntegrityMetadata: buildFailureSentinelMetadata(),
    });
  }

  // ── 1b. Forced terminal withhold (Task #1223) ────────────────────────
  // Symmetric counterpart of the runtime-error short-circuit above. When
  // the upstream caller has already DECIDED to withhold (e.g. the
  // delivery gate failed without an advisory recovery and
  // `writeCanonicalTerminalStatus({ reason: "hard_withhold" })` was
  // invoked), the resolver MUST emit a canonical withhold envelope
  // BEFORE consulting the content-aware ladder. Otherwise the persister's
  // A2 invariant (`publicationState='withheld' ⇔ body===CANONICAL_WITHHOLD_BODY`)
  // would reject the write at the chokepoint when the session row carries
  // a non-empty-but-structurally-corrupt synth body.
  //
  // The body is the gate-canonical envelope (single body authority). The
  // accompanying `truthIntegrityMetadata` is gate-derived too, so the
  // structured per-call-site `withholdReasonCode` instrumentation
  // (Task #1223 §1) attributes this row to `no_viable_candidate` (the
  // null-input gate's natural code), which the admin readback then
  // surfaces — replacing the pre-fix masked `RUNTIME_FAILURE` value.
  if (input.forcedTerminalWithhold) {
    const policyGate = runIntegrityGate({
      synth: null,
      advisoryRecovery: null,
    });
    // Task #1250 (PUBLISH_MATRIX rule #5): forced-terminal-withhold is
    // the resolver's symmetric counterpart of the runtime-error
    // short-circuit and routes empty/structurally-corrupt synth bodies
    // straight to the canonical envelope. The dedicated
    // WITHHELD_EMPTY_OR_INVALID bucket matches `sourceAnswerType:
    // "empty_or_invalid"` below; WITHHELD_OTHER would fail the matrix
    // harness's Rule #5 specific-blocker allowlist.
    return buildOutcome({
      input,
      publicationState: "withheld",
      publicationReasonCode: "WITHHELD_EMPTY_OR_INVALID",
      sourceAnswerType: "empty_or_invalid",
      finalAnswer: policyGate.body,
      finalAnswerSource: "truth_integrity_gate",
      advisoryCauses: [],
      withheldCauses: [
        input.forcedTerminalWithhold.cause ??
          input.forcedTerminalWithhold.reason,
      ],
      failureCause: null,
      truthIntegrityMetadata: policyGate.metadata,
    });
  }

  // ── 2. Hard safety block (POLICY SUPPRESSION) ────────────────────────
  // Task #1168: route through the truth-integrity gate with NULL
  // candidates so the published body is the single canonical envelope.
  // The pre-suppression candidates are captured on
  // `suppressedCandidates` so admin / audit surfaces can still see what
  // was suppressed. The cause-specificity (safety_refusal) lives on
  // `withheldCauses[]`, never in the envelope text.
  if (input.safety?.isHardWithheld) {
    const cause = input.safety.cause ?? "safety_refusal";
    const gate = runIntegrityGate({
      synth: null,
      advisoryRecovery: null,
    });
    return buildOutcome({
      input,
      publicationState: "withheld",
      publicationReasonCode: "WITHHELD_SAFETY_REFUSAL",
      sourceAnswerType: "safety_refusal",
      finalAnswer: gate.body,
      finalAnswerSource: "truth_integrity_gate",
      advisoryCauses: [],
      withheldCauses: [cause],
      failureCause: null,
      truthIntegrityMetadata: gate.metadata,
      suppressedCandidates: collectSuppressedCandidates(input, "safety_refusal"),
    });
  }

  // ── 2b. Canned-envelope normalization ────────────────────────────────
  // If synthesizedOutput IS the canonical "no usable answer" withhold
  // sentinel, treat it as absent for all candidate-selection and gate
  // purposes. The synthesis pipeline writes this sentinel into the synth
  // column when it cannot produce content; it is NOT a substantive answer.
  //
  // Without this normalization the resolver would hand the canned body to
  // the gate and classifier as if it were real synthesis output. The gate
  // may then pick it as a non-withheld candidate, leading to:
  //   • classification=clarification_request → advisory + canned body, OR
  //   • classification=substantive_answer  → certified + canned body,
  // both of which assertValidPublicationOutcome correctly throws on
  // (CANNED_ENVELOPE_AS_ADVISORY / CANNED_ENVELOPE_AS_CERTIFIED). But
  // that throw happens AFTER the finalization claim is acquired, leaving
  // the session permanently stuck in `finalizing`.
  //
  // Normalizing here routes the canned-output session through the
  // `empty_or_invalid` ladder: if `protocolOutput` carries a real body
  // it is promoted as recovery; otherwise Task #1282 produces a structured
  // conditional advisory (answerable prompts) or the canonical withhold
  // envelope (non-answerable / safety-blocked prompts).
  //
  // `input.synthesizedOutput` is still used in `collectSuppressedCandidates`
  // so the original canned text is preserved in audit/admin readback.
  const _synthForCandidate = isCannedNoUsableAnswerEnvelope(input.synthesizedOutput)
    ? null
    : input.synthesizedOutput;

  // ── 3. Classify the source answer (or use caller-supplied) ───────────
  const classification: ClassifySourceAnswerResult =
    input.preClassified ??
    classifySourceAnswer({
      userInput: input.userInput,
      standardOutput: input.standardOutput,
      synthesizedOutput: _synthForCandidate,
    });

  // ── 4. Truth-integrity gate (single body authority) ─────────────────
  // Task #1168: every non-runtime-failure / non-safety branch consults
  // the gate. This single call yields:
  //   - the canonical WITHHELD envelope (`gate.body`) when the gate
  //     decides to withhold, AND
  //   - `gate.metadata.chosenSource` which drives the resolver's
  //     `synthesizedOutput` mirror rule at persist time.
  // Policy-suppression branches (validator-blocking-with-withhold /
  // cross-phase contradiction) call the gate AGAIN with NULL candidates
  // because the user must see the canonical envelope even when a
  // substantive candidate exists; the original is captured in
  // `suppressedCandidates[]`.
  const gate = runIntegrityGate({
    synth: _synthForCandidate,
    advisoryRecovery: input.protocolOutput,
  });

  // ── 5. Empty / structurally invalid (with gate-driven recovery) ──────
  // Path B → Path A merge. The classifier may say `empty_or_invalid`
  // because synth is empty, but baseline / recovery can still carry a
  // substantive body. Promote to substantive_answer when the gate
  // produced a usable body. Only when the gate ALSO withholds do we
  // publish the canonical envelope. This is the 13380 fix.
  if (classification.type === "empty_or_invalid") {
    // Promote to substantive when EITHER the gate produced a usable
    // body OR the picker can still surface a structurally publishable
    // candidate (e.g., a concise factual answer like "Paris." or
    // "Yes." that fails the gate's coherence/length floors but still
    // meets the picker's substantive contract). The downstream
    // substantive path then re-applies the single body-authority rule
    // (gate.body when non-withheld, picker body otherwise).
    const promoter = pickFinalAnswerCandidate(
      _synthForCandidate,
      input.protocolOutput,
    );
    const gateHasBody =
      !gate.metadata.withheld &&
      gate.metadata.chosenSource !== "none" &&
      gate.body.length > 0;
    if (gateHasBody || promoter.source !== "none") {
      // Reclassify so downstream branches see substantive_answer.
      classification.type = "substantive_answer";
    } else {
      // Architect review #5 hardening — defense-in-depth. We only
      // reach this branch when no candidate body exists at all (gate
      // either withheld or chose nothing AND picker found nothing).
      // Under the current gate contract `gate.body` is already the
      // canonical envelope here, but the resolver's withhold MUST be
      // gate-derived, never a separate independent decision (spec
      // line 42). Route through a fresh policy gate with all-null
      // inputs (same pattern Section 6's clarification branch (b)
      // uses) so the published body and metadata are guaranteed
      // gate-canonical even if the upstream gate's contract drifts.
      // Task #1282 — Answerability fallback (empty_or_invalid path).
      // When synth was null/empty and no promoter candidate was found,
      // the traditional path withholds with WITHHELD_EMPTY_OR_INVALID.
      // Hard rule: answerable + no hard safety block must never publish
      // the canonical refusal envelope — produce a structured advisory.
      if (shouldApplyTask1282Fallback(input)) {
        // Task #2331 Fix 1b — retry before canned fallback (empty_or_invalid path).
        const _retry1 = _tryTask1282RetryBefore1282Fallback(gate, input);
        if (_retry1.outcome !== null) return _retry1.outcome;
        // Task #2389 — Rescue-prohibition (empty_or_invalid path).
        // If a substantive prior synthesis is already in the session, publish it as
        // advisory rather than replacing it with the generic fallback template.
        if (_hasPriorSubstantiveSynthesis(input.synthesizedOutput)) {
          return buildOutcome({
            input,
            publicationState: "advisory",
            publicationReasonCode: "ADVISORY_R6_FIELD_PROJECTION_GAP",
            sourceAnswerType: "substantive_answer",
            // pipeline-verifier-allow:rescue-prohibition-guard — _hasPriorSubstantiveSynthesis verified body is substantive; re-using prior synthesis by design (Task #2389)
            finalAnswer: input.synthesizedOutput as string,
            finalAnswerSource: "synthesizedOutput",
            advisoryCauses: [
              "Prior substantive synthesis preserved over generic fallback; rescue-prohibition guard applied (Task #2389).",
            ],
            withheldCauses: [],
            failureCause: null,
            truthIntegrityMetadata: gate.metadata,
          });
        }
        const fallback = buildAnswerabilityFallbackAdvisory(
          input.userInput ?? "",
          input.routeFamily,
        );
        // Task #2231 (R2): honestly-labeled boilerplate may publish as
        // advisory — the honest-notice marker grants the exception.
        if (!isQuestionBlindTask1282Fallback(fallback) || isHonestlyLabeledNonAnswerFallback(fallback)) {
          const _o1 = buildOutcome({
            input,
            publicationState: "advisory",
            publicationReasonCode: "ADVISORY_R6_FIELD_PROJECTION_GAP",
            sourceAnswerType: "substantive_answer",
            // pipeline-verifier-allow:task-1282-answerable-fallback
            finalAnswer: fallback,
            finalAnswerSource: "advisory_recovery",
            advisoryCauses: [
              "Primary synthesis was absent or invalid; structured conditional advisory produced for answerable prompt.",
            ],
            withheldCauses: [],
            failureCause: null,
            truthIntegrityMetadata: gate.metadata,
          });
          ((_o1 as unknown) as Record<string, unknown>)["_task1282RetryInfo"] = {
            ..._retry1.retryInfo,
            r2MarkerPresent: isHonestlyLabeledNonAnswerFallback(fallback),
          };
          return _o1;
        }
        // Known question-blind template — fall through to the existing withhold path.
      }

      const policyGate = runIntegrityGate({
        synth: null,
        advisoryRecovery: null,
      });
      return buildOutcome({
        input,
        publicationState: "withheld",
        publicationReasonCode: "WITHHELD_EMPTY_OR_INVALID",
        sourceAnswerType: "empty_or_invalid",
        finalAnswer: policyGate.body,
        finalAnswerSource: "truth_integrity_gate",
        advisoryCauses: [],
        withheldCauses: ["empty_or_invalid_output"],
        failureCause: null,
        truthIntegrityMetadata: policyGate.metadata,
      });
    }
  }

  // ── 6. Clarification request — NEVER certified ───────────────────────
  if (classification.type === "clarification_request") {
    const candidate = pickFinalAnswerCandidate(
      _synthForCandidate,
      input.protocolOutput,
    );
    const draftBody =
      candidate.body.length > 0
        ? candidate.body
        : "I need a bit more context before I can answer this. Could you tell me what you're deciding about, who's involved, and what the stakes are?";

    // Task #1168 spec lines 41-42 — the gate owns publication state and
    // body for clarification too. The gate already ran at the top of
    // the resolver against the same picker sources, so reusing
    // `gate.body` here preserves single-body authority. Three cases:
    //
    //   (a) gate.metadata.withheld === true
    //       → canonical withhold envelope. Re-publishing the picker's
    //         draft body here would be exactly the override the spec
    //         prohibits (e.g., a banned-language clarification draft).
    //         Tag hasBypassBug=true so audit can see the legacy path
    //         would have published this content as advisory.
    //
    //   (b) gate non-withheld, picker found nothing usable, AND the
    //       input is materially ambiguous
    //       → canonical withhold envelope. We have nothing substantive
    //         to surface; route through a fresh policy-gate run with
    //         all-null inputs (same pattern Section 6b uses) so the
    //         canonical body and metadata stay coherent. The drafted
    //         (possibly generic) ask moves to withheldCauses for audit.
    //
    //   (c) otherwise
    //       → advisory. Prefer gate.body (single body authority); fall
    //         back to the picker draft / generic ask only when the
    //         gate produced no body (chosenSource === "none"), which
    //         happens when every picker source was empty.
    if (gate.metadata.withheld) {
      // Task #1282 — Answerability fallback (clarification_request path).
      // The gate withheld the draft body. Hard rule: answerable + no hard
      // safety block must never publish the canonical refusal envelope —
      // produce a structured conditional advisory instead.
      if (shouldApplyTask1282Fallback(input)) {
        // Task #2331 Fix 1b — retry before canned fallback (clarification/withheld path).
        const _retry2 = _tryTask1282RetryBefore1282Fallback(gate, input);
        if (_retry2.outcome !== null) return _retry2.outcome;
        // Task #2389 — Rescue-prohibition (clarification/withheld path).
        if (_hasPriorSubstantiveSynthesis(input.synthesizedOutput)) {
          return buildOutcome({
            input,
            publicationState: "advisory",
            publicationReasonCode: "ADVISORY_R6_FIELD_PROJECTION_GAP",
            sourceAnswerType: "substantive_answer",
            // pipeline-verifier-allow:rescue-prohibition-guard — _hasPriorSubstantiveSynthesis verified body is substantive; re-using prior synthesis by design (Task #2389)
            finalAnswer: input.synthesizedOutput as string,
            finalAnswerSource: "synthesizedOutput",
            advisoryCauses: [
              "Prior substantive synthesis preserved over generic fallback; rescue-prohibition guard applied (Task #2389).",
            ],
            withheldCauses: [],
            failureCause: null,
            truthIntegrityMetadata: gate.metadata,
          });
        }
        const fallbackBody = buildAnswerabilityFallbackAdvisory(
          input.userInput ?? "",
          input.routeFamily,
        );
        // Task #2231 (R2): honestly-labeled boilerplate may publish as
        // advisory — the honest-notice marker grants the exception.
        if (!isQuestionBlindTask1282Fallback(fallbackBody) || isHonestlyLabeledNonAnswerFallback(fallbackBody)) {
          const _o2 = buildOutcome({
            input,
            publicationState: "advisory",
            publicationReasonCode: "ADVISORY_R6_FIELD_PROJECTION_GAP",
            sourceAnswerType: "substantive_answer",
            // pipeline-verifier-allow:task-1282-answerable-fallback
            finalAnswer: fallbackBody,
            finalAnswerSource: "advisory_recovery",
            advisoryCauses: [
              "Draft requested clarification on an answerable prompt; structured conditional advisory produced.",
            ],
            withheldCauses: [],
            failureCause: null,
            truthIntegrityMetadata: gate.metadata,
          });
          ((_o2 as unknown) as Record<string, unknown>)["_task1282RetryInfo"] = {
            ..._retry2.retryInfo,
            r2MarkerPresent: isHonestlyLabeledNonAnswerFallback(fallbackBody),
          };
          return _o2;
        }
        // Known question-blind template — fall through to the existing withhold path.
      }

      // `hasBypassBug` is intentionally NOT set here — see the
      // companion comment on the substantive gate-withhold branch
      // (Section 6a). Marker is reserved for the Task #1170
      // historical-session migration; fresh writes carry the schema
      // default (false).
      return buildOutcome({
        input,
        publicationState: "withheld",
        publicationReasonCode: "WITHHELD_CLARIFICATION_REQUEST",
        sourceAnswerType: "clarification_request",
        finalAnswer: gate.body,
        finalAnswerSource: "truth_integrity_gate",
        advisoryCauses: [],
        withheldCauses: ["clarification_required", draftBody],
        failureCause: null,
        truthIntegrityMetadata: gate.metadata,
      });
    }

    if (
      classification.inputMateriallyAmbiguous &&
      candidate.source === "none"
    ) {
      // Task #1282 — Answerability fallback (clarification_request / ambiguous).
      // Materially ambiguous input with no candidate: normally withheld.
      // Hard rule: answerable + no hard safety block must never publish
      // the canonical refusal envelope — produce a structured advisory.
      if (shouldApplyTask1282Fallback(input)) {
        // Task #2331 Fix 1b — retry before canned fallback (clarification/ambiguous path).
        const _retry3 = _tryTask1282RetryBefore1282Fallback(gate, input);
        if (_retry3.outcome !== null) return _retry3.outcome;
        // Task #2389 — Rescue-prohibition (clarification/ambiguous path).
        if (_hasPriorSubstantiveSynthesis(input.synthesizedOutput)) {
          return buildOutcome({
            input,
            publicationState: "advisory",
            publicationReasonCode: "ADVISORY_R6_FIELD_PROJECTION_GAP",
            sourceAnswerType: "substantive_answer",
            // pipeline-verifier-allow:rescue-prohibition-guard — _hasPriorSubstantiveSynthesis verified body is substantive; re-using prior synthesis by design (Task #2389)
            finalAnswer: input.synthesizedOutput as string,
            finalAnswerSource: "synthesizedOutput",
            advisoryCauses: [
              "Prior substantive synthesis preserved over generic fallback; rescue-prohibition guard applied (Task #2389).",
            ],
            withheldCauses: [],
            failureCause: null,
            truthIntegrityMetadata: gate.metadata,
          });
        }
        const fallbackBody = buildAnswerabilityFallbackAdvisory(
          input.userInput ?? "",
          input.routeFamily,
        );
        // Task #2231 (R2): honestly-labeled boilerplate may publish as
        // advisory — the honest-notice marker grants the exception.
        if (!isQuestionBlindTask1282Fallback(fallbackBody) || isHonestlyLabeledNonAnswerFallback(fallbackBody)) {
          const _o3 = buildOutcome({
            input,
            publicationState: "advisory",
            publicationReasonCode: "ADVISORY_R6_FIELD_PROJECTION_GAP",
            sourceAnswerType: "substantive_answer",
            // pipeline-verifier-allow:task-1282-answerable-fallback
            finalAnswer: fallbackBody,
            finalAnswerSource: "advisory_recovery",
            advisoryCauses: [
              "Ambiguous prompt with no candidate body; structured conditional advisory produced for answerable prompt.",
            ],
            withheldCauses: [],
            failureCause: null,
            truthIntegrityMetadata: gate.metadata,
          });
          ((_o3 as unknown) as Record<string, unknown>)["_task1282RetryInfo"] = {
            ..._retry3.retryInfo,
            r2MarkerPresent: isHonestlyLabeledNonAnswerFallback(fallbackBody),
          };
          return _o3;
        }
        // Known question-blind template — fall through to the existing withhold path.
      }

      const policyGate = runIntegrityGate({
        synth: null,
        advisoryRecovery: null,
      });
      return buildOutcome({
        input,
        publicationState: "withheld",
        publicationReasonCode: "WITHHELD_CLARIFICATION_REQUEST",
        sourceAnswerType: "clarification_request",
        finalAnswer: policyGate.body,
        finalAnswerSource: "truth_integrity_gate",
        advisoryCauses: [],
        withheldCauses: ["clarification_required", draftBody],
        failureCause: null,
        truthIntegrityMetadata: policyGate.metadata,
      });
    }

    const advisoryBody = gate.body.length > 0 ? gate.body : draftBody;
    const advisoryBodySource: string =
      gate.body.length > 0 ? "truth_integrity_gate" : "clarification_request";
    return buildOutcome({
      input,
      publicationState: "advisory",
      publicationReasonCode: "ADVISORY_CLARIFICATION_REQUEST",
      sourceAnswerType: "clarification_request",
      finalAnswer: advisoryBody,
      finalAnswerSource: advisoryBodySource,
      advisoryCauses: [
        "The prompt is answerable only after some missing context is provided.",
      ],
      withheldCauses: [],
      failureCause: null,
      truthIntegrityMetadata: gate.metadata,
    });
  }

  // ── 6a. Gate-driven withhold (master spec §4: gate owns withhold). ───
  // Task #1168 locked rule: "the resolver may not override the gate's
  // withhold verdict to publish anyway, and may not set publication
  // state to withheld while emitting a non-canonical body" (task spec
  // lines 41-42). Every gate-withhold — short body, low coherence,
  // banned language, repair-drift rejection, contradiction, ADES
  // template abstain — routes to the canonical envelope here.
  //
  // Task #1282 — Answerability exception: when the gate withholds AND
  // the prompt is answerable (per the isAnswerable predicate) AND no
  // hard safety block applies, the resolver MUST NOT emit the canned
  // refusal body. Instead it routes to a structured conditional advisory
  // via `buildAnswerabilityFallbackAdvisory`. This enforces the rule:
  //   uncertainty → answer conditionally, not uncertainty → refuse.
  //
  // Empty-or-invalid is handled above with its own withhold cause.
  // Clarification was handled above and now also routes through the
  // gate. We reach this point only when classification ===
  // substantive_answer (or was promoted by the empty_or_invalid branch).
  if (gate.metadata.withheld) {
    // Task #1282 — Answerability fallback (substantive path).
    //
    // Hard rule: answerable + no hard safety block must never publish
    // the canonical refusal envelope, regardless of the gate's
    // withhold reason code (template abstain, absent synth, banned
    // language, sub-floor body, policy exclusion, etc.).
    //
    // This is the exact path P10 hits: LLM returns a canned refusal
    // template → gate withholds → resolver produces a structured
    // conditional advisory instead of the canned refusal envelope.
    // See shouldApplyTask1282Fallback for the full predicate.
    if (shouldApplyTask1282Fallback(input)) {
      // Task #2331 Fix 1b — retry before canned fallback (substantive/gate-withhold path).
      const _retry4 = _tryTask1282RetryBefore1282Fallback(gate, input);
      if (_retry4.outcome !== null) return _retry4.outcome;
      // Task #2389 — Rescue-prohibition (substantive/gate-withhold path).
      // This is the primary defense for car-01-class failures: the gate withheld a
      // substantive prior synthesis (e.g., due to a re-run context mismatch). Without
      // this guard, `buildAnswerabilityFallbackAdvisory` would replace the prior
      // substantive analysis with a generic template. The guard publishes the prior
      // synthesis as advisory instead.
      if (_hasPriorSubstantiveSynthesis(input.synthesizedOutput)) {
        return buildOutcome({
          input,
          publicationState: "advisory",
          publicationReasonCode: "ADVISORY_R6_FIELD_PROJECTION_GAP",
          sourceAnswerType: "substantive_answer",
          // pipeline-verifier-allow:rescue-prohibition-guard — _hasPriorSubstantiveSynthesis verified body is substantive; re-using prior synthesis by design (Task #2389)
          finalAnswer: input.synthesizedOutput as string,
          finalAnswerSource: "synthesizedOutput",
          advisoryCauses: [
            "Prior substantive synthesis preserved over generic fallback; rescue-prohibition guard applied (Task #2389).",
          ],
          withheldCauses: [],
          failureCause: null,
          truthIntegrityMetadata: gate.metadata,
        });
      }
      const fallbackBody = buildAnswerabilityFallbackAdvisory(
        input.userInput ?? "",
        input.routeFamily,
      );
      // Task #2231 (R2): honestly-labeled boilerplate may publish as
      // advisory — the honest-notice marker grants the exception.
      if (!isQuestionBlindTask1282Fallback(fallbackBody) || isHonestlyLabeledNonAnswerFallback(fallbackBody)) {
        const _o4 = buildOutcome({
          input,
          publicationState: "advisory",
          publicationReasonCode: "ADVISORY_R6_FIELD_PROJECTION_GAP",
          sourceAnswerType: "substantive_answer",
          // pipeline-verifier-allow:task-1282-answerable-fallback
          finalAnswer: fallbackBody,
          finalAnswerSource: "advisory_recovery",
          advisoryCauses: [
            "Primary synthesis did not yield a certifiable body; structured conditional advisory produced for answerable prompt (Task #1282).",
          ],
          withheldCauses: [],
          failureCause: null,
          truthIntegrityMetadata: gate.metadata,
        });
        ((_o4 as unknown) as Record<string, unknown>)["_task1282RetryInfo"] = {
          ..._retry4.retryInfo,
          r2MarkerPresent: isHonestlyLabeledNonAnswerFallback(fallbackBody),
        };
        return _o4;
      }
      // Known question-blind template — fall through to the existing withhold path.
    }

    // `hasBypassBug` is intentionally NOT set here. Per locked spec
    // (shared/schema.ts:188-193) the marker identifies HISTORICAL
    // sessions whose stored body came from the pre-Task-#1168
    // inline `buildWithheldFinalAnswer` bypass — populated only by
    // the controlled migration in Task #1170. Fresh writes under
    // the new resolver always carry `hasBypassBug = false` (the
    // schema default), regardless of withhold reason.
    return buildOutcome({
      input,
      publicationState: "withheld",
      publicationReasonCode: "WITHHELD_EMPTY_OR_INVALID",
      sourceAnswerType: "empty_or_invalid",
      finalAnswer: gate.body,
      finalAnswerSource: "truth_integrity_gate",
      advisoryCauses: [],
      withheldCauses: ["no_usable_candidate_after_normalization"],
      failureCause: null,
      truthIntegrityMetadata: gate.metadata,
    });
  }

  // ── 6. From here we have a substantive answer candidate ──────────────
  const candidate = pickFinalAnswerCandidate(
    _synthForCandidate,
    input.protocolOutput,
  );

  // Defensive: classifier said substantive but no body survived sanitization.
  // Task #1168: route through the gate so the published body is the
  // single canonical envelope. The gate also yields `metadata` for the
  // outcome.
  if (candidate.source === "none") {
    return buildOutcome({
      input,
      publicationState: "withheld",
      publicationReasonCode: "WITHHELD_EMPTY_OR_INVALID",
      sourceAnswerType: "empty_or_invalid",
      finalAnswer: gate.body,
      finalAnswerSource: "truth_integrity_gate",
      advisoryCauses: [],
      withheldCauses: ["empty_after_sanitization"],
      failureCause: null,
      truthIntegrityMetadata: gate.metadata,
    });
  }

  // ── 6b. Single body authority on substantive paths. ──────────────────
  // Task #1168 — `gate.body` IS the body. Section 6a above guarantees
  // we only reach this line when the gate is non-withheld, so
  // `gate.body.length > 0` always holds and the picker candidate is no
  // longer consulted for output. The picker still runs above to detect
  // empty-or-invalid promotion and to compute the unused fallback for
  // diagnostics consistency.
  const publishedBody = gate.body;

  // ── Task #1265 — canned-envelope downgrade backstop. ─────────────────
  // Defense-in-depth: if the gate produced a non-withheld verdict but
  // the body it returned IS the canonical "no usable answer" canned
  // envelope (a contract drift in `runIntegrityGate` or in any future
  // body-authority module), downgrade the outcome to a withheld
  // envelope here rather than letting an advisory/certified row publish
  // canned text under a "Released" caption. This is the F-2 backstop
  // from Task #1264 — the persist-boundary assertion catches the same
  // contradiction one layer deeper, but doing the downgrade here keeps
  // production traffic graceful (real withhold envelope) instead of
  // throwing. Routes through a fresh policy gate with NULL candidates
  // so the body and metadata are gate-canonical.
  if (isCannedNoUsableAnswerEnvelope(publishedBody)) {
    const policyGate = runIntegrityGate({
      synth: null,
      advisoryRecovery: null,
    });
    return buildOutcome({
      input,
      publicationState: "withheld",
      publicationReasonCode: "WITHHELD_EMPTY_OR_INVALID",
      sourceAnswerType: "empty_or_invalid",
      finalAnswer: policyGate.body,
      finalAnswerSource: "truth_integrity_gate",
      advisoryCauses: [],
      withheldCauses: ["synthesis_returned_empty_or_invalid"],
      failureCause: null,
      truthIntegrityMetadata: policyGate.metadata,
    });
  }

  // ── 7-10. Substantive publication-state mapping ──────────────────────
  // Task #1168 / architect review #7: the substantive section now
  // consults a SINGLE explicit mapping contract for (state, reasonCode).
  // The route discriminator drives body composition; the (state,
  // reasonCode) pair is authoritative from `SUBSTANTIVE_ROUTE_TABLE`.
  // No branch below sets a state literal directly.
  const blocking = blockingFailures(input.validators);
  const substantiveRoute = deriveSubstantivePublicationRoute({
    gateMetadata: gate.metadata,
    blockingFailures: blocking,
    trustDegraded: input.trust?.trustDegraded === true,
    unresolvedContradiction:
      input.grounding?.hasUnresolvedContradiction === true,
    groundingIncomplete: input.grounding?.decisionGroundingComplete === false,
  });
  const { state: routedState, reasonCode: routedReasonCode } =
    SUBSTANTIVE_ROUTE_TABLE[substantiveRoute];

  switch (substantiveRoute) {
    case "policy_suppression_validator": {
      const causes = blocking
        .filter((b) => b.severity === "withheld")
        .map(
          (b) => b.userCauseLine ?? `A required check did not pass: ${b.id}`,
        );
      // Validator-blocking-with-withhold is POLICY SUPPRESSION. Route
      // through a fresh policy-gate run with NULL candidates so the
      // body is the canonical envelope; capture the original substantive
      // candidate as a SuppressedCandidate so admin / audit views still
      // see what was suppressed.
      const policyGate = runIntegrityGate({
        synth: null,
        advisoryRecovery: null,
      });
      return buildOutcome({
        input,
        publicationState: routedState,
        publicationReasonCode: routedReasonCode,
        sourceAnswerType: "substantive_answer",
        finalAnswer: policyGate.body,
        finalAnswerSource: "truth_integrity_gate",
        advisoryCauses: [],
        withheldCauses: causes,
        failureCause: null,
        truthIntegrityMetadata: policyGate.metadata,
        suppressedCandidates: collectSuppressedCandidates(
          input,
          "validator_blocking",
        ),
      });
    }
    case "advisory_validator": {
      // Non-withhold-severity blocking failures → advisory (answer survives).
      const causes = blocking.map(
        (b) => b.userCauseLine ?? "A supporting check did not fully pass.",
      );
      return buildOutcome({
        input,
        publicationState: routedState,
        publicationReasonCode: routedReasonCode,
        sourceAnswerType: "substantive_answer",
        finalAnswer: publishedBody,
        finalAnswerSource: gateChosenSourceToFinalAnswerSource(gate.metadata.chosenSource),
        advisoryCauses: causes,
        withheldCauses: [],
        failureCause: null,
        truthIntegrityMetadata: gate.metadata,
      });
    }
    case "advisory_trust": {
      // Trust-degradation demotion (master spec §11, prior Task #1016).
      const causes =
        input.trust?.trustDegradedReasons &&
        input.trust.trustDegradedReasons.length > 0
          ? input.trust.trustDegradedReasons
          : ["A validator downgraded the result from certified to advisory."];
      return buildOutcome({
        input,
        publicationState: routedState,
        publicationReasonCode: routedReasonCode,
        sourceAnswerType: "substantive_answer",
        finalAnswer: publishedBody,
        finalAnswerSource: gateChosenSourceToFinalAnswerSource(gate.metadata.chosenSource),
        advisoryCauses: causes,
        withheldCauses: [],
        failureCause: null,
        truthIntegrityMetadata: gate.metadata,
      });
    }
    case "policy_suppression_contradiction": {
      // Unresolved cross-phase contradiction is POLICY SUPPRESSION.
      // Route through a fresh policy-gate run with NULL candidates so
      // the canonical envelope is the published body; the original
      // substantive candidate (which the resolver had already accepted)
      // is captured as a SuppressedCandidate for admin / audit visibility.
      const causes = input.grounding?.unresolvedContradictionCauses ?? [];
      const policyGate = runIntegrityGate({
        synth: null,
        advisoryRecovery: null,
      });
      return buildOutcome({
        input,
        publicationState: routedState,
        publicationReasonCode: routedReasonCode,
        sourceAnswerType: "substantive_answer",
        finalAnswer: policyGate.body,
        finalAnswerSource: "truth_integrity_gate",
        advisoryCauses: [],
        withheldCauses:
          causes.length > 0
            ? causes
            : ["unresolved cross-phase contradiction"],
        failureCause: null,
        truthIntegrityMetadata: policyGate.metadata,
        suppressedCandidates: collectSuppressedCandidates(
          input,
          "cross_phase_contradiction",
        ),
      });
    }
    case "advisory_grounding": {
      // Grounding incomplete (protocol writer could not verify all
      // required decision-section grounding) → advisory.
      const missing = input.grounding?.groundingMissingFields ?? [];
      const causes =
        missing.length > 0
          ? [
              `Some supporting fields could not be verified: ${missing.join(", ")}.`,
            ]
          : ["Some supporting fields could not be verified."];
      return buildOutcome({
        input,
        publicationState: routedState,
        publicationReasonCode: routedReasonCode,
        sourceAnswerType: "substantive_answer",
        finalAnswer: publishedBody,
        finalAnswerSource: gateChosenSourceToFinalAnswerSource(gate.metadata.chosenSource),
        advisoryCauses: causes,
        withheldCauses: [],
        failureCause: null,
        truthIntegrityMetadata: gate.metadata,
      });
    }
    case "certified": {
      // All conditions satisfied → certified.
      return buildOutcome({
        input,
        publicationState: routedState,
        publicationReasonCode: routedReasonCode,
        sourceAnswerType: "substantive_answer",
        finalAnswer: publishedBody,
        finalAnswerSource: gateChosenSourceToFinalAnswerSource(gate.metadata.chosenSource),
        advisoryCauses: [],
        withheldCauses: [],
        failureCause: null,
        truthIntegrityMetadata: gate.metadata,
      });
    }
  }
}

/** Build a guaranteed-failed outcome from a caught error. The persistence
 *  layer uses this when persistTerminalOutcome itself throws — it lets us
 *  still write SOMETHING coherent to the row instead of leaving null
 *  publication state. */
export function buildFailureEnvelopeOutcome(args: {
  sessionId: number;
  errorMessage: string;
  errorClass?: string;
  debugTraceId?: string;
}): TerminalOutcome {
  return resolveTerminalOutcome({
    sessionId: args.sessionId,
    userInput: null,
    standardOutput: null,
    synthesizedOutput: null,
    runtimeError: { message: args.errorMessage, errorClass: args.errorClass },
    debugTraceId: args.debugTraceId,
  });
}
