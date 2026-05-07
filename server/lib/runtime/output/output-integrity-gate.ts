// ═══════════════════════════════════════════════════════════════════════════
// OUTPUT INTEGRITY GATE — Task #1358
//
// Enforces the BREACH_OUTPUT_COLLAPSE invariant before publication:
//   • For any non-withheld session, the synthesized output must not be a
//     collapsed stub. A collapsed stub is defined as:
//       (a) Empty or null output, OR
//       (b) Output shorter than ABSOLUTE_MIN_CHARS (750), OR
//       (c) Output shorter than RELATIVE_MIN_RATIO (40%) of baseline length
//           when baseline exceeds BASELINE_SUBSTANTIVE_THRESHOLD (3,000 chars).
//
// The gate is bypassed (passes silently) when:
//   • publicationState is "withheld" or "failed" (the session already has
//     a recorded blocking reason — no output was expected).
//   • synthesisStatus is "skipped_with_reason" (synthesis was intentionally
//     skipped for a recorded reason — output may be absent).
//
// On breach the gate does NOT throw. It returns a structured result with
// breach=true and breachType=BREACH_OUTPUT_COLLAPSE so the caller can
// decide whether to route to synthesis recovery or record the breach and
// proceed to withheld/failed termination.
//
// Pure module — no DB, no I/O. Safe to import from any server module.
// ═══════════════════════════════════════════════════════════════════════════

export const ABSOLUTE_MIN_CHARS = 750;
export const BASELINE_SUBSTANTIVE_THRESHOLD = 3_000;
export const RELATIVE_MIN_RATIO = 0.4;

export type OutputIntegrityBreachType = "BREACH_OUTPUT_COLLAPSE";

export interface OutputIntegrityGateInput {
  sessionId: number;
  synthesizedOutput: string | null | undefined;
  baselineOutput: string | null | undefined;
  publicationState: string | null | undefined;
  synthesisStatus?: string | null;
  /**
   * Task #1358: When true, enforces the ABSOLUTE_MIN_CHARS (750) floor for all
   * non-withheld/non-failed publications. When false or omitted (production
   * default), the absolute minimum is NOT enforced — only empty-output (check a)
   * and the relative-floor check (check c, requires substantive baseline) apply.
   *
   * Rationale: the 750-char absolute minimum is a multi-requirement benchmark
   * condition guard, not a universal publication invariant. Many legitimate
   * certified/advisory outputs (e.g. direct factual answers, short structured
   * decisions) are under 750 chars and are valid. Applying the absolute minimum
   * universally causes false positive BREACH_OUTPUT_COLLAPSE on valid outputs.
   *
   * Set to true only in QA benchmark runners and synthesis stress suites.
   */
  benchmarkMode?: boolean;
}

export interface OutputIntegrityGateResult {
  passed: boolean;
  breach: boolean;
  breachType: OutputIntegrityBreachType | null;
  breachDetail: string | null;
  outputLen: number;
  baselineLen: number;
  absoluteMinChars: number;
  relativeMinRatio: number;
  gateBypassReason: string | null;
}

/**
 * Evaluates the output-integrity gate for a session about to be published.
 *
 * @param input - Gate input parameters.
 * @returns A structured result with passed/breach classification and diagnostics.
 */
export function checkOutputIntegrityGate(
  input: OutputIntegrityGateInput,
): OutputIntegrityGateResult {
  const { sessionId, synthesizedOutput, baselineOutput, publicationState, synthesisStatus, benchmarkMode } = input;

  const outputLen = (synthesizedOutput ?? "").trim().length;
  const baselineLen = (baselineOutput ?? "").trim().length;

  // Gate bypass: session already in a terminal non-deliverable state.
  if (publicationState === "withheld" || publicationState === "failed") {
    return {
      passed: true,
      breach: false,
      breachType: null,
      breachDetail: null,
      outputLen,
      baselineLen,
      absoluteMinChars: ABSOLUTE_MIN_CHARS,
      relativeMinRatio: RELATIVE_MIN_RATIO,
      gateBypassReason: `publication_state_${publicationState}`,
    };
  }

  // Gate bypass: synthesis was intentionally skipped with a recorded reason.
  if (synthesisStatus === "skipped_with_reason") {
    return {
      passed: true,
      breach: false,
      breachType: null,
      breachDetail: null,
      outputLen,
      baselineLen,
      absoluteMinChars: ABSOLUTE_MIN_CHARS,
      relativeMinRatio: RELATIVE_MIN_RATIO,
      gateBypassReason: "synthesis_skipped_with_reason",
    };
  }

  // Check (a): empty or null output — enforced in ALL modes.
  if (outputLen === 0) {
    const detail = `Session ${sessionId}: synthesized output is empty (outputLen=0)`;
    console.warn(`[OUTPUT-INTEGRITY] session=${sessionId} breach=BREACH_OUTPUT_COLLAPSE reason=empty_output outputLen=0`);
    return {
      passed: false,
      breach: true,
      breachType: "BREACH_OUTPUT_COLLAPSE",
      breachDetail: detail,
      outputLen,
      baselineLen,
      absoluteMinChars: ABSOLUTE_MIN_CHARS,
      relativeMinRatio: RELATIVE_MIN_RATIO,
      gateBypassReason: null,
    };
  }

  // Check (b): output shorter than absolute minimum — BENCHMARK MODE ONLY.
  // The 750-char floor is a multi-requirement benchmark condition guard.
  // In production, legitimate short outputs (factual answers, structured
  // decisions) below 750 chars are valid; apply only in QA stress suites.
  if (benchmarkMode === true && outputLen < ABSOLUTE_MIN_CHARS) {
    const detail =
      `Session ${sessionId}: synthesized output length ${outputLen} < absolute minimum ${ABSOLUTE_MIN_CHARS} chars (benchmark mode)`;
    console.warn(
      `[OUTPUT-INTEGRITY] session=${sessionId} breach=BREACH_OUTPUT_COLLAPSE reason=below_absolute_min outputLen=${outputLen} threshold=${ABSOLUTE_MIN_CHARS} benchmarkMode=true`,
    );
    return {
      passed: false,
      breach: true,
      breachType: "BREACH_OUTPUT_COLLAPSE",
      breachDetail: detail,
      outputLen,
      baselineLen,
      absoluteMinChars: ABSOLUTE_MIN_CHARS,
      relativeMinRatio: RELATIVE_MIN_RATIO,
      gateBypassReason: null,
    };
  }

  // Check (c): relative to baseline — only when baseline exceeds the substantive threshold.
  // Enforced in all modes (the baseline threshold already guards against short baselines).
  if (baselineLen > BASELINE_SUBSTANTIVE_THRESHOLD) {
    const requiredRelativeLen = Math.ceil(baselineLen * RELATIVE_MIN_RATIO);
    if (outputLen < requiredRelativeLen) {
      const actualRatio = outputLen / baselineLen;
      const detail =
        `Session ${sessionId}: synthesized output length ${outputLen} is ${(actualRatio * 100).toFixed(1)}% of baseline ` +
        `(${baselineLen} chars) — below the ${(RELATIVE_MIN_RATIO * 100).toFixed(0)}% floor ` +
        `(required ≥${requiredRelativeLen} chars)`;
      console.warn(
        `[OUTPUT-INTEGRITY] session=${sessionId} breach=BREACH_OUTPUT_COLLAPSE reason=below_relative_floor ` +
        `outputLen=${outputLen} baselineLen=${baselineLen} ratio=${actualRatio.toFixed(3)} floor=${RELATIVE_MIN_RATIO}`,
      );
      return {
        passed: false,
        breach: true,
        breachType: "BREACH_OUTPUT_COLLAPSE",
        breachDetail: detail,
        outputLen,
        baselineLen,
        absoluteMinChars: ABSOLUTE_MIN_CHARS,
        relativeMinRatio: RELATIVE_MIN_RATIO,
        gateBypassReason: null,
      };
    }
  }

  // Gate passed.
  return {
    passed: true,
    breach: false,
    breachType: null,
    breachDetail: null,
    outputLen,
    baselineLen,
    absoluteMinChars: ABSOLUTE_MIN_CHARS,
    relativeMinRatio: RELATIVE_MIN_RATIO,
    gateBypassReason: null,
  };
}
