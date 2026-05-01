/**
 * phase-loop-error-classifier — Task #1226
 *
 * Two-class safety net for `runSessionToCompletionInner`'s phase loop.
 *
 * The phase loop in `phase-controller.ts` calls `advanceSession()` per phase.
 * Anything thrown from inside a phase handler (synth shape errors, candidate-
 * collection null derefs, route-specific guard failures, validation errors)
 * historically bubbled up uncaught and forced `finalStatus="failed"` even
 * though the underlying issue is a known route exception that the gate is
 * designed to convert into a canonical withhold envelope.
 *
 * This classifier distinguishes:
 *
 *   • "route" — known prompt/route exception thrown from inside the phase
 *     graph for the locked route. The caller converts these to a canonical
 *     withhold envelope via `writeCanonicalTerminalStatus({reason:"hard_withhold"})`.
 *
 *   • "infra" — true infrastructure failure (DB write failure, OOM, network
 *     outage to upstream integrations, process-level signal, etc.). The
 *     caller re-throws so the existing failed-status path runs, but enriches
 *     the failure with a structured admin-only `infraFailureClass` + stack
 *     so it remains debuggable and is not confused with a route exception.
 *
 * ── Classifier rule (conservative, allow-list of infra markers) ─────────
 *
 * The bias here is INTENTIONAL: we treat ambiguous errors as "route"
 * exceptions, NOT "infra". Reason: the goal of the safety net is to stop
 * masking gate-eligible errors as `RUNTIME_FAILURE`; over-classifying a
 * route exception as infra would just re-introduce the bug we are fixing.
 * Conversely, mis-classifying an infra failure as "route" produces a
 * canonical withhold instead of a stack-traced failure — degraded
 * observability but no user-facing wrongness, and the breadcrumb log
 * preserves the original error class + stack for admin diagnostics.
 *
 * An error is classified as "infra" only when at least one of these
 * explicit, narrow markers fires. Everything else falls through to "route".
 *
 *   1. Error class name matches a known infrastructure error class (DB
 *      driver, network stack, OOM, process signal, etc.).
 *   2. Error message contains a known infrastructure marker token (also
 *      checked on the error's `cause` chain so a wrapped error is not
 *      hidden by the outer wrapper class name).
 *   3. The error carries an explicit `infraFailureClass` tag (set by
 *      callers that already classified it themselves).
 *
 * If a future failure mode emerges that is genuinely infrastructure but
 * is being mis-classified as route, the fix is to add a narrow marker to
 * `INFRA_CLASS_NAMES` or `INFRA_MESSAGE_PATTERNS` here — not to broaden
 * the rule. The list is intentionally explicit so the bias is visible.
 */

export type PhaseLoopErrorClass = "route" | "infra";

const INFRA_CLASS_NAMES: readonly string[] = [
  // postgres / pg / pg-pool driver classes
  "DatabaseError",
  "PostgresError",
  "ConnectionError",
  "PoolError",
  "QueryError",
  "DrizzleQueryError",
  // network / socket
  "NetworkError",
  "SocketError",
  "FetchError",
  "AbortError",
  "TimeoutError",
  // node-level / process
  "RangeError", // RangeError most commonly fires on stack overflow / V8 limit
  "SystemError",
  "OOMError",
  // explicit author-tagged infra
  "InfrastructureError",
  "InfraFailure",
];

const INFRA_MESSAGE_PATTERNS: readonly RegExp[] = [
  /\bECONNREFUSED\b/i,
  /\bECONNRESET\b/i,
  /\bENOMEM\b/i,
  /\bENETUNREACH\b/i,
  /\bETIMEDOUT\b/i,
  /\bEPIPE\b/i,
  /\bENOTFOUND\b/i,
  /\bEHOSTUNREACH\b/i,
  /\bout of memory\b/i,
  /\bheap out of memory\b/i,
  /\bmaximum call stack size exceeded\b/i,
  /\bdatabase (?:connection|pool) (?:closed|exhausted|terminated)\b/i,
  /\bconnection (?:refused|reset|terminated|closed unexpectedly)\b/i,
  /\bsocket hang up\b/i,
  /\bremaining connection slots\b/i,
];

/**
 * Walk the `cause` chain of an Error so we don't get fooled by a generic
 * outer wrapper class hiding a real DB driver error inside.
 */
function* walkCauseChain(err: unknown): Generator<unknown> {
  let cur: unknown = err;
  let depth = 0;
  while (cur && depth < 8) {
    yield cur;
    if (cur instanceof Error && (cur as Error & { cause?: unknown }).cause) {
      cur = (cur as Error & { cause?: unknown }).cause;
      depth++;
    } else {
      break;
    }
  }
}

function getErrorName(e: unknown): string | null {
  if (e instanceof Error) return e.name || e.constructor?.name || null;
  if (typeof e === "object" && e !== null) {
    const n = (e as { name?: unknown }).name;
    if (typeof n === "string") return n;
  }
  return null;
}

function getErrorMessage(e: unknown): string {
  if (e instanceof Error) return e.message ?? "";
  if (typeof e === "string") return e;
  if (typeof e === "object" && e !== null) {
    const m = (e as { message?: unknown }).message;
    if (typeof m === "string") return m;
  }
  try { return String(e); } catch { return ""; }
}

function getInfraFailureTag(e: unknown): string | null {
  if (typeof e !== "object" || e === null) return null;
  const t = (e as { infraFailureClass?: unknown }).infraFailureClass;
  return typeof t === "string" ? t : null;
}

export interface PhaseLoopErrorClassification {
  class: PhaseLoopErrorClass;
  // The marker that triggered the classification (admin-only diagnostic).
  // For "route" this is "default_no_infra_marker_matched".
  matchedMarker: string;
  // Compact human-readable summary suitable for the admin breadcrumb.
  errorClassName: string;
  errorMessage: string;
}

export function classifyPhaseLoopError(err: unknown): PhaseLoopErrorClassification {
  const className = getErrorName(err) ?? "Unknown";
  const message = getErrorMessage(err);

  // Rule 3: explicit author tag wins over name/message inference.
  for (const node of walkCauseChain(err)) {
    const tag = getInfraFailureTag(node);
    if (tag) {
      return {
        class: "infra",
        matchedMarker: `explicit_infraFailureClass=${tag}`,
        errorClassName: className,
        errorMessage: message,
      };
    }
  }

  // Rule 1: error class name on any link of the cause chain matches an
  // infra class.
  for (const node of walkCauseChain(err)) {
    const name = getErrorName(node);
    if (name && INFRA_CLASS_NAMES.includes(name)) {
      return {
        class: "infra",
        matchedMarker: `infra_class_name=${name}`,
        errorClassName: className,
        errorMessage: message,
      };
    }
  }

  // Rule 2: error message pattern on any link of the cause chain matches
  // an infra marker.
  for (const node of walkCauseChain(err)) {
    const msg = getErrorMessage(node);
    if (!msg) continue;
    for (const pat of INFRA_MESSAGE_PATTERNS) {
      if (pat.test(msg)) {
        return {
          class: "infra",
          matchedMarker: `infra_message_pattern=${pat.source}`,
          errorClassName: className,
          errorMessage: message,
        };
      }
    }
  }

  return {
    class: "route",
    matchedMarker: "default_no_infra_marker_matched",
    errorClassName: className,
    errorMessage: message,
  };
}

/**
 * Re-throwable error wrapper that enriches an infra-class error with a
 * structured `infraFailureClass` tag and the original stack so downstream
 * failure handlers (resolver runtime-error short-circuit, admin readbacks)
 * can attribute it correctly.
 *
 * The original error is preserved on `cause` so `walkCauseChain` keeps
 * working if this wrapper is re-classified later.
 */
export class EnrichedInfraFailure extends Error {
  readonly infraFailureClass: string;
  readonly originalStack: string | null;
  readonly originalErrorClassName: string;
  constructor(
    classification: PhaseLoopErrorClassification,
    original: unknown,
    contextHint: string,
  ) {
    const baseMsg = classification.errorMessage || "infrastructure_failure";
    super(`[INFRA-FAILURE] ${contextHint}: ${classification.errorClassName} — ${baseMsg}`);
    this.name = "EnrichedInfraFailure";
    this.infraFailureClass = classification.matchedMarker;
    this.originalErrorClassName = classification.errorClassName;
    this.originalStack = original instanceof Error ? (original.stack ?? null) : null;
    if (original !== undefined) {
      (this as Error & { cause?: unknown }).cause = original;
    }
  }
}
