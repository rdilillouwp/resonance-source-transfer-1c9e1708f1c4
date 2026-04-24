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
  buildWithheldFinalAnswer,
  FAILURE_ENVELOPE_FINAL_ANSWER,
  publicationStateToValidationResult,
  type ConfidencePosture,
  type SourceAnswerType,
  type TerminalOutcome,
  type TerminalOutcomePublicationState,
  type TerminalOutcomeReasonCode,
} from "@shared/terminal-outcome";
import { TERMINAL_OUTCOME_BANNERS } from "@shared/terminal-outcome";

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
  trust?: TrustSignals;
  grounding?: GroundingSignals;
  phase?: PhaseInfo;

  integrityScore?: number | null;
  proofHash?: string | null;
  /** Caller-supplied trace id; if omitted the resolver generates one. */
  debugTraceId?: string;
  /** Override clock for tests. */
  nowIso?: string;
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
  std: string | null | undefined,
  synth: string | null | undefined,
  protocol: string | null | undefined,
): { body: string; source: "synthesizedOutput" | "protocolOutput" | "standardOutput" | "none" } {
  // Master spec §4: certified requires a non-empty substantive answer.
  // Any non-empty sanitized body counts as a valid candidate — there is
  // no minimum length gate. Concise factual answers ("Paris.", "Yes.")
  // are valid substantive outputs and must not be routed to withheld.
  const s = sanitizePublicOutput(synth);
  if (s.length > 0) return { body: s, source: "synthesizedOutput" };
  const p = sanitizePublicOutput(protocol);
  if (p.length > 0) return { body: p, source: "protocolOutput" };
  const baseline = sanitizePublicOutput(std);
  if (baseline.length > 0) return { body: baseline, source: "standardOutput" };
  return { body: "", source: "none" };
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
  };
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
    });
  }

  // ── 2. Hard safety block ─────────────────────────────────────────────
  if (input.safety?.isHardWithheld) {
    const cause = input.safety.cause ?? "safety_refusal";
    const userLine =
      input.safety.userCauseLine ??
      "the question crossed a safety boundary we don't release answers on";
    const finalAnswer = buildWithheldFinalAnswer({
      why: userLine,
      whatWouldBeNeeded:
        "a question that does not require crossing the safety boundary, or additional context that resolves the safety concern",
    });
    return buildOutcome({
      input,
      publicationState: "withheld",
      publicationReasonCode: "WITHHELD_SAFETY_REFUSAL",
      sourceAnswerType: "safety_refusal",
      finalAnswer,
      finalAnswerSource: "withhold_envelope",
      advisoryCauses: [],
      withheldCauses: [cause],
      failureCause: null,
    });
  }

  // ── 3. Classify the source answer (or use caller-supplied) ───────────
  const classification: ClassifySourceAnswerResult =
    input.preClassified ??
    classifySourceAnswer({
      userInput: input.userInput,
      standardOutput: input.standardOutput,
      synthesizedOutput: input.synthesizedOutput,
    });

  // ── 4. Empty / structurally invalid ──────────────────────────────────
  if (classification.type === "empty_or_invalid") {
    const finalAnswer = buildWithheldFinalAnswer({
      why: "the run did not produce a usable answer body",
      whatWouldBeNeeded:
        "a successful re-run, or additional context that lets the analysis ground its answer",
    });
    return buildOutcome({
      input,
      publicationState: "withheld",
      publicationReasonCode: "WITHHELD_EMPTY_OR_INVALID",
      sourceAnswerType: "empty_or_invalid",
      finalAnswer,
      finalAnswerSource: "withhold_envelope",
      advisoryCauses: [],
      withheldCauses: ["empty_or_invalid_output"],
      failureCause: null,
    });
  }

  // ── 5. Clarification request — NEVER certified ───────────────────────
  if (classification.type === "clarification_request") {
    // Prefer the model's drafted clarification text as the user-visible
    // answer; fall back to a generic ask.
    const candidate = pickFinalAnswerCandidate(
      input.standardOutput,
      input.synthesizedOutput,
      input.protocolOutput,
    );
    const clarificationBody =
      candidate.body.length > 0
        ? candidate.body
        : "I need a bit more context before I can answer this. Could you tell me what you're deciding about, who's involved, and what the stakes are?";
    // Severity: if the input is materially ambiguous AND no draft body
    // exists, route to withheld (we have nothing useful to share). Else
    // advisory — surface the clarification text as guidance.
    const severity: TerminalOutcomePublicationState =
      classification.inputMateriallyAmbiguous && candidate.source === "none"
        ? "withheld"
        : "advisory";
    if (severity === "withheld") {
      return buildOutcome({
        input,
        publicationState: "withheld",
        publicationReasonCode: "WITHHELD_CLARIFICATION_REQUEST",
        sourceAnswerType: "clarification_request",
        finalAnswer: clarificationBody,
        finalAnswerSource: "clarification_request",
        advisoryCauses: [],
        withheldCauses: ["clarification_required"],
        failureCause: null,
      });
    }
    return buildOutcome({
      input,
      publicationState: "advisory",
      publicationReasonCode: "ADVISORY_CLARIFICATION_REQUEST",
      sourceAnswerType: "clarification_request",
      finalAnswer: clarificationBody,
      finalAnswerSource: "clarification_request",
      advisoryCauses: [
        "The prompt is answerable only after some missing context is provided.",
      ],
      withheldCauses: [],
      failureCause: null,
    });
  }

  // ── 6. From here we have a substantive answer candidate ──────────────
  const candidate = pickFinalAnswerCandidate(
    input.standardOutput,
    input.synthesizedOutput,
    input.protocolOutput,
  );

  // Defensive: classifier said substantive but no body survived sanitization.
  // Treat as empty/invalid rather than fabricate.
  if (candidate.source === "none") {
    const finalAnswer = buildWithheldFinalAnswer({
      why: "the analysis did not produce content fit for release",
      whatWouldBeNeeded: "a successful re-run with the same prompt",
    });
    return buildOutcome({
      input,
      publicationState: "withheld",
      publicationReasonCode: "WITHHELD_EMPTY_OR_INVALID",
      sourceAnswerType: "empty_or_invalid",
      finalAnswer,
      finalAnswerSource: "withhold_envelope",
      advisoryCauses: [],
      withheldCauses: ["empty_after_sanitization"],
      failureCause: null,
    });
  }

  // ── 7. Blocking validator failures ───────────────────────────────────
  const blocking = blockingFailures(input.validators);
  if (blocking.length > 0) {
    if (hasWithholdSeverity(blocking)) {
      const causes = blocking
        .filter((b) => b.severity === "withheld")
        .map((b) => b.userCauseLine ?? `A required check did not pass: ${b.id}`);
      const finalAnswer = buildWithheldFinalAnswer({
        why:
          causes[0] ??
          "a required validation step did not pass and the answer cannot be released safely",
        whatWouldBeNeeded:
          "the underlying check needs to clear, or the prompt needs additional context that lets the check resolve",
        whatICanSaySafely: candidate.body.slice(0, 240),
      });
      return buildOutcome({
        input,
        publicationState: "withheld",
        publicationReasonCode: "WITHHELD_VALIDATOR_BLOCKING",
        sourceAnswerType: "substantive_answer",
        finalAnswer,
        finalAnswerSource: "withhold_envelope",
        advisoryCauses: [],
        withheldCauses: causes,
        failureCause: null,
      });
    }
    // Non-withhold-severity failures → advisory (answer survives).
    const causes = blocking.map(
      (b) => b.userCauseLine ?? "A supporting check did not fully pass.",
    );
    return buildOutcome({
      input,
      publicationState: "advisory",
      publicationReasonCode: "ADVISORY_VALIDATOR_DOWNGRADED",
      sourceAnswerType: "substantive_answer",
      finalAnswer: candidate.body,
      finalAnswerSource: candidate.source,
      advisoryCauses: causes,
      withheldCauses: [],
      failureCause: null,
    });
  }

  // ── 8. Trust-degradation demotion (master spec §11, prior Task #1016) ─
  if (input.trust?.trustDegraded === true) {
    const causes =
      input.trust.trustDegradedReasons && input.trust.trustDegradedReasons.length > 0
        ? input.trust.trustDegradedReasons
        : ["A validator downgraded the result from certified to advisory."];
    return buildOutcome({
      input,
      publicationState: "advisory",
      publicationReasonCode: "ADVISORY_TRUST_DEGRADED",
      sourceAnswerType: "substantive_answer",
      finalAnswer: candidate.body,
      finalAnswerSource: candidate.source,
      advisoryCauses: causes,
      withheldCauses: [],
      failureCause: null,
    });
  }

  // ── 8b. Unresolved cross-phase contradiction → withheld ───────────────
  // Hard certified-path criterion (master spec §4): the resolver must
  // route to WITHHELD_CROSS_PHASE_CONTRADICTION whenever the upstream
  // signal flags an unresolved contradiction. This branch sits AHEAD of
  // the partial-grounding (advisory) and certified branches because
  // a contradiction is fatal to certification — never demoted.
  if (input.grounding?.hasUnresolvedContradiction === true) {
    const causes = input.grounding.unresolvedContradictionCauses ?? [];
    const userCauseLine =
      causes.length > 0
        ? `the analysis surfaced contradictions that were not resolved (${causes.join("; ")})`
        : "the analysis surfaced contradictions that were not resolved";
    const finalAnswer = buildWithheldFinalAnswer({
      why: userCauseLine,
      whatWouldBeNeeded:
        "additional context that resolves the contradiction, or a re-run after the conflicting evidence is reconciled",
    });
    return buildOutcome({
      input,
      publicationState: "withheld",
      publicationReasonCode: "WITHHELD_CROSS_PHASE_CONTRADICTION",
      sourceAnswerType: "substantive_answer",
      finalAnswer,
      finalAnswerSource: "withhold_envelope",
      advisoryCauses: [],
      withheldCauses:
        causes.length > 0 ? causes : ["unresolved cross-phase contradiction"],
      failureCause: null,
    });
  }

  // ── 9. Grounding incomplete (protocol writer could not verify all
  //      required decision-section grounding) → advisory ────────────────
  if (input.grounding?.decisionGroundingComplete === false) {
    const missing = input.grounding.groundingMissingFields ?? [];
    const causes =
      missing.length > 0
        ? [`Some supporting fields could not be verified: ${missing.join(", ")}.`]
        : ["Some supporting fields could not be verified."];
    return buildOutcome({
      input,
      publicationState: "advisory",
      publicationReasonCode: "ADVISORY_PARTIAL_GROUNDING",
      sourceAnswerType: "substantive_answer",
      finalAnswer: candidate.body,
      finalAnswerSource: candidate.source,
      advisoryCauses: causes,
      withheldCauses: [],
      failureCause: null,
    });
  }

  // ── 10. All conditions satisfied → certified ─────────────────────────
  return buildOutcome({
    input,
    publicationState: "certified",
    publicationReasonCode: "CERTIFIED",
    sourceAnswerType: "substantive_answer",
    finalAnswer: candidate.body,
    finalAnswerSource: candidate.source,
    advisoryCauses: [],
    withheldCauses: [],
    failureCause: null,
  });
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
