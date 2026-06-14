---
name: OpenAI model defaults — single source of truth
description: All OpenAI model strings must come from model-defaults.ts; never hardcode versioned strings
---

## Rule
`server/lib/runtime/providers/model-defaults.ts` exports:
- `OPENAI_DEFAULT_MODEL = "gpt-4o"` — for standard capability calls
- `OPENAI_MINI_MODEL = "gpt-5-mini"` — for fast/cheap calls (judge, scoring, compression)

Every file in `server/lib/runtime/` that calls OpenAI must import from this module — never use a bare string literal for the model name.

**Why:** Model strings have been mass-migrated twice (gpt-5 → gpt-4o, gpt-4o-mini → gpt-5-mini). A single import prevents recurrence and makes future migrations a single-file change.

**How to apply:**
- When adding a new `callOpenAI(messages, MODEL, ...)` call, import from model-defaults.ts
- When reviewing code that adds OpenAI calls, grep for `"gpt-` to catch any literals
- Benchmark scorer scripts also import OPENAI_MINI_MODEL from the same module (3-level relative path)
- The Python import-injection script used during mass replacements inserts AFTER the last `import ` line — but multi-line import blocks (`import {` ... `} from`) contain intermediate lines that start with spaces, not `import `. The script correctly identifies the last `import`-prefixed line, which may be the opening of a multi-line block. Always run `tsc --noEmit` after a mass import injection to catch misplaced imports.

## Param normalizer hook
`server/lib/runtime/providers/param-normalizer.ts` exports three stub functions:
- `normalizeOpenAIParams(model, params)` — called in `doCall` in openai.ts
- `normalizeAnthropicParams(model, params)` — called in `callAnthropic` in anthropic.ts
- `normalizeGeminiParams(model, params)` — called in `callGemini` in gemini.ts

Currently pass-through stubs; future model-generation parameter differences are fixed here.

## json_schema guard in doCall (openai.ts)
`isReasoningUnsupportedError(error, model)` checks: status 400 + message includes "unsupported" + model matches `/^(o[1-9]|gpt-5)/i`. On match, `doCall` retries once without responseFormat. This handles reasoning models (o-series, gpt-5*) that reject json_schema structured output.
