/**
 * Shared structured evaluator response pipeline (Task #2446).
 *
 * Handles raw response capture → finish-reason inspection →
 * balanced JSON extraction → schema validation → retry on truncation →
 * diagnostic metadata emission. Generic over the parsed result type `T`.
 *
 * Six statuses:
 *   valid               — parsed and schema-validated successfully
 *   empty_response      — provider returned an empty string
 *   truncated_response  — finish_reason === "length" (detected before JSON.parse)
 *   json_not_found      — no extractable JSON object in the response
 *   json_parse_error    — JSON object found but JSON.parse threw
 *   schema_validation_error — JSON parsed but schema validator rejected it
 */

import { createHash } from "crypto";
import type { ModelCallResult } from "./providers/openai";

export type StructuredEvaluatorResultStatus =
  | "valid"
  | "empty_response"
  | "truncated_response"
  | "json_not_found"
  | "json_parse_error"
  | "schema_validation_error";

export type ExtractionMethod = "fenced_json" | "balanced_extraction" | "raw" | "none";

export interface EvaluatorDiagnostics {
  evaluatorType: string;
  sessionId?: number;
  executionRun?: string;
  requestedModel: string;
  actualModel: string;
  attempt: number;
  requestHash: string;
  rawResponseHash: string;
  finishReason: string;
  promptTokens: number;
  completionTokens: number;
  extractionMethod: ExtractionMethod;
  parseResult: "ok" | "failed" | "skipped";
  schemaResult: "ok" | "failed" | "skipped";
  retryLineage: string[];
  finalClassification: StructuredEvaluatorResultStatus;
}

export interface StructuredEvaluatorResult<T> {
  status: StructuredEvaluatorResultStatus;
  data?: T;
  diagnostics: EvaluatorDiagnostics;
  rawOutput: string;
  extractedJson?: string;
  validationError?: string;
}

export interface StructuredEvaluatorOptions<T> {
  result: ModelCallResult;
  /**
   * Type-narrowing validator. When provided, called after JSON.parse.
   * Return true → data is T and status is valid. Return false → schema_validation_error.
   */
  schemaValidator?: (data: unknown) => data is T;
  evaluatorType: string;
  sessionId?: number;
  executionRun?: string;
  requestedModel: string;
  attempt?: number;
  retryLineage?: string[];
  /**
   * When provided, called once on truncated_response to retry with a compact
   * schema. The compact-schema prompt is the caller's responsibility — pass a
   * closure that calls the provider with the compact prompt and returns the
   * ModelCallResult.
   */
  compactRetryCall?: () => Promise<ModelCallResult>;
}

function computeHash(text: string): string {
  return createHash("sha256").update(text).digest("hex").slice(0, 16);
}

/**
 * Extract the first balanced JSON object from `text`.
 * Priority order:
 *   1. Fenced code block (```json...``` or ```...```)
 *   2. Balanced brace extraction starting at first `{` (supports short prose prefix)
 *   3. Raw (text is itself a JSON object with no prefix)
 */
export function extractBalancedJsonObject(
  text: string,
): { json: string; method: ExtractionMethod } | null {
  // 1. Fenced code block
  const fenceMatch = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  if (fenceMatch) {
    const candidate = fenceMatch[1].trim();
    if (candidate.startsWith("{") || candidate.startsWith("[")) {
      return { json: candidate, method: "fenced_json" };
    }
  }

  // 2. Balanced brace extraction
  const startIndex = text.indexOf("{");
  if (startIndex !== -1) {
    let depth = 0;
    let inString = false;
    let escape = false;
    for (let i = startIndex; i < text.length; i++) {
      const ch = text[i];
      if (escape) {
        escape = false;
        continue;
      }
      if (ch === "\\") {
        escape = true;
        continue;
      }
      if (ch === '"') {
        inString = !inString;
        continue;
      }
      if (inString) continue;
      if (ch === "{") depth++;
      else if (ch === "}") {
        depth--;
        if (depth === 0) {
          const json = text.slice(startIndex, i + 1);
          const method: ExtractionMethod = startIndex > 0 ? "balanced_extraction" : "raw";
          return { json, method };
        }
      }
    }
  }

  return null;
}

function emitDiagnostics(diag: EvaluatorDiagnostics): void {
  console.log(
    JSON.stringify({
      event: "evaluator_diagnostics",
      evaluatorType: diag.evaluatorType,
      sessionId: diag.sessionId,
      executionRun: diag.executionRun,
      requestedModel: diag.requestedModel,
      actualModel: diag.actualModel,
      attempt: diag.attempt,
      requestHash: diag.requestHash,
      rawResponseHash: diag.rawResponseHash,
      finishReason: diag.finishReason,
      promptTokens: diag.promptTokens,
      completionTokens: diag.completionTokens,
      extractionMethod: diag.extractionMethod,
      parseResult: diag.parseResult,
      schemaResult: diag.schemaResult,
      retryLineage: diag.retryLineage,
      finalClassification: diag.finalClassification,
    }),
  );
}

/**
 * Pure parsing pass: inspects finish_reason, extracts JSON, validates schema.
 * No provider calls, no retry. Returns a `StructuredEvaluatorResult<T>`.
 */
export function parseStructuredEvaluatorResponse<T>(
  result: ModelCallResult,
  options: {
    schemaValidator?: (data: unknown) => data is T;
    evaluatorType: string;
    sessionId?: number;
    executionRun?: string;
    requestedModel: string;
    attempt: number;
    retryLineage: string[];
    requestHash: string;
  },
): StructuredEvaluatorResult<T> {
  const rawOutput = result.output ?? "";
  const rawResponseHash = computeHash(rawOutput);
  const finishReason = result.finishReason ?? "stop";

  const baseProps = {
    evaluatorType: options.evaluatorType,
    sessionId: options.sessionId,
    executionRun: options.executionRun,
    requestedModel: options.requestedModel,
    actualModel: result.model ?? options.requestedModel,
    attempt: options.attempt,
    requestHash: options.requestHash,
    rawResponseHash,
    finishReason,
    promptTokens: result.promptTokens ?? 0,
    completionTokens: result.completionTokens ?? 0,
    retryLineage: options.retryLineage,
  };

  const makeDiag = (
    extractionMethod: ExtractionMethod,
    parseResult: "ok" | "failed" | "skipped",
    schemaResult: "ok" | "failed" | "skipped",
    finalClassification: StructuredEvaluatorResultStatus,
  ): EvaluatorDiagnostics => ({
    ...baseProps,
    extractionMethod,
    parseResult,
    schemaResult,
    finalClassification,
  });

  // Step 1: finish_reason === "length" → truncated before any content check.
  // Providers may return an empty string when the token ceiling is reached.  The
  // finish reason is the authoritative signal in that case; classifying it as an
  // ordinary empty response would suppress the bounded compact-schema retry.
  if (finishReason === "length") {
    const diag = makeDiag("none", "skipped", "skipped", "truncated_response");
    emitDiagnostics(diag);
    return { status: "truncated_response", diagnostics: diag, rawOutput };
  }

  // Step 2: empty response (only after ruling out provider-declared truncation)
  if (!rawOutput || rawOutput.trim().length === 0) {
    const diag = makeDiag("none", "skipped", "skipped", "empty_response");
    emitDiagnostics(diag);
    return { status: "empty_response", diagnostics: diag, rawOutput };
  }

  // Step 3: extract JSON
  const extracted = extractBalancedJsonObject(rawOutput);
  if (!extracted) {
    const diag = makeDiag("none", "failed", "skipped", "json_not_found");
    emitDiagnostics(diag);
    return { status: "json_not_found", diagnostics: diag, rawOutput };
  }

  // Step 4: parse JSON
  let parsed: unknown;
  try {
    parsed = JSON.parse(extracted.json);
  } catch {
    const diag = makeDiag(extracted.method, "failed", "skipped", "json_parse_error");
    emitDiagnostics(diag);
    return {
      status: "json_parse_error",
      diagnostics: diag,
      rawOutput,
      extractedJson: extracted.json,
    };
  }

  // Step 5: schema validation (optional)
  if (options.schemaValidator) {
    if (!options.schemaValidator(parsed)) {
      const diag = makeDiag(extracted.method, "ok", "failed", "schema_validation_error");
      emitDiagnostics(diag);
      return {
        status: "schema_validation_error",
        diagnostics: diag,
        rawOutput,
        extractedJson: extracted.json,
        validationError: "schema_validation_failed",
      };
    }
  }

  // Step 6: valid
  const diag = makeDiag(
    extracted.method,
    "ok",
    options.schemaValidator ? "ok" : "skipped",
    "valid",
  );
  emitDiagnostics(diag);
  return {
    status: "valid",
    data: parsed as T,
    diagnostics: diag,
    rawOutput,
    extractedJson: extracted.json,
  };
}

/**
 * Full evaluator pipeline: parse → on truncated_response, retry once with
 * compact schema call. Returns the best result achieved.
 */
export async function runStructuredEvaluator<T>(
  options: StructuredEvaluatorOptions<T>,
): Promise<StructuredEvaluatorResult<T>> {
  const requestHash = computeHash(
    `${options.evaluatorType}:${options.requestedModel}:${options.attempt ?? 1}`,
  );
  const retryLineage = options.retryLineage ?? [];
  const attempt = options.attempt ?? 1;

  const firstResult = parseStructuredEvaluatorResponse<T>(options.result, {
    schemaValidator: options.schemaValidator,
    evaluatorType: options.evaluatorType,
    sessionId: options.sessionId,
    executionRun: options.executionRun,
    requestedModel: options.requestedModel,
    attempt,
    retryLineage,
    requestHash,
  });

  if (firstResult.status === "truncated_response" && options.compactRetryCall) {
    const retryLineageWithFirst: string[] = [
      ...retryLineage,
      `attempt_${attempt}:truncated_response`,
    ];
    try {
      const retryModelResult = await options.compactRetryCall();
      const retryResult = parseStructuredEvaluatorResponse<T>(retryModelResult, {
        schemaValidator: options.schemaValidator,
        evaluatorType: options.evaluatorType,
        sessionId: options.sessionId,
        executionRun: options.executionRun,
        requestedModel: options.requestedModel,
        attempt: attempt + 1,
        retryLineage: retryLineageWithFirst,
        requestHash,
      });
      return retryResult;
    } catch (retryErr) {
      const failMsg =
        retryErr instanceof Error
          ? retryErr.message.slice(0, 100)
          : String(retryErr).slice(0, 100);
      console.warn(
        `[STRUCTURED-EVALUATOR] Compact retry call failed for evaluator "${options.evaluatorType}": ${failMsg}`,
      );
      return {
        ...firstResult,
        diagnostics: {
          ...firstResult.diagnostics,
          retryLineage: [...retryLineageWithFirst, `retry_call_failed:${failMsg}`],
        },
      };
    }
  }

  return firstResult;
}
