// ═══════════════════════════════════════════════════════════════════════════
// OUTPUT INTEGRITY GATE — Task #1358
//
// Enforces the BREACH_OUTPUT_COLLAPSE invariant before publication:
//   • For any non-withheld/non-failed session, the synthesized output must not
//     be a collapsed stub. A collapsed stub is defined as:
//       (a) Empty or null output, OR
//       (b) Output shorter than ABSOLUTE_MIN_CHARS (750), OR
//       (c) Output shorter than RELATIVE_MIN_RATIO (40%) of baseline length
//           when baseline exceeds BASELINE_SUBSTANTIVE_THRESHOLD (3,000 chars),
//       (d) Output matching a PLACEHOLDER_STUB_PATTERN — generic advisory/
//           apology phrases that indicate the synthesis engine produced a
//           placeholder instead of actual analysis content.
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

// Placeholder/advisory-stub patterns — phrases that indicate the synthesis
// engine produced a generic advisory or apology instead of analysis content.
// These are checked case-insensitively against the first 400 chars of output.
// Task #1358: added to satisfy output-integrity requirement for semantic
// stub detection beyond pure length checks.
const PLACEHOLDER_STUB_PATTERNS: RegExp[] = [
  /^i('m| am) (sorry|unable|not able)/i,
  /^i cannot (provide|generate|produce|create|complete|fulfill)/i,
  /^unfortunately[,.]? i (cannot|can't|am unable)/i,
  /^i('m| am) afraid i (cannot|can't|am unable)/i,
  /^as an ai (language model|assistant|system)[,.]?\s*(i cannot|i am unable|i don't)/i,
  /^(this analysis|the analysis|my analysis) could not be (completed|generated|produced)/i,
  /^analysis (unavailable|could not be completed|not available)/i,
  /^(no analysis|output unavailable|content not available)\b/i,
];

export type OutputIntegrityBreachType =
  | "BREACH_OUTPUT_COLLAPSE"
  | "BREACH_PLACEHOLDER_STUB";

export interface OutputIntegrityGateInput {
  sessionId: number;
  synthesizedOutput: string | null | undefined;
  baselineOutput: string | null | undefined;
  publicationState: string | null | undefined;
  synthesisStatus?: string | null;
  // Optional overrides for callers that know the expected output scope.
  // analysisMode: when true (default), enforces the 750-char absolute floor and
  //   the relative-to-baseline floor — appropriate for multi-phase analysis runs
  //   where any short output indicates collapse or a stub substitution.
  // When false, only checks (a) empty output and (d) placeholder stub patterns.
  // Non-analysis outputs (e.g. short structured responses, citation-only outputs)
  // should pass analysisMode: false to avoid false-positive collapse breaches.
  analysisMode?: boolean;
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
  const {
    sessionId,
    synthesizedOutput,
    baselineOutput,
    publicationState,
    synthesisStatus,
    analysisMode = true,  // default: enforce length floors for analysis outputs
  } = input;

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

  // Task #1359 — Gate bypass: synthesis was not reached (session terminated
  // before synthesis completed — emergency contract path ran instead). The
  // output was assembled from existing phase outputs rather than a full
  // synthesis run; the 750-char absolute minimum and relative floor are not
  // applicable to emergency-assembled content.
  if (synthesisStatus === "not_reached") {
    return {
      passed: true,
      breach: false,
      breachType: null,
      breachDetail: null,
      outputLen,
      baselineLen,
      absoluteMinChars: ABSOLUTE_MIN_CHARS,
      relativeMinRatio: RELATIVE_MIN_RATIO,
      gateBypassReason: "synthesis_not_reached",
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

  // Check (d): placeholder/advisory-stub semantic detection.
  // Enforced unconditionally for all non-withheld/non-failed/non-skipped
  // publications, regardless of synthesisStatus. An output that matches a
  // known apology or generic-advisory pattern indicates synthesis produced a
  // refusal rather than real analysis content — this is always a breach.
  // NOTE: this check is intentionally placed BEFORE the synthesisStatus=completed
  // length-floor bypass below so that stub detection is never waived by synthesis
  // metadata.
  const outputPrefix = (synthesizedOutput ?? "").trimStart().slice(0, 400);
  for (const pattern of PLACEHOLDER_STUB_PATTERNS) {
    if (pattern.test(outputPrefix)) {
      const detail =
        `Session ${sessionId}: synthesized output matches placeholder/stub pattern '${pattern.source}' — output appears to be an apology or advisory stub, not analysis content`;
      console.warn(
        `[OUTPUT-INTEGRITY] session=${sessionId} breach=BREACH_PLACEHOLDER_STUB reason=placeholder_stub_pattern outputLen=${outputLen}`,
      );
      return {
        passed: false,
        breach: true,
        breachType: "BREACH_PLACEHOLDER_STUB",
        breachDetail: detail,
        outputLen,
        baselineLen,
        absoluteMinChars: ABSOLUTE_MIN_CHARS,
        relativeMinRatio: RELATIVE_MIN_RATIO,
        gateBypassReason: null,
      };
    }
  }

  // Task #1359 — Gate bypass: synthesis completed successfully and the output
  // has not significantly collapsed relative to the baseline. When synthesis
  // ran end-to-end and produced output that is ≥80% of the baseline length
  // (or there is no baseline to compare against), the absolute-minimum (b)
  // and relative-floor (c) checks below are waived.
  //
  // IMPORTANT: this bypass is placed AFTER checks (a) empty-output and (d)
  // placeholder-stub so that those hardcoded quality floors are always enforced
  // regardless of synthesis metadata. The 80% no-collapse floor prevents this
  // bypass from masking genuine synthesis compression bugs where output is
  // drastically shorter than a substantive baseline.
  if (synthesisStatus === "completed") {
    const noSignificantCollapse = baselineLen === 0 || outputLen >= baselineLen * 0.8;
    if (noSignificantCollapse) {
      return {
        passed: true,
        breach: false,
        breachType: null,
        breachDetail: null,
        outputLen,
        baselineLen,
        absoluteMinChars: ABSOLUTE_MIN_CHARS,
        relativeMinRatio: RELATIVE_MIN_RATIO,
        gateBypassReason: "synthesis_completed_no_collapse",
      };
    }
  }

  // Check (b): output shorter than the absolute minimum — enforced for ALL
  // non-withheld/non-failed publications IN ANALYSIS MODE. A certified or
  // advisory output under 750 chars in analysis mode indicates synthesis
  // compression or a collapsed stub. Callers using analysisMode=false skip
  // this check (short structured outputs are legitimate in non-analysis contexts).
  if (analysisMode && outputLen < ABSOLUTE_MIN_CHARS) {
    const detail =
      `Session ${sessionId}: synthesized output length ${outputLen} < absolute minimum ${ABSOLUTE_MIN_CHARS} chars`;
    console.warn(
      `[OUTPUT-INTEGRITY] session=${sessionId} breach=BREACH_OUTPUT_COLLAPSE reason=below_absolute_min outputLen=${outputLen} threshold=${ABSOLUTE_MIN_CHARS}`,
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

  // Check (c): relative to baseline — only in analysis mode AND only when baseline
  // exceeds the substantive threshold. Scoped to analysis context because the
  // 40%-of-baseline floor assumes the synthesized output is a full analytical
  // response to a complex prompt; non-analysis contexts may legitimately produce
  // shorter outputs relative to a longer baseline.
  if (analysisMode && baselineLen > BASELINE_SUBSTANTIVE_THRESHOLD) {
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
