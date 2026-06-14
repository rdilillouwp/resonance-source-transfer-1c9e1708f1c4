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
  return params;
}
