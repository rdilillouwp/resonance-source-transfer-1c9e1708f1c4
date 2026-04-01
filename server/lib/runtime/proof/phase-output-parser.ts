import type { PhaseDefinition } from "../types";
import type { ExecutionMode } from "../types";
import { hashText, hashStructuredData } from "./step-hash";

export interface ParsedPhaseOutput {
  phaseId: string;
  structuredOutput: Record<string, unknown>;
  rawOutput: string;
  valid: boolean;
  validationErrors: string[];
}

export interface CombinedExecutionParseResult {
  success: boolean;
  executionMode: ExecutionMode;
  parsedOutputs: ParsedPhaseOutput[];
  errors: string[];
  degradedReason?: string;
}

const PHASE_DELIMITER_PATTERNS = [
  /^---\s*PHASE[_\s]+([\w]+)\s*---$/gim,
  /^\[PHASE[_\s]+([\w]+)\]$/gim,
  /^#{1,3}\s*Phase\s+([\w]+)/gim,
];

export function parsePhaseDelimiters(rawOutput: string): Map<string, string> | null {
  const results = new Map<string, string>();

  for (const pattern of PHASE_DELIMITER_PATTERNS) {
    pattern.lastIndex = 0;
    const matches = [...rawOutput.matchAll(pattern)];

    if (matches.length >= 2) {
      for (let i = 0; i < matches.length; i++) {
        const match = matches[i];
        const phaseId = normalizePhaseId(match[1]);
        const startIdx = match.index! + match[0].length;
        const endIdx = i + 1 < matches.length ? matches[i + 1].index! : rawOutput.length;
        const content = rawOutput.slice(startIdx, endIdx).trim();
        if (content.length > 0) {
          results.set(phaseId, content);
        }
      }
      if (results.size >= 2) return results;
      results.clear();
    }
  }

  return null;
}

function normalizePhaseId(raw: string): string {
  const cleaned = raw.toLowerCase().replace(/\s+/g, "_");
  if (/^phase_/.test(cleaned)) return cleaned;
  if (/^\d+[a-z]?$/.test(cleaned)) return `phase_${cleaned}`;
  return `phase_${cleaned}`;
}

export function validatePhaseOutput(
  phaseId: string,
  output: Record<string, unknown>,
  phaseDefinition?: PhaseDefinition
): { valid: boolean; errors: string[] } {
  const errors: string[] = [];

  if (!output || typeof output !== "object") {
    errors.push(`${phaseId}: output is not a valid object`);
    return { valid: false, errors };
  }

  if (Object.keys(output).length === 0) {
    errors.push(`${phaseId}: output is empty`);
    return { valid: false, errors };
  }

  if (phaseDefinition) {
    for (const key of phaseDefinition.requiredOutputs) {
      if (!(key in output) && !outputContainsKey(output, key)) {
        errors.push(`${phaseId}: missing required output key "${key}"`);
      }
    }
  }

  return { valid: errors.length === 0, errors };
}

function outputContainsKey(output: Record<string, unknown>, key: string): boolean {
  const lowerKey = key.toLowerCase().replace(/[_\s]+/g, "");
  for (const k of Object.keys(output)) {
    if (k.toLowerCase().replace(/[_\s]+/g, "") === lowerKey) return true;
  }
  return false;
}

export function parseCombinedExecutionOutput(
  rawOutput: string,
  expectedPhaseIds: string[],
  phaseDefinitions?: Map<string, PhaseDefinition>
): CombinedExecutionParseResult {
  const errors: string[] = [];

  const delimited = parsePhaseDelimiters(rawOutput);

  if (!delimited) {
    errors.push("Could not find phase delimiters in combined output");
    return {
      success: false,
      executionMode: "degraded",
      parsedOutputs: [],
      errors,
      degradedReason: "No phase delimiters found in combined execution output",
    };
  }

  const parsedOutputs: ParsedPhaseOutput[] = [];
  const foundPhaseIds = new Set(delimited.keys());

  for (const phaseId of expectedPhaseIds) {
    if (!foundPhaseIds.has(phaseId)) {
      errors.push(`Expected phase ${phaseId} not found in combined output`);
      continue;
    }

    const rawPhaseOutput = delimited.get(phaseId)!;
    let structuredOutput: Record<string, unknown>;

    try {
      structuredOutput = JSON.parse(rawPhaseOutput);
    } catch (e) {
      console.warn("[phase-output-parser] JSON parse failed, using raw content:", e);
      structuredOutput = { content: rawPhaseOutput };
    }

    const phaseDef = phaseDefinitions?.get(phaseId);
    const validation = validatePhaseOutput(phaseId, structuredOutput, phaseDef);

    parsedOutputs.push({
      phaseId,
      structuredOutput,
      rawOutput: rawPhaseOutput,
      valid: validation.valid,
      validationErrors: validation.errors,
    });

    if (!validation.valid) {
      errors.push(...validation.errors);
    }
  }

  if (parsedOutputs.length === 0) {
    return {
      success: false,
      executionMode: "degraded",
      parsedOutputs: [],
      errors: [...errors, "No phases could be parsed from combined output"],
      degradedReason: "Parser produced zero phase outputs from combined execution",
    };
  }

  const allMissing = expectedPhaseIds.filter(id => !foundPhaseIds.has(id));
  if (allMissing.length > 0) {
    return {
      success: false,
      executionMode: "degraded",
      parsedOutputs,
      errors,
      degradedReason: `Missing phases in combined output: ${allMissing.join(", ")}`,
    };
  }

  const hasValidationErrors = parsedOutputs.some(p => !p.valid);
  if (hasValidationErrors) {
    return {
      success: false,
      executionMode: "degraded",
      parsedOutputs,
      errors,
      degradedReason: "One or more phase outputs failed schema validation",
    };
  }

  return {
    success: true,
    executionMode: "normal",
    parsedOutputs,
    errors: [],
  };
}

export function buildCanonicalPhaseOutputs(
  parsedOutputs: ParsedPhaseOutput[]
): Map<string, { inputHash: string; outputHash: string; structuredOutput: Record<string, unknown> }> {
  const results = new Map<string, { inputHash: string; outputHash: string; structuredOutput: Record<string, unknown> }>();

  for (const parsed of parsedOutputs) {
    const outputHash = hashStructuredData(parsed.structuredOutput);
    const inputHash = hashText(parsed.rawOutput);

    results.set(parsed.phaseId, {
      inputHash,
      outputHash,
      structuredOutput: parsed.structuredOutput,
    });
  }

  return results;
}
