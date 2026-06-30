// Provider-specific call parameter normalizers.
//
// These functions are the single choke-point for adapting call parameters to
// a specific model's requirements. Currently they are pass-through stubs —
// the value is the hook point: future model-generation differences (e.g. a
// new OpenAI or Anthropic model that rejects a previously-accepted parameter)
// are fixed here with no changes anywhere else in the codebase.
//
// Usage: call the provider-specific normalizer after computing effective params
// but before building the request body. Always capture and use the returned
// value — callers must build the request from normalized output, not originals.

export interface OpenAICallParams {
  maxTokens: number;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  responseFormat?: any;
}

export interface AnthropicCallParams {
  maxTokens: number;
  thinkingEnabled: boolean;
  thinkingBudget: number;
}

export interface GeminiCallParams {
  maxOutputTokens: number;
}

// Provider-safe upper bound for Gemini output tokens. The caller's requested
// maxOutputTokens is CLAMPED to this ceiling so threading the caller's value
// (parity with OpenAI/Anthropic, which already thread it) can never
// accidentally remove the safety limit by requesting an unbounded value.
// Historically Gemini calls were issued with a hardcoded 8192; this preserves
// that exact ceiling as the clamp while still letting callers request FEWER
// tokens. min(caller, safeMax) — never a blanket replacement.
export const GEMINI_SAFE_MAX_OUTPUT_TOKENS = 8192;

export function normalizeOpenAIParams(
  _model: string,
  params: OpenAICallParams,
): OpenAICallParams {
  return params;
}

export function normalizeAnthropicParams(
  _model: string,
  params: AnthropicCallParams,
): AnthropicCallParams {
  return params;
}

export function normalizeGeminiParams(
  _model: string,
  params: GeminiCallParams,
): GeminiCallParams {
  // Clamp the caller's requested output tokens to the provider-safe ceiling.
  // Invalid / non-positive / non-finite requests fall back to the safe max so
  // a bad caller value can never disable generation. This is the single
  // choke-point for Gemini output-token safety.
  const requested = params.maxOutputTokens;
  const clamped =
    Number.isFinite(requested) && requested > 0
      ? Math.min(requested, GEMINI_SAFE_MAX_OUTPUT_TOKENS)
      : GEMINI_SAFE_MAX_OUTPUT_TOKENS;
  return { maxOutputTokens: clamped };
}
