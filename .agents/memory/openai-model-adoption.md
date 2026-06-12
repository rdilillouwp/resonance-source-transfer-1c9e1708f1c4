---
name: OpenAI model adoption waterfall
description: probeOpenAI() now waterfalls through OPENAI_MODEL_PRIORITY and patches PROVIDER_DEFAULT_MODELS.openai, mirroring Anthropic's adoption pattern
---

## Rule
`probeOpenAI()` in `server/lib/provider-health.ts` must try fallback models when the preferred model (gpt-5) is unavailable with the configured key.

**Why:** The managed Replit integration key and direct OpenAI key may not have access to gpt-5/gpt-5-mini. Without adoption, the runtime kept calling the inaccessible model and every session failed with `provider_unavailable`.

**How to apply:**
- `OPENAI_MODEL_PRIORITY`: gpt-5 → gpt-5-mini → gpt-4o → gpt-4o-mini → gpt-4-turbo → gpt-4
- `listOpenAIModels()` calls `GET /v1/models`, filters to gpt-* models for discovery pre-filter
- `probeOpenAISingleModel()` probes one model, returns `{ok, noAccess, modelNotFound}`
- On `noAccess` (401/403) → stop immediately, key is broken
- On `modelNotFound` / network failure → try next candidate
- First working candidate is adopted: `PROVIDER_DEFAULT_MODELS.openai = candidate`
- Reprobe every 10 minutes via `provider-health-reprobe` worker

Production verified: adopted `gpt-4o` when `gpt-5` unavailable; same probe cycle adopts Anthropic too.
