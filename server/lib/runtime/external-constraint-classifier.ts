import type { ValidationResult } from "./validators";

const EXTERNAL_CONSTRAINT_PATTERNS = [
  /cannot generate (?:a )?(?:downloadable )?file/i,
  /cannot (?:create|produce|generate) (?:a )?\.?(?:zip|tar|pdf|docx?|xlsx?|csv)/i,
  /cannot (?:access|retrieve|fetch) system (?:logs?|output)/i,
  /cannot (?:post|send|publish|upload) to (?:an )?external/i,
  /cannot (?:access|connect to|reach) (?:an )?external (?:service|api|server)/i,
  /file (?:generation|creation|packaging|bundling) (?:is )?(?:not available|unavailable|not supported)/i,
  /system (?:output|logs?) (?:is |are )?unavailable/i,
  /downloadable (?:file |report )?(?:package|bundle|archive)/i,
  /cannot (?:deliver|provide|supply) (?:a )?(?:downloadable|physical|tangible)/i,
  /unable to (?:generate|create|produce) (?:a )?(?:file|archive|package|bundle)/i,
  /no (?:file|download|attachment) (?:generation|capability)/i,
  /(?:session|validator|system|termination) (?:archive|report|log)/i,
  /deliver.*(?:as|in) (?:a )?(?:downloadable|file package)/i,
];

export function classifyCorrectionsAsExternalConstraint(
  corrections: string[]
): { isExternalConstraint: boolean; matchedPatterns: string[] } {
  if (corrections.length === 0) {
    return { isExternalConstraint: false, matchedPatterns: [] };
  }

  const matchedPatterns: string[] = [];

  for (const correction of corrections) {
    for (const pattern of EXTERNAL_CONSTRAINT_PATTERNS) {
      if (pattern.test(correction)) {
        matchedPatterns.push(correction);
        break;
      }
    }
  }

  const isExternalConstraint = matchedPatterns.length > 0 &&
    matchedPatterns.length === corrections.length;

  return { isExternalConstraint, matchedPatterns };
}

export function classifyValidationAsExternalConstraint(
  validation: ValidationResult
): { isExternalConstraint: boolean; matchedPatterns: string[] } {
  return classifyCorrectionsAsExternalConstraint(validation.corrections);
}
