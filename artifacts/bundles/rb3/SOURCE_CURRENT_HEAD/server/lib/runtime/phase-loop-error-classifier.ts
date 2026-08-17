/**
 * phase-loop-error-classifier — Task #1226
 *
 * Two-class safety net for `runSessionToCompletionInner`'s phase loop.
 *
 * The phase loop in `phase-controller.ts` calls `advanceSession()` per phase.
 * Anything thrown from inside a phase handler (synth shape errors, candidate-
 * collection null derefs, route-specific guard failures, validation errors)
 * historically bubbled up uncaught and forced `finalStatus="failed"` even
 * though some of those failures are *known route exceptions* that the gate
 * is designed to convert into a canonical withhold envelope.
 *
 * This classifier distinguishes:
 *
 *   • "route" — a KNOWN prompt/route exception thrown from inside the phase
 *     graph for the locked route. Only errors whose class name or message
 *     matches the explicit allow-list below qualify. The caller converts
 *     these to a canonical withhold envelope via
 *     `writeCanonicalTerminalStatus({reason:"hard_withhold"})`.
 *
 *   • "infra" — everything else, including ambiguous and unknown errors.
 *     The caller persists `adaptiveIntelligence.infraFailure` admin-only
 *     diagnostic metadata and writes `finalStatus="failed"` so the failure
 *     is debuggable and is NOT silently absorbed into a withhold envelope.
 *
 * ── Classifier rule (conservative, allow-list of ROUTE markers) ─────────
 *
 * The bias here is INTENTIONAL and inverted from a naive "default to
 * route" heuristic. The reasoning:
 *
 *   • Mis-classifying a real infra failure as "route" silently produces a
 *     canonical withhold envelope, masking a genuine infrastructure
 *     incident (DB outage, OOM, upstream timeout). That is a serious
 *     observability + correctness regression because the user gets a
 *     polished "we're withholding" surface for what is actually a server
 *     bug.
 *
 *   • Mis-classifying a known route exception as "infra" produces a
 *     debuggable `finalStatus="failed"` with full stack + attribution
 *     persisted under `adaptiveIntelligence.infraFailure`. Degraded UX
 *     for the user (they see "failed" instead of a withhold), but admins
 *     have everything they need to fix it.
 *
 * The route allow-list below is therefore deliberately narrow. To opt a
 * new error into the route bucket, add it to `ROUTE_CLASS_NAMES` or
 * `ROUTE_MESSAGE_PATTERNS` here — never broaden the rule by removing
 * markers from the infra default.
 *
 * Three matching rules (any one promotes to "route"):
 *
 *   1. Error class name matches a known route exception class anywhere on
 *      the cause chain.
 *   2. Error message matches a known route-exception marker anywhere on
 *      the cause chain.
 *   3. The error carries an explicit `routeFailureClass` tag (set by
 *      callers that already classified it themselves).
 *
 * If neither rule fires the error is classified "infra".
 *
 * The `infraFailureClass` explicit tag (rule 3 of the legacy classifier)
 * is still honored for the infra branch — see `getInfraFailureTag`.
 */

export type PhaseLoopErrorClass = "route" | "infra";

/**
 * Allow-list of error class names that are KNOWN to originate inside the
 * phase graph as route exceptions. These map to a canonical hard_withhold
 * envelope. Keep this list narrow and explicit; the bias is to fall
 * through to "infra".
 */
const ROUTE_CLASS_NAMES: readonly string[] = [
  // Decision/recovery validation thrown from decision-ethics + downstream
  // recovery-stage handlers when the candidate set fails the route's
  // validation rules. This is a route exception — the gate is designed
  // to convert it into hard_withhold.
  "DecisionRecoveryValidationError",
  // Phase handoff: a downstream phase declared a required input that the
  // upstream phase didn't produce. Route-shaped; gate converts to withhold.
  "PhaseHandoffPackError",
  // Terminal truth snapshot detected a forbidden state in the chosen
  // candidate. Route-shaped; gate converts to withhold.
  "ForbiddenStateError",
  // Pipeline-invariant violation that was thrown after candidate shaping —
  // the canonical layer's own contract assertion. Route-shaped.
  "PipelineInvariantViolationError",
  // Protocol leakage / instruction echo detected in candidate text.
  "ProtocolLeakageError",
  // Validation suite contract failure (e.g. attempted mutation of a
  // locked suite). Route-shaped because it is bounded by the prompt set.
  "SuiteImmutabilityError",
];

/**
 * Allow-list of message-pattern markers that identify route exceptions
 * regardless of the outer Error class. Used so a generic Error wrapped
 * around a known route fault is still routed to the withhold envelope.
 */
const ROUTE_MESSAGE_PATTERNS: readonly RegExp[] = [
  // Candidate-set failures from synthesis / decision phases.
  /\bsynthesis (?:returned|produced) (?:undefined|null|empty)\b/i,
  /\bcandidate selection returned \[\]/i,
  /\bno (?:viable|valid) candidate(?:s)?\b/i,
  /\bcandidate set is empty\b/i,
  // Hard-withhold signaling from inside the route.
  /\bhard.?withhold\b/i,
  /\bwithhold(?:ing)? (?:reason|envelope)\b/i,
  // Truth-integrity / forbidden-state route exceptions.
  /\bforbidden state\b/i,
  /\btruth integrity (?:violation|breach)\b/i,
  /\bMIN_SIGNAL_MATCH_COUNT\b/, // route-locked invariant
  // Decision-ethics narrow guard markers (Task #1226 Fix #1).
  /\bdecision-ethics (?:guard|null|missing)\b/i,
];

function isString(v: unknown): v is string {
  return typeof v === "string";
}

/**
 * Walk the `cause` chain of an Error so we don't get fooled by a generic
 * outer wrapper class hiding a real route or infra error inside.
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
  try {
    return String(e);
  } catch (err: unknown) {
    console.warn('[PHASE-LOOP-ERROR-CLASSIFIER] operation failed (non-fatal):', err instanceof Error ? err.message : String(err));
    return "";
  }
}

function getRouteFailureTag(e: unknown): string | null {
  if (typeof e !== "object" || e === null) return null;
  const t = (e as { routeFailureClass?: unknown }).routeFailureClass;
  return isString(t) ? t : null;
}

function getInfraFailureTag(e: unknown): string | null {
  if (typeof e !== "object" || e === null) return null;
  const t = (e as { infraFailureClass?: unknown }).infraFailureClass;
  return isString(t) ? t : null;
}

export interface PhaseLoopErrorClassification {
  class: PhaseLoopErrorClass;
  /** Diagnostic marker that triggered the classification (admin-only). */
  matchedMarker: string;
  errorClassName: string;
  errorMessage: string;
}

export function classifyPhaseLoopError(err: unknown): PhaseLoopErrorClassification {
  const className = getErrorName(err) ?? "Unknown";
  const message = getErrorMessage(err);

  // Rule 0: explicit infra tag dominates everything else (callers that
  // already pre-classified an error as infra get to stay infra even if
  // a route allow-list pattern would otherwise have matched).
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

  // Rule 1: explicit route tag.
  for (const node of walkCauseChain(err)) {
    const tag = getRouteFailureTag(node);
    if (tag) {
      return {
        class: "route",
        matchedMarker: `explicit_routeFailureClass=${tag}`,
        errorClassName: className,
        errorMessage: message,
      };
    }
  }

  // Rule 2: error class name on any link of the cause chain matches a
  // known route exception class.
  for (const node of walkCauseChain(err)) {
    const name = getErrorName(node);
    if (name && ROUTE_CLASS_NAMES.includes(name)) {
      return {
        class: "route",
        matchedMarker: `route_class_name=${name}`,
        errorClassName: className,
        errorMessage: message,
      };
    }
  }

  // Rule 3: error message pattern on any link of the cause chain matches
  // a known route-exception marker.
  for (const node of walkCauseChain(err)) {
    const msg = getErrorMessage(node);
    if (!msg) continue;
    for (const pat of ROUTE_MESSAGE_PATTERNS) {
      if (pat.test(msg)) {
        return {
          class: "route",
          matchedMarker: `route_message_pattern=${pat.source}`,
          errorClassName: className,
          errorMessage: message,
        };
      }
    }
  }

  // Default: infra. The bias is intentional — see file header.
  return {
    class: "infra",
    matchedMarker: "default_no_route_marker_matched",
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
