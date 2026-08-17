/**
 * Canonical parser for JSON emitted by model calls.
 *
 * The runtime previously had several call sites that stripped markdown fences
 * and then invoked JSON.parse directly.  That fails on prose prefixes, fenced
 * arrays, and truncated responses, and each caller handled the failure
 * differently.  This module provides one bounded, non-throwing parser for both
 * object and array payloads.
 */

export type StructuredJsonStatus =
  | "valid"
  | "empty"
  | "truncated"
  | "not_found"
  | "too_large"
  | "parse_error"
  | "schema_error";

export type StructuredJsonExtractionMethod =
  | "fenced_json"
  | "balanced_extraction"
  | "raw"
  | "none";

export interface StructuredJsonParseResult<T> {
  status: StructuredJsonStatus;
  data?: T;
  extractedJson?: string;
  extractionMethod: StructuredJsonExtractionMethod;
  error?: string;
}

export interface StructuredJsonParseOptions<T> {
  finishReason?: string | null;
  maxChars?: number;
  validator?: (value: unknown) => value is T;
}

interface ExtractedJsonValue {
  json: string;
  method: StructuredJsonExtractionMethod;
  unbalanced: boolean;
}

const DEFAULT_MAX_STRUCTURED_JSON_CHARS = 32_000;

function findBalancedValue(text: string, startIndex: number): ExtractedJsonValue {
  const opener = text[startIndex];
  const expectedCloser = opener === "{" ? "}" : "]";
  const stack: string[] = [expectedCloser];
  let inString = false;
  let escape = false;

  for (let index = startIndex + 1; index < text.length; index += 1) {
    const char = text[index];

    if (escape) {
      escape = false;
      continue;
    }
    if (inString && char === "\\") {
      escape = true;
      continue;
    }
    if (char === '"') {
      inString = !inString;
      continue;
    }
    if (inString) continue;

    if (char === "{") stack.push("}");
    else if (char === "[") stack.push("]");
    else if (char === "}" || char === "]") {
      const expected = stack[stack.length - 1];
      if (char !== expected) {
        return {
          json: text.slice(startIndex, index + 1),
          method: startIndex === 0 ? "raw" : "balanced_extraction",
          unbalanced: true,
        };
      }
      stack.pop();
      if (stack.length === 0) {
        return {
          json: text.slice(startIndex, index + 1),
          method: startIndex === 0 ? "raw" : "balanced_extraction",
          unbalanced: false,
        };
      }
    }
  }

  return {
    json: text.slice(startIndex),
    method: startIndex === 0 ? "raw" : "balanced_extraction",
    unbalanced: true,
  };
}

/** Extracts the first complete JSON object or array without throwing. */
export function extractFirstStructuredJsonValue(text: string): ExtractedJsonValue | null {
  const trimmed = text.trim();
  if (!trimmed) return null;

  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenced) {
    const candidate = fenced[1].trim();
    const start = candidate.search(/[\[{]/);
    if (start >= 0) {
      const extracted = findBalancedValue(candidate, start);
      return { ...extracted, method: "fenced_json" };
    }
  }

  const objectStart = trimmed.indexOf("{");
  const arrayStart = trimmed.indexOf("[");
  let start = -1;
  if (objectStart >= 0 && arrayStart >= 0) start = Math.min(objectStart, arrayStart);
  else start = Math.max(objectStart, arrayStart);
  if (start < 0) return null;

  return findBalancedValue(trimmed, start);
}

/**
 * Parses a model-produced JSON value with a hard size cap and optional schema
 * validator.  All failures are classified and returned; none are thrown.
 */
export function parseStructuredJson<T = unknown>(
  rawOutput: string | null | undefined,
  options: StructuredJsonParseOptions<T> = {},
): StructuredJsonParseResult<T> {
  const raw = rawOutput ?? "";
  const finishReason = options.finishReason ?? "stop";
  const maxChars = Math.max(1, options.maxChars ?? DEFAULT_MAX_STRUCTURED_JSON_CHARS);

  // A provider-declared length stop is authoritative even when the body is
  // empty.  This preserves the caller's ability to choose a bounded retry or a
  // deterministic fallback.
  if (finishReason === "length") {
    return { status: "truncated", extractionMethod: "none" };
  }
  if (!raw.trim()) {
    return { status: "empty", extractionMethod: "none" };
  }
  if (raw.length > maxChars) {
    return {
      status: "too_large",
      extractionMethod: "none",
      error: `Structured output exceeded ${maxChars} characters`,
    };
  }

  const extracted = extractFirstStructuredJsonValue(raw);
  if (!extracted) {
    return { status: "not_found", extractionMethod: "none" };
  }
  if (extracted.unbalanced) {
    return {
      status: "truncated",
      extractedJson: extracted.json,
      extractionMethod: extracted.method,
      error: "JSON value was not balanced before the response ended",
    };
  }

  let value: unknown;
  try {
    value = JSON.parse(extracted.json);
  } catch (error) {
    return {
      status: "parse_error",
      extractedJson: extracted.json,
      extractionMethod: extracted.method,
      error: error instanceof Error ? error.message : String(error),
    };
  }

  if (options.validator && !options.validator(value)) {
    return {
      status: "schema_error",
      extractedJson: extracted.json,
      extractionMethod: extracted.method,
      error: "Parsed JSON did not satisfy the required schema",
    };
  }

  return {
    status: "valid",
    data: value as T,
    extractedJson: extracted.json,
    extractionMethod: extracted.method,
  };
}
