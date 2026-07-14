/**
 * Task #2377 — Quantitative Claim Enforcement Gate
 *
 * Deterministic post-synthesis scanner. Checks that quantitative claim phrases
 * in the synthesized output have corresponding artifact support (a named
 * calculation or threshold). Unsupported claims trigger a limitation block
 * appended to the output. No LLM required.
 *
 * Design: appending a limitation block is safer than surgical claim rewriting
 * because LLM output phrasing is too varied for reliable pattern substitution.
 */

import type { QuantitativeGroundingArtifact } from "./types";

const LIMITATION_QUALIFIER =
  "based on the assumptions above, and subject to the missing inputs identified";

interface ClaimPattern {
  pattern: RegExp;
  claimType: string;
}

const QUANTITATIVE_CLAIM_PATTERNS: ClaimPattern[] = [
  { pattern: /\byou\s+have\s+enough\b/gi, claimType: "sufficiency" },
  { pattern: /\bthe\s+timeline\s+is\s+realistic\b/gi, claimType: "timeline_feasibility" },
  { pattern: /\bthe\s+risk\s+is\s+manageable\b/gi, claimType: "risk_acceptability" },
  { pattern: /\byou\s+can\s+afford\b/gi, claimType: "affordability" },
  { pattern: /\bthis\s+is\s+feasible\b/gi, claimType: "feasibility" },
  { pattern: /\bthe\s+math\s+works\b/gi, claimType: "arithmetic_validation" },
  {
    pattern: /\bfinancially\s+(?:viable|sound|secure|safe)\b/gi,
    claimType: "financial_viability",
  },
  { pattern: /\bsavings\s+(?:will\s+)?(?:last|cover|support)\b/gi, claimType: "savings_sufficiency" },
  {
    pattern: /\byou\s+(?:will\s+)?(?:be\s+fine|be\s+okay|be\s+ok)\s*(?:financially|monetarily)?\b/gi,
    claimType: "financial_reassurance",
  },
  {
    pattern: /\bthe\s+numbers\s+(?:work|add\s+up|check\s+out)\b/gi,
    claimType: "arithmetic_validation",
  },
];

function _artifactSupportsClaimType(
  artifact: QuantitativeGroundingArtifact,
  claimType: string,
): boolean {
  if (artifact.level === "none") return false;

  const hasCalculations = artifact.calculations.length > 0;
  const hasThresholds = artifact.thresholds.length > 0;

  if (!hasCalculations && !hasThresholds) return false;

  switch (claimType) {
    case "sufficiency":
    case "savings_sufficiency":
    case "affordability":
    case "financial_reassurance":
    case "financial_viability":
      return (
        hasThresholds ||
        artifact.calculations.some(
          c =>
            c.label.includes("remaining") ||
            c.label.includes("runway") ||
            c.label.includes("feasible") ||
            c.label.includes("break_even"),
        )
      );
    case "timeline_feasibility":
    case "feasibility":
      return (
        hasThresholds ||
        artifact.calculations.some(
          c =>
            c.label.includes("capacity") ||
            c.label.includes("runway") ||
            c.label.includes("deadline"),
        )
      );
    case "risk_acceptability":
      return artifact.calculations.some(
        c => c.label.includes("probability") || c.label.includes("expected_value"),
      );
    case "arithmetic_validation":
      return artifact.calculations.length >= 2;
    default:
      return true;
  }
}

/**
 * Detect all unsupported quantitative claim types present in the output.
 * Used for logging, telemetry, and the enforcement gate below.
 */
export function detectUnsupportedQuantitativeClaims(
  synthesizedOutput: string,
  artifact: QuantitativeGroundingArtifact | null | undefined,
): string[] {
  if (!artifact || artifact.level === "none") return [];
  if (!synthesizedOutput || synthesizedOutput.length === 0) return [];

  const unsupported: string[] = [];
  for (const { pattern, claimType } of QUANTITATIVE_CLAIM_PATTERNS) {
    pattern.lastIndex = 0;
    if (
      pattern.test(synthesizedOutput) &&
      !_artifactSupportsClaimType(artifact, claimType)
    ) {
      unsupported.push(claimType);
    }
  }
  return unsupported;
}

/**
 * Apply the quantitative claim enforcement gate.
 *
 * Deterministically scans synthesized output for quantitative claim phrases.
 * If any claim has no artifact support (no named calculation or threshold
 * that grounds it), a limitation block is appended to the output.
 *
 * Returns the corrected output — may be identical to input when all claims are
 * supported or when no claim phrases are detected.
 */
export function enforceQuantitativeClaimGate(
  synthesizedOutput: string,
  artifact: QuantitativeGroundingArtifact | null | undefined,
): string {
  if (!artifact || artifact.level === "none") return synthesizedOutput;
  if (!synthesizedOutput || synthesizedOutput.length === 0) return synthesizedOutput;

  const unsupportedClaims = detectUnsupportedQuantitativeClaims(synthesizedOutput, artifact);
  if (unsupportedClaims.length === 0) return synthesizedOutput;

  const limitationBlock =
    "\n\n**Quantitative limitation:** The above analysis includes claims that depend on " +
    `assumptions listed in the supporting calculation model (${LIMITATION_QUALIFIER}). ` +
    "The conclusion is conditional on these assumptions — different spending levels, insurance " +
    "costs, or timeline assumptions would change the numbers. Review the scenario bands for the full range.";

  return synthesizedOutput + limitationBlock;
}
