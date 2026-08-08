// ═══════════════════════════════════════════════════════════════════════════
// OUTPUT INTEGRITY GATE — Task #1358 + Task #1883
//
// Enforces structural and semantic integrity invariants before publication.
//
// Checks (run in order after bypass conditions):
//
//   COLLAPSE checks (BREACH_OUTPUT_COLLAPSE / BREACH_PLACEHOLDER_STUB):
//     (a) Empty or null output.
//     (b) Output shorter than ABSOLUTE_MIN_CHARS (750) [analysis mode only].
//     (c) Output shorter than RELATIVE_MIN_RATIO (40%) of baseline length
//         when baseline exceeds BASELINE_SUBSTANTIVE_THRESHOLD (3,000 chars)
//         [analysis mode only].
//     (d) Output matching a PLACEHOLDER_STUB_PATTERN — opener patterns that
//         signal the synthesis engine produced an apology/stub.
//
//   REFUSAL / BOILERPLATE checks (Task #1883 — applies to rescue-path bodies):
//     (e) REFUSAL_PHRASES match (BREACH_REFUSAL_PHRASE) — whole-output scan.
//     (f) GENERIC_BOILERPLATE opener match (BREACH_BOILERPLATE_OPENER).
//     (g) FAKE_REFUSAL_PATTERNS match without reasoning chain
//         (BREACH_FAKE_REFUSAL).
//
// Bypass conditions (gate passes silently):
//   • publicationState = withheld | failed.
//   • synthesisStatus = "skipped_with_reason".
//   • synthesisStatus = "not_reached" (emergency assembly path).
//
// Ordering note:
//   Checks (d), (e), (f), (g) run BEFORE the synthesisStatus=completed bypass
//   so that a rescue body that is a refusal or boilerplate is blocked even when
//   synthesis metadata claims "completed".
//
// On breach the gate does NOT throw. It returns a structured result with
// breach=true so the caller can decide how to handle it.
//
// Pure module — no DB, no I/O. Safe to import from any server module.
// ═══════════════════════════════════════════════════════════════════════════

import {
  detectFakeRefusal,
  detectBoilerplateOpener,
  detectRefusalPhrase,
} from "./output-quality-patterns";

// Task #2167 — Make the absolute character floor configurable via environment
// variable so operators can tune it for non-standard deployment profiles
// (e.g. short-form advisory use cases). Falls back to 750 (the validated
// production floor) when the variable is absent or non-numeric.
const _envFloor = parseInt(process.env.OUTPUT_ABSOLUTE_MIN_CHARS ?? "", 10);
export const ABSOLUTE_MIN_CHARS: number = Number.isFinite(_envFloor) && _envFloor > 0 ? _envFloor : 750;
export const BASELINE_SUBSTANTIVE_THRESHOLD = 3_000;
export const RELATIVE_MIN_RATIO = 0.4;

// Placeholder/advisory-stub patterns — opener patterns anchored at the start
// of the output that indicate synthesis produced a generic apology or
// boilerplate rather than real analysis content.
// Task #1358: these are position-anchored (`^`) checks against the first 400
// chars and complement the whole-output REFUSAL_PHRASES check added in #1883.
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
  | "BREACH_PLACEHOLDER_STUB"
  | "BREACH_REFUSAL_PHRASE"     // Task #1883: explicit refusal phrase detected
  | "BREACH_BOILERPLATE_OPENER" // Task #1883: generic boilerplate opener detected
  | "BREACH_FAKE_REFUSAL";      // Task #1883: fake refusal without reasoning chain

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

  // Check (a): empty or null output — enforced in ALL modes, including when synthesis
  // was intentionally skipped. Placed before synthesisStatus-based bypasses so that
  // a skipped_with_reason session with empty output cannot slip through the gate.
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

  // Gate bypass — synthesisStatus-based exemptions.
  // Bypass ordering (Task #1358 / Task #1364):
  //   1. publicationState = withheld|failed → bypass (above)
  //   2. synthesisStatus = "skipped_with_reason" → bypass: synthesis was
  //      intentionally skipped and a reason was explicitly recorded by the
  //      phase-controller. Applies to ALL terminal states with non-empty output
  //      (empty output is caught unconditionally by check (a) above).
  //   3. synthesisStatus = "not_reached" → bypass: synthesis was never started
  //      (emergency assembly path). The TERMINALIZATION_GUARD fail-closes these
  //      sessions to failed/failed before the gate runs in production (triggering
  //      bypass #1); this bypass covers direct invocation and legacy paths.
  //   4. synthesisStatus = "completed"|"succeeded" + no significant collapse
  //      → bypass of relative-floor check only (check c, not check b).
  //      The absolute floor (check b, 750 chars) is unconditional.
  //      NOTE: bypass #4 is placed AFTER checks (d)–(g) to ensure that refusal/
  //      boilerplate content cannot be waived by a "completed" synthesis status.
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

  // Guard: synthesis was never started means output is uninitialized — fail-closed.
  if (synthesisStatus === "not_reached") {
    console.warn(`[OUTPUT-INTEGRITY] session=${sessionId} breach=BREACH_OUTPUT_COLLAPSE reason=synthesis_not_reached`);
    return {
      passed: false,
      breach: true,
      breachType: "BREACH_OUTPUT_COLLAPSE",
      breachDetail: `Session ${sessionId}: synthesis was never reached; output is uninitialized`,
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
  // known opener/apology pattern at the very start indicates synthesis produced
  // a refusal rather than real analysis content — this is always a breach.
  // NOTE: placed BEFORE the synthesisStatus=completed length-floor bypass so
  // that stub detection is never waived by synthesis metadata.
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

  // Check (e): explicit refusal phrase — whole-output scan. (Task #1883)
  // Catches non-opener refusal posture: "I cannot answer", "insufficient
  // information", "I'm unable to provide", etc. anywhere in the output.
  // Does NOT fire on isolated uncertainty language mid-analysis — only on
  // the specific multi-word refusal constructions in REFUSAL_PHRASES.
  const _refusalPhrase = detectRefusalPhrase((synthesizedOutput ?? "").trim());
  if (_refusalPhrase !== null) {
    const detail =
      `Session ${sessionId}: synthesized output contains explicit refusal phrase '${_refusalPhrase}' — output posture is non-answer`;
    console.warn(
      `[OUTPUT-INTEGRITY] session=${sessionId} breach=BREACH_REFUSAL_PHRASE reason=refusal_phrase pattern="${_refusalPhrase}" outputLen=${outputLen}`,
    );
    return {
      passed: false,
      breach: true,
      breachType: "BREACH_REFUSAL_PHRASE",
      breachDetail: detail,
      outputLen,
      baselineLen,
      absoluteMinChars: ABSOLUTE_MIN_CHARS,
      relativeMinRatio: RELATIVE_MIN_RATIO,
      gateBypassReason: null,
    };
  }

  // Check (f): generic boilerplate opener — checks the start of the output. (Task #1883)
  // Catches assistant-style openers like "Certainly, …" / "Of course, …" / "I'd be
  // happy to help" that indicate the output is a generic assistant response rather
  // than substantive analysis.
  if (detectBoilerplateOpener((synthesizedOutput ?? "").trim())) {
    const detail =
      `Session ${sessionId}: synthesized output starts with a generic boilerplate opener — output is not substantive analysis content`;
    console.warn(
      `[OUTPUT-INTEGRITY] session=${sessionId} breach=BREACH_BOILERPLATE_OPENER reason=boilerplate_opener outputLen=${outputLen}`,
    );
    return {
      passed: false,
      breach: true,
      breachType: "BREACH_BOILERPLATE_OPENER",
      breachDetail: detail,
      outputLen,
      baselineLen,
      absoluteMinChars: ABSOLUTE_MIN_CHARS,
      relativeMinRatio: RELATIVE_MIN_RATIO,
      gateBypassReason: null,
    };
  }

  // Check (g): fake refusal without reasoning chain. (Task #1883)
  // Catches canned evasions ("I cannot determine…", "this is beyond my…") that
  // are not paired with explicit reasoning. If a reasoning chain is present, the
  // output is providing a reasoned knowledge-gap response and is not blocked.
  const _fakeRefusal = detectFakeRefusal((synthesizedOutput ?? "").trim());
  if (_fakeRefusal.isFakeRefusal) {
    const detail =
      `Session ${sessionId}: synthesized output matches fake-refusal pattern '${_fakeRefusal.matchedPattern}' without reasoning chain — output is a canned evasion`;
    console.warn(
      `[OUTPUT-INTEGRITY] session=${sessionId} breach=BREACH_FAKE_REFUSAL reason=fake_refusal pattern="${_fakeRefusal.matchedPattern}" hasReasoning=${_fakeRefusal.hasReasoning} outputLen=${outputLen}`,
    );
    return {
      passed: false,
      breach: true,
      breachType: "BREACH_FAKE_REFUSAL",
      breachDetail: detail,
      outputLen,
      baselineLen,
      absoluteMinChars: ABSOLUTE_MIN_CHARS,
      relativeMinRatio: RELATIVE_MIN_RATIO,
      gateBypassReason: null,
    };
  }

  // Check (b): output shorter than the absolute minimum — enforced for ALL
  // non-withheld/non-failed/non-skipped publications IN ANALYSIS MODE.
  // This check is UNCONDITIONAL: no synthesisStatus metadata (including
  // "completed") waives the 750-char absolute floor. A certified or advisory
  // output under 750 chars always indicates a collapsed stub regardless of
  // whether synthesis technically completed — the fixed 371-char stubs seen
  // in beta35 are a prime example of synthesis "completing" with a canned
  // error body rather than real analysis content.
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

  // Check (c) pre-gate: when synthesis completed end-to-end and the output
  // has not significantly collapsed relative to the baseline (≥80%), the
  // relative-floor check (c) below is waived. The absolute minimum (b)
  // above already ran unconditionally, so this bypass only ever skips the
  // 40%-of-baseline relative floor — it never masks a collapse below 750 chars.
  // NOTE: this bypass only runs AFTER checks (d)–(g) so that refusal/boilerplate
  // bodies cannot be waived by a "completed" status even when long enough.
  //
  // Vocabulary: the canonical success stamp is "succeeded". The legacy value
  // "completed" is accepted as a backward-compatible alias so that sessions
  // persisted before the vocabulary was standardized continue to pass the gate.
  if (synthesisStatus === "succeeded" || synthesisStatus === "completed") {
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
