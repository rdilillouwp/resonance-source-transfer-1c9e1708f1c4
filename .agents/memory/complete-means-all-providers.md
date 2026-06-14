---
name: Universal provider normalization — param-normalizer hook
description: param-normalizer.ts is the single choke-point for per-model parameter adaptation across all three providers; callers must pass real params and use the return value
---

## Rule
`server/lib/runtime/providers/param-normalizer.ts` exports three typed normalizer functions:
- `normalizeOpenAIParams(model, { maxTokens, responseFormat })` → `OpenAICallParams`
- `normalizeAnthropicParams(model, { maxTokens, thinkingEnabled, thinkingBudget })` → `AnthropicCallParams`
- `normalizeGeminiParams(model, { maxOutputTokens })` → `GeminiCallParams`

Each provider calls its own normalizer immediately after computing effective params and uses the returned value to build the request body. Passing `{}` or discarding the return value defeats the hook.

**Why:** When a new model generation rejects a previously-accepted parameter, the fix belongs here — not scattered across provider files or benchmark scripts. The hook is present in all three providers so the change is guaranteed to apply system-wide.

**How to apply:**
- When adding a new provider call, call the matching normalizer with real computed params and destructure the result for the request body.
- When a new model adds a parameter restriction (e.g. drops `temperature`, renames `max_tokens`), add a conditional to the matching normalizer — one edit, applies everywhere.
- Do NOT import `SynthesisJsonResponseFormat` from `openai.ts` into `param-normalizer.ts` — that creates a circular dependency. Use `any` for the responseFormat type in `OpenAICallParams`.

## Mass-replacement pattern
When replacing hardcoded model strings across `server/lib/runtime/`:
1. Run sed to replace the string literal
2. Use the Python import-injection script to add the import
3. Always run `tsc --noEmit` immediately after — the injector can misplace an import inside a multi-line `import {` block if the last `import ` line is the opening of a multi-line import
