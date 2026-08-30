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
 * new error into the route bucket, throw it with one of the approved
 * structured `routeFailureClass` tags — never infer route semantics from an
 * exception name or message.
 *
 * Only one rule promotes an error to "route":
 *
 *   1. The error carries an approved explicit `routeFailureClass` tag (set
 *      by a structured validator).
 *
 * Every other error is classified "infra".
 *
 * The `infraFailureClass` explicit tag (rule 3 of the legacy classifier)
 * is still honored for the infra branch — see `getInfraFailureTag`.
 */

export type PhaseLoopErrorClass = "route" | "infra";

const STRUCTURED_VALIDATOR_ROUTE_FAILURES = new Set([
  "COMPOSITION_INTEGRITY_FAILURE",
  "REQUIRED_PHASE_CONTRACT_VALIDATION",
]);

/** A required phase failed its semantic contract, not the runtime itself. */
export class RequiredPhaseContractValidationError extends Error {
  readonly routeFailureClass = "REQUIRED_PHASE_CONTRACT_VALIDATION" as const;
  readonly secondaryCauses: import("@shared/failure-authority").FailureAuthoritySecondaryCause[] = [];

  constructor(
    readonly phaseId: string,
    readonly semanticVerdict: string,
    readonly reason: string,
    readonly issues: import("./phase-applicability-contract").CognitiveContractIssue[] = [],
  ) {
    super(`Required phase ${phaseId} failed semantic contract: ${semanticVerdict}; ${reason}`);
    this.name = "RequiredPhaseContractValidationError";
  }

  addSecondaryCause(
    cause: import("@shared/failure-authority").FailureAuthoritySecondaryCause,
  ): void {
    this.secondaryCauses.push(cause);
  }
}

/**
 * Cause-chain-aware discriminator used by the parallel scheduler. A generic
 * wrapper must not hide the one failure that requires prompt sibling unwind.
 */
export function isRequiredPhaseContractValidationError(
  err: unknown,
): err is RequiredPhaseContractValidationError {
  for (const node of walkCauseChain(err)) {
    if (
      node instanceof RequiredPhaseContractValidationError ||
      (
        typeof node === "object" &&
        node !== null &&
        (node as { routeFailureClass?: unknown }).routeFailureClass ===
          "REQUIRED_PHASE_CONTRACT_VALIDATION"
      )
    ) {
      return true;
    }
  }
  return false;
}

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
    if (tag && STRUCTURED_VALIDATOR_ROUTE_FAILURES.has(tag)) {
      return {
        class: "route",
        matchedMarker: `explicit_routeFailureClass=${tag}`,
        errorClassName: className,
        errorMessage: message,
      };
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
  readonly phaseLoopSafetyNetHandled: boolean;
  readonly safetyNetOutcome: unknown;
  constructor(
    classification: PhaseLoopErrorClassification,
    original: unknown,
    contextHint: string,
    safetyNetOutcome?: unknown,
  ) {
    const baseMsg = classification.errorMessage || "infrastructure_failure";
    super(`[INFRA-FAILURE] ${contextHint}: ${classification.errorClassName} — ${baseMsg}`);
    this.name = "EnrichedInfraFailure";
    this.infraFailureClass = classification.matchedMarker;
    this.originalErrorClassName = classification.errorClassName;
    this.originalStack = original instanceof Error ? (original.stack ?? null) : null;
    this.phaseLoopSafetyNetHandled = safetyNetOutcome !== undefined;
    this.safetyNetOutcome = safetyNetOutcome;
    if (original !== undefined) {
      (this as Error & { cause?: unknown }).cause = original;
    }
  }
}

export function getHandledPhaseLoopSafetyNetOutcome(error: unknown): unknown | null {
  if (
    error instanceof EnrichedInfraFailure &&
    error.phaseLoopSafetyNetHandled &&
    error.safetyNetOutcome
  ) {
    return error.safetyNetOutcome;
  }
  return null;
}

/**
 * Route-boundary single-invocation guard. An inner controller safety net may
 * attach its completed outcome to an enriched infrastructure error; the outer
 * HTTP boundary must reuse that outcome instead of running terminal handling a
 * second time.
 */
export async function resolvePhaseLoopSafetyNetOnce<T>(
  error: unknown,
  invokeSafetyNet: () => Promise<T>,
): Promise<T> {
  const handled = getHandledPhaseLoopSafetyNetOutcome(error);
  return handled !== null ? handled as T : invokeSafetyNet();
}
