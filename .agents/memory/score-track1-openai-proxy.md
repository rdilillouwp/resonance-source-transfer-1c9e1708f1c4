---
name: score-track1.ts OpenAI proxy endpoint
description: The Track 1 scoring script must be patched to use Replit's AI integration proxy instead of api.openai.com directly.
---

## The Rule
`score-track1.ts` hardcodes `https://api.openai.com/v1/chat/completions`. Replit's AI integration proxy is at `http://localhost:1106/modelfarm/openai/chat/completions` — note: NO `/v1/` prefix, and HTTP not HTTPS.

## Why
`AI_INTEGRATIONS_OPENAI_API_KEY` is a Replit-proxied key, not a raw OpenAI key. Direct calls to `api.openai.com` with this key return "You didn't provide an API key." The proxy endpoint also does not accept `/v1/chat/completions` — it returns `INVALID_ENDPOINT`.

## How to Apply
1. Add `import * as http from "http"` to the scorer
2. In `httpPost()`, detect protocol: `const transport = urlObj.protocol === "http:" ? http : https`
3. Add `OPENAI_COMPLETIONS_URL` override: `const openaiUrl = process.env.OPENAI_COMPLETIONS_URL ?? "https://api.openai.com/v1/chat/completions"`
4. Run scoring with: `OPENAI_COMPLETIONS_URL=${AI_INTEGRATIONS_OPENAI_BASE_URL}/chat/completions OPENAI_API_KEY=$AI_INTEGRATIONS_OPENAI_API_KEY ANTHROPIC_API_KEY=$Anthropic_API`
5. Anthropic key `$Anthropic_API` works directly with `api.anthropic.com` — no proxy needed
