/**
 * Symbolic Quality Gate — Task #2046 P4.
 *
 * Post-synthesis gate for symbolic_creative_platform route outputs.
 * Validates that the output contains the minimum structural signals required
 * for a valid symbolic/creative interpretation:
 *  - At least one interpretive commitment (names a symbol + commits to a reading)
 *  - At least one reasoning connector linking symbol to meaning
 *  - No pure aesthetic appreciation without interpretive content
 *
 * Returns a gate result with pass/fail and failure reasons.
 * The gate NEVER modifies output — the caller decides whether to log or retry.
 */

export interface SymbolicGateResult {
  passed: boolean;
  failureReasons: string[];
  symbolsNamed: boolean;
  interpretiveCommitmentPresent: boolean;
  reasoningConnectorPresent: boolean;
  aestheticWithoutInterpretation: boolean;
}

// ─── Interpretive commitment: names a symbol and commits to a reading ────────
const INTERPRETIVE_COMMITMENT_PATTERNS: RegExp[] = [
  /\b(?:represents?|symbolizes?|embodies?|signifies?|evokes?)\b/i,
  /\bthis\s+(?:suggests?|implies?|means?|points?\s+to|speaks?\s+to)\b/i,
  /\b(?:can\s+be\s+read\s+as|reads?\s+as|functions?\s+as)\b/i,
  /\bI\s+read\s+this\s+as\b/i,
  /\bmy\s+reading\s+is\b/i,
  /\bthe\s+(?:work|piece|text|image|symbol)\s+(?:is|does|means|performs)\b/i,
  /\bone\s+(?:reading|interpretation|way\s+to\s+read)\b/i,
  /\bthe\s+(?:most|clearest|dominant)\s+(?:reading|interpretation|meaning)\b/i,
];

// ─── Reasoning connectors: links symbol to interpretation ────────────────────
const REASONING_CONNECTOR_PATTERNS: RegExp[] = [
  /\bbecause\b/i,
  /\bwhich\s+(?:implies?|suggests?|means?)\b/i,
  /\bthis\s+is\s+because\b/i,
  /\bsince\b/i,
  /\bgiven\s+that\b/i,
  /\btherefore\b/i,
  /\bconsequently\b/i,
  /\bthis\s+(?:implies?|suggests?|points?\s+to)\b/i,
  /\bwhich\s+(?:in\s+turn|tells?\s+us)\b/i,
];

// ─── Pure aesthetic praise without any interpretive content ──────────────────
const AESTHETIC_WITHOUT_INTERPRETATION_PATTERNS: RegExp[] = [
  /^this\s+is\s+(?:beautiful|evocative|powerful|moving|striking)[.!]/im,
  /^what\s+a\s+(?:beautiful|powerful|evocative|striking|moving)\s+\w+[.!]/im,
  /^(?:beautiful|evocative|powerful|moving|striking)[.!]/im,
];

// ─── Symbol naming: references a specific object, name, or image ─────────────
const SYMBOL_NAMING_PATTERNS: RegExp[] = [
  /\bthe\s+\w+(?:\s+\w+){0,3}\s+(?:here|itself|above|in\s+the\s+\w+)\b/i,
  /\b(?:named|called|depicted|described|shown\s+as)\b/i,
  /["']\w[\w\s]{1,30}["']/,
  /\bthis\s+(?:image|symbol|word|name|figure|character|object)\b/i,
];

export function runSymbolicQualityGate(output: string): SymbolicGateResult {
  if (!output || typeof output !== "string") {
    return {
      passed: false,
      failureReasons: ["empty_output"],
      symbolsNamed: false,
      interpretiveCommitmentPresent: false,
      reasoningConnectorPresent: false,
      aestheticWithoutInterpretation: false,
    };
  }

  const failureReasons: string[] = [];

  const symbolsNamed = SYMBOL_NAMING_PATTERNS.some(p => {
    p.lastIndex = 0;
    return p.test(output);
  });
  const interpretiveCommitmentPresent = INTERPRETIVE_COMMITMENT_PATTERNS.some(p => {
    p.lastIndex = 0;
    return p.test(output);
  });
  const reasoningConnectorPresent = REASONING_CONNECTOR_PATTERNS.some(p => {
    p.lastIndex = 0;
    return p.test(output);
  });
  const aestheticWithoutInterpretation =
    AESTHETIC_WITHOUT_INTERPRETATION_PATTERNS.some(p => {
      p.lastIndex = 0;
      return p.test(output);
    }) && !interpretiveCommitmentPresent;

  if (!interpretiveCommitmentPresent)
    failureReasons.push("missing_interpretive_commitment");
  if (!reasoningConnectorPresent)
    failureReasons.push("missing_reasoning_connector");
  if (aestheticWithoutInterpretation)
    failureReasons.push("aesthetic_without_interpretation");

  return {
    passed: failureReasons.length === 0,
    failureReasons,
    symbolsNamed,
    interpretiveCommitmentPresent,
    reasoningConnectorPresent,
    aestheticWithoutInterpretation,
  };
}
