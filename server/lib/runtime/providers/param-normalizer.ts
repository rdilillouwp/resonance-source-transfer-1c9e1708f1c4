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

export type OpenAIReasoningEffort = "minimal" | "low" | "medium" | "high";

export interface OpenAICallParams {
  maxTokens: number;
  reasoningEffort?: OpenAIReasoningEffort;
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

function isOpenAIReasoningFamily(model: string): boolean {
  const lower = model.toLowerCase();
  return lower.startsWith("gpt-5") || /^o[1-9](?:-|$)/.test(lower);
}

export const OPENAI_REASONING_MIN_COMPLETION_TOKENS = (() => {
  const parsed = Number(process.env.OPENAI_REASONING_MIN_COMPLETION_TOKENS ?? "512");
  return Number.isFinite(parsed) && parsed > 0 ? Math.floor(parsed) : 512;
})();

export function normalizeOpenAIParams(
  model: string,
  params: OpenAICallParams,
): OpenAICallParams {
  // gpt-5 / o-series models consume max_completion_tokens across hidden
  // reasoning plus visible output. Tiny helper budgets (20/30 tokens) can
  // therefore yield HTTP 200 with an empty visible response even though the
  // model is perfectly reachable. Runtime strongest-first routing only works
  // if the strongest model is given enough budget to emit the requested short
  // answer. Apply one central floor instead of teaching every classifier and
  // validator about model-generation quirks.
  if (!isOpenAIReasoningFamily(model)) return params;

  const maxTokens = Math.max(
    params.maxTokens,
    OPENAI_REASONING_MIN_COMPLETION_TOKENS,
  );

  // For tiny classification/validation prompts, using the strongest model with
  // its default medium reasoning can consume the entire completion allowance
  // before emitting visible text. Keep the strongest model first, but ask it to
  // use minimal reasoning for short-budget helper calls. Larger synthesis and
  // phase calls retain the provider default unless the caller explicitly sets
  // a reasoning effort.
  const reasoningEffort = params.reasoningEffort ??
    (params.maxTokens <= OPENAI_REASONING_MIN_COMPLETION_TOKENS ? "minimal" : undefined);

  return { ...params, maxTokens, reasoningEffort };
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
