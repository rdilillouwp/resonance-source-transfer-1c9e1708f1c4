// ═══════════════════════════════════════════════════════════════════════════
// Deterministic validator format / truncation fast-paths — Task #909.
//
// Cheap, binary, deterministic checks that classify obviously malformed or
// truncated phase outputs BEFORE the full validator runs, so the existing
// retry / repair / continuation path starts sooner and we stop burning
// validator cycles on outputs we already know are unusable.
//
// 🚨 Hard scope:
//   - Format / truncation only. NEVER substance.
//   - Each fast-path is a member of the finite enumeration `FAST_PATH_KINDS`
//     below. Adding a new path requires editing that enum AND the
//     corresponding switch arms — there is no informal extension surface.
//   - Fast-paths may NEVER mark output as accepted, override the validator
//     on a recovered output, change retry counts, or alter publication.
//     They only short-circuit known-bad output to its existing recovery
//     path sooner. The real validator stays the final word on acceptance.
//
// Wired at: `server/lib/runtime/retry-manager.ts` immediately before
// `validatePhaseOutput`. Disabled by `BENCH_DISABLE_FAST_PATHS=1` (bench
// harness) or `VALIDATOR_FASTPATHS_DISABLED=1` (operator runtime toggle,
// non-cached, no redeploy required).
// ═══════════════════════════════════════════════════════════════════════════

import type { ValidationResult } from "./validators";
import type { PhaseDefinition } from "./types";

/**
 * Whether a phase declares a JSON-shaped output and should be subject to the
 * `schema_invalid` fast-path. Forward-compatible: today, no protocol phase
 * declares JSON output (every phase emits markdown narrative), so this
 * returns false for the entire current protocol. When a future phase opts
 * in by adding `"json_schema"` to its `validators` array (or by setting a
 * `requiredOutputs` entry that ends in `:json`), `schema_invalid` becomes
 * an active fast-path for that phase. The helper is the SINGLE point of
 * coupling between phase metadata and the JSON fast-path so adding a new
 * phase opt-in does not require another retry-manager edit.
 */
export function phaseExpectsJson(phase: PhaseDefinition): boolean {
  if (phase.validators?.some((v) => v === "json_schema" || v === "json_shape")) {
    return true;
  }
  if (phase.requiredOutputs?.some((o) => o.endsWith(":json") || o === "json")) {
    return true;
  }
  return false;
}

/** Finite enumeration. Adding a member is the ONLY way to add a fast-path. */
export const FAST_PATH_KINDS = [
  "schema_invalid",
  "hard_truncation",
  "empty_required",
  "provider_refusal",
  "incomplete_finish",
] as const;

export type FastPathKind = (typeof FAST_PATH_KINDS)[number];

/** Recovery path each kind routes to (must match existing retry-manager classification). */
export type FastPathRecovery = "repair_retry" | "continuation" | "refusal_retry";

const RECOVERY_BY_KIND: Record<FastPathKind, FastPathRecovery> = {
  schema_invalid: "repair_retry",
  hard_truncation: "continuation",
  empty_required: "repair_retry",
  provider_refusal: "refusal_retry",
  incomplete_finish: "continuation",
};

export interface FastPathInput {
  /** Post-continuation, post-strip phase output that would otherwise feed validator. */
  output: string;
  /** Upstream finish_reason from the last model call (already-normalized string). */
  finishReason?: string;
  /** Phase id for instrumentation context. */
  phaseId: string;
  /** Whether this phase declares a JSON-shaped output. Most protocol phases do not. */
  expectsJson?: boolean;
}

export interface FastPathFireResult {
  fired: true;
  kind: FastPathKind;
  recovery: FastPathRecovery;
  reason: string;
  latencyMs: number;
  /** Conservative lower-bound estimate of validator wall-time saved by skipping it. */
  savedValidatorWorkEstimateMs: number;
}

export interface FastPathNoFireResult {
  fired: false;
  latencyMs: number;
}

export type FastPathResult = FastPathFireResult | FastPathNoFireResult;

// ─── Detectors (each one binary + deterministic + microseconds) ─────────────

const TRUNCATION_FINISH_REASONS = new Set([
  "length",
  "max_tokens",
  "MAX_TOKENS",
]);

const REFUSAL_PREFIX_RE = /^\s*\[REFUSAL\]:/;
const MODEL_ERROR_PREFIX_RE = /^\s*\[MODEL ERROR\]:/;

// Provider-side refusal phrases that openai/anthropic/gemini surface with a
// `stop` finish_reason. Kept narrow: each phrase is a fixed-string match on
// the literal opening of the response, not a content judgement.
const REFUSAL_OPENERS: ReadonlyArray<string> = [
  "i can't help with that",
  "i cannot help with that",
  "i can't assist with that",
  "i cannot assist with that",
  "i'm unable to help with that",
  "i am unable to help with that",
  "i won't help with that",
  "i will not help with that",
  "i'm sorry, but i can't",
  "i am sorry, but i cannot",
  "sorry, i can't help with",
  "sorry, but i can't",
  "as an ai language model, i can't",
];

function isWhitespaceOnly(s: string): boolean {
  return s.length === 0 || /^\s*$/.test(s);
}

function detectProviderRefusal(output: string): string | null {
  if (REFUSAL_PREFIX_RE.test(output)) return "openai-refusal-marker";
  if (MODEL_ERROR_PREFIX_RE.test(output)) return "model-error-marker";
  const head = output.trimStart().toLowerCase().slice(0, 200);
  for (const opener of REFUSAL_OPENERS) {
    if (head.startsWith(opener)) return `refusal-opener:${opener}`;
  }
  return null;
}

function detectIncompleteFinish(finishReason: string | undefined): string | null {
  if (!finishReason) return null;
  return TRUNCATION_FINISH_REASONS.has(finishReason)
    ? `finish=${finishReason}`
    : null;
}

// Hard-truncation: the body itself is structurally cut mid-stream regardless
// of finish_reason (continuation loop may have given up, or the provider
// reported `stop` despite an unterminated structure).
//
// To avoid false positives on narrative prose that happens to contain
// inline `{x}` placeholders or odd quotation marks, the JSON balance check
// only runs when the trimmed body begins with `{` or `[` — i.e., the model
// committed to producing a structured payload. Markdown code-fence
// detection only fires when an opening fence was actually paired with a
// language tag or content line, again to avoid catching naked triple
// backticks embedded in prose.
function detectHardTruncation(output: string): string | null {
  if (output.length === 0) return null;
  const trimmed = output.trim();

  // Only attempt JSON balance accounting on bodies that explicitly open
  // with a JSON container. This prevents narrative outputs that mention
  // braces or quote characters from being misclassified as truncated.
  const looksLikeJsonBody = trimmed.startsWith("{") || trimmed.startsWith("[");
  if (looksLikeJsonBody) {
    let openCurly = 0;
    let openSquare = 0;
    let inString = false;
    let escape = false;
    for (let i = 0; i < output.length; i++) {
      const ch = output[i];
      if (escape) { escape = false; continue; }
      if (ch === "\\") { escape = true; continue; }
      if (ch === '"') { inString = !inString; continue; }
      if (inString) continue;
      if (ch === "{") openCurly++;
      else if (ch === "}") openCurly--;
      else if (ch === "[") openSquare++;
      else if (ch === "]") openSquare--;
    }
    if (openCurly > 0 || openSquare > 0 || inString) {
      return `unterminated-structure(curly=${openCurly},square=${openSquare},string=${inString})`;
    }
  }

  // Markdown code fence opened but never closed. Require the opening
  // fence to be at line-start (the standard markdown form) to avoid
  // catching triple-backticks embedded in inline prose.
  const fenceMatches = output.match(/(^|\n)```/g) ?? [];
  if (fenceMatches.length % 2 === 1) return "unterminated-code-fence";

  return null;
}

function detectEmptyRequired(output: string, expectsJson: boolean): string | null {
  if (isWhitespaceOnly(output)) return "empty-output";
  if (!expectsJson) return null;
  // For structured outputs: a parseable JSON whose canonical body is the
  // empty object/array, or whose every required-shaped value (string,
  // array, object) is empty/null/whitespace-only, is treated as empty
  // required. Non-parseable structured bodies fall through to the
  // schema_invalid detector.
  const trimmed = output.trim();
  if (trimmed === "{}" || trimmed === "[]") return "empty-structured-body";
  let parsed: unknown;
  try { parsed = JSON.parse(trimmed); } catch { return null; }
  if (parsed && typeof parsed === "object") {
    if (Array.isArray(parsed)) {
      if (parsed.length === 0) return "empty-structured-array";
    } else {
      const keys = Object.keys(parsed as Record<string, unknown>);
      if (keys.length === 0) return "empty-structured-object";
      const allEmpty = keys.every((k) => isEmptyJsonValue((parsed as Record<string, unknown>)[k]));
      if (allEmpty) return "all-required-fields-empty";
    }
  }
  return null;
}

function isEmptyJsonValue(v: unknown): boolean {
  if (v === null || v === undefined) return true;
  if (typeof v === "string") return v.trim().length === 0;
  if (Array.isArray(v)) return v.length === 0;
  if (typeof v === "object") return Object.keys(v as Record<string, unknown>).length === 0;
  return false;
}

function detectSchemaInvalid(output: string, expectsJson: boolean): string | null {
  if (!expectsJson) return null;
  const trimmed = output.trim();
  if (trimmed.length === 0) return null; // covered by empty_required
  const looksLikeJson = trimmed.startsWith("{") || trimmed.startsWith("[");
  if (!looksLikeJson) return "non-json-body";
  try {
    JSON.parse(trimmed);
    return null;
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    return `json-parse-error:${msg.slice(0, 80)}`;
  }
}

// Conservative lower-bound estimate of saved validator work per phase.
// The full validator suite touches the body 5–10 times (heading scans,
// forbidden-pattern scans, completeness, FRDR, plus phase-specific rules)
// and runs in roughly 2–8ms on typical phase outputs. We claim 2ms saved
// when a fast-path skips it — a defensibly conservative number.
const SAVED_VALIDATOR_WORK_MS = 2;

/**
 * Run the deterministic fast-path battery. Returns the first kind that fires
 * or `{ fired: false }`. ORDER MATTERS — refusal/empty signals dominate
 * truncation signals dominate format signals so the recovery routing is
 * unambiguous.
 */
export function runValidatorFastPaths(input: FastPathInput): FastPathResult {
  const t0 = performanceNow();

  // 1. Provider refusal — must precede anything else; refusal text would
  //    otherwise be misclassified as an empty/incomplete response.
  const refusal = detectProviderRefusal(input.output);
  if (refusal) {
    return mkFire("provider_refusal", refusal, t0);
  }

  // 2. Empty required body.
  const empty = detectEmptyRequired(input.output, input.expectsJson === true);
  if (empty) {
    return mkFire("empty_required", empty, t0);
  }

  // 3. Provider says it stopped early.
  const incomplete = detectIncompleteFinish(input.finishReason);
  if (incomplete) {
    return mkFire("incomplete_finish", incomplete, t0);
  }

  // 4. Body is structurally cut mid-stream.
  const truncated = detectHardTruncation(input.output);
  if (truncated) {
    return mkFire("hard_truncation", truncated, t0);
  }

  // 5. Schema-shaped output is unparseable.
  const schema = detectSchemaInvalid(input.output, input.expectsJson === true);
  if (schema) {
    return mkFire("schema_invalid", schema, t0);
  }

  return { fired: false, latencyMs: performanceNow() - t0 };
}

function mkFire(
  kind: FastPathKind,
  reason: string,
  t0: number,
): FastPathFireResult {
  return {
    fired: true,
    kind,
    recovery: RECOVERY_BY_KIND[kind],
    reason,
    latencyMs: performanceNow() - t0,
    savedValidatorWorkEstimateMs: SAVED_VALIDATOR_WORK_MS,
  };
}

function performanceNow(): number {
  // Avoid pulling perf_hooks if it's not present; fall back to Date.now().
  // Resolution is fine — fast-path latency is reported only for telemetry.
  const g = globalThis as { performance?: { now?: () => number } };
  return g.performance?.now ? g.performance.now() : Date.now();
}

/**
 * Synthesize a `ValidationResult` that mirrors what the real validator would
 * emit on the same broken output. The synthesized result is `passed: false`
 * with one rule failure carrying a corrections message that the existing
 * repair-prompt builder consumes verbatim — so retry classification,
 * publication, certification, and final acceptance all stay on their
 * canonical paths. The real validator still runs on the recovered output
 * produced by the next attempt.
 */
export function fastPathToValidationResult(
  fire: FastPathFireResult,
  phaseId: string,
  phaseOrder: number,
): ValidationResult {
  const message = correctionFor(fire.kind, fire.reason);
  return {
    phaseId,
    passed: false,
    hardlocked: false,
    rules: [
      {
        ruleId: `fastpath_${fire.kind}`,
        ruleName: `Fast-path: ${fire.kind}`,
        passed: false,
        severity: "repass",
        message,
        evidence: fire.reason,
      },
    ],
    summary: `Phase ${phaseOrder} fast-path fired: ${fire.kind} (${fire.recovery})`,
    corrections: [message],
  };
}

function correctionFor(kind: FastPathKind, reason: string): string {
  switch (kind) {
    case "schema_invalid":
      // Routed to repair_retry — buildRepairPrompt will quote this verbatim.
      return `Output is not valid structured data (${reason}). Regenerate the complete output as a single well-formed document.`;
    case "hard_truncation":
      // Routed to continuation — phrasing mirrors the in-attempt
      // continuation user-message so the repair retry produces the same
      // continuation behavior the in-attempt loop would have.
      return `Output appears truncated mid-structure (${reason}). Continue exactly where you left off and ensure every section is fully closed; output the complete document with no preamble.`;
    case "empty_required":
      // Routed to repair_retry — empty output cannot be continued.
      return `Output is empty. Regenerate the complete output with all required sections present.`;
    case "provider_refusal":
      // Routed to refusal_retry — wording matches the existing refusal
      // surface so classifyCorrectionsAsExternalConstraint picks it up
      // (preserving existing retry-classification semantics).
      return `Provider refusal or upstream error (${reason}). Regenerate the complete output addressing the requested task without refusing.`;
    case "incomplete_finish":
      // Routed to continuation — phrasing again mirrors the continuation
      // user-message used by the in-attempt loop.
      return `Output ended early due to upstream length limit (${reason}). Continue exactly where you left off and ensure every required section is present.`;
  }
}
