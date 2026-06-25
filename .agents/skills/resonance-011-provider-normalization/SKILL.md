---
name: resonance-011-provider-normalization
description: Load when modifying provider calls, model parameter handling, provider failover logic, or model name constants.
---

# RESONANCE Provider Normalization

## Purpose
Governs all changes to AI provider integration: parameter normalization, model name constants, failover policy, and per-model adaptation.

## When To Invoke
- Adding or modifying provider API calls
- Adding or changing model parameter handling
- Modifying failover logic
- Changing model name constants

## When Not To Invoke
- For purely synthesis-level changes that don't touch provider calls
- For UI changes with no provider impact

## Required Reading Before Action
- `.agents/memory/complete-means-all-providers.md`
- `.agents/memory/model-defaults-single-source.md`
- `.agents/memory/anthropic-failover-policy.md`
- `.agents/memory/anthropic-restricted-models.md`
- `.agents/memory/track1-scorer-gpt5mini-compat.md`
- `.agents/memory/openai-model-adoption.md`
- `resonance-engineering-os/11_RUNTIME_REASONING_PROTOCOL.md`

## Relevant Files To Inspect
- `server/lib/runtime/providers/param-normalizer.ts` — SSOT for parameter adaptation
- `server/lib/runtime/providers/model-defaults.ts` — SSOT for model name constants
- `server/lib/runtime/providers/openai.ts`
- `server/lib/runtime/providers/anthropic.ts`
- `server/lib/runtime/providers/gemini.ts`

## File Ownership Classification

| Category | Files |
|----------|-------|
| OWNED FILES | `param-normalizer.ts`, `model-defaults.ts`, provider integration files (`openai.ts`, `anthropic.ts`, `gemini.ts`) |
| SAFE TO MODIFY | Provider integration files for new model support |
| READ ONLY | Synthesis files that call providers (call sites, not the normalizer) |
| REQUIRES HUMAN APPROVAL | Any change to Anthropic failover trigger conditions; any model adoption priority list change; any removal of a provider |

## Core Invariants
1. All model strings must come from `model-defaults.ts` — `OPENAI_DEFAULT_MODEL="gpt-4o"`, `OPENAI_MINI_MODEL="gpt-5-mini"` — never a bare versioned string literal elsewhere
2. `param-normalizer.ts` is the SSOT for per-model parameter adaptation — all per-model fixes go here only
3. Callers must pass real params to normalizer AND use the return value — empty object input defeats the hook
4. Anthropic failover is emergency/BYOK-only — transient OpenAI errors must NOT trigger it; two choke-points: `retry-manager.ts` + `final-answer-synthesizer.ts`
5. `gpt-5-mini` requires `max_completion_tokens` (not `max_tokens`) and rejects `temperature`
6. Restricted Anthropic models (claude-fable-5/mythos) appear in API model list but return HTTP 404 — filter by `ANTHROPIC_RESTRICTED_FAMILIES`

## Downstream Consumers
- **All synthesis calls** — every LLM call in synthesis passes through param normalizer
- **Benchmark scoring calls** — scorer uses same provider infrastructure
- **Failover logic** — monitors provider error types to decide failover
- **Model adoption probe** — discovers available models at startup
- **Feature flags** — BYOK flags determine which provider is available for a session
- **Cost tracking** — provider call costs are tracked by provider; wrong failover burns quota

## Required Search Procedure
```bash
# Confirm no bare model strings outside model-defaults.ts
grep -rn '"gpt-4o"\|"gpt-5"\|"claude-3"\|"gemini-' server/lib/runtime/ | grep -v model-defaults | grep -v node_modules | head -20

# Confirm normalizer is called with real params
grep -rn "normalizeOpenAIParams\|normalizeAnthropicParams\|normalizeGeminiParams" server/lib/runtime/ | head -10

# Confirm Anthropic failover choke-points
grep -rn "anthropic\|failover\|BYOK" server/lib/runtime/providers/anthropic.ts | head -20

# Confirm restricted model filtering
grep -n "ANTHROPIC_RESTRICTED_FAMILIES\|restricted" server/lib/runtime/providers/anthropic.ts | head -10
```

## Implementation Rules
- Import model names from `model-defaults.ts` — never a bare versioned string
- Call the matching normalizer with real params and use the returned value
- Anthropic failover only: credits exhausted OR BYOK-Anthropic session — no other trigger
- When a new model adds param restrictions: add conditional to matching normalizer — one edit, applies everywhere

## Verification Hierarchy
```
Level 1 — COMPILATION: npx tsc --noEmit → exit 0 (catches bare string literals via type checking if typed correctly)
Level 2 — OWNED UNIT TESTS: Normalizer unit tests → all pass (test param transformation for each model)
Level 3 — INTEGRATION TESTS: Provider call integration test → params normalized correctly
Level 4 — REGRESSION TESTS: Test new model string imported from model-defaults (grep check); test normalizer called with real params
Level 5 — GOLDEN CASES: N/A
Level 6 — BENCHMARKS AFFECTED: Note if judge model changed (scorer uses same infrastructure)
Level 7 — DOCUMENTATION: Update model-defaults.ts comments for new constants
Level 8 — COMPLETION REPORT: Document all new model constants, normalizer changes, failover behavior
```

## Required Documentation Updates
- Update `model-defaults.ts` comments if new model constants added
- If Anthropic failover conditions change, update `anthropic-failover-policy.md` memory

## Common Wrong Fixes

❌ **Adding a bare model string literal in the file using the model**
Even a single `"gpt-4o"` string literal in a non-`model-defaults.ts` file is a SSOT violation. When the model name changes, this literal will not be updated.

❌ **Passing `{}` to the param normalizer**
An empty params object defeats the normalizer entirely. Pass the real computed params and use the returned normalized params.

❌ **Adding Anthropic failover for `503` or timeout errors from OpenAI**
These are transient errors. The correct response is to retry OpenAI. Failing over to Anthropic burns expensive quota on problems that will resolve themselves.

❌ **Using `max_tokens` for gpt-5-mini**
`gpt-5-mini` rejects `max_tokens` and requires `max_completion_tokens`. Using the wrong parameter causes the call to fail.

❌ **Adding a new model without updating the normalizer**
If the new model has parameter restrictions (like gpt-5-mini rejecting `temperature`), those restrictions must be added to the normalizer. Otherwise every caller silently passes invalid params.

## Forbidden Shortcuts
- Do not hardcode model version strings
- Do not bypass the param normalizer
- Do not add Anthropic failover for non-emergency cases

## Completion Checklist
- [ ] All model strings from `model-defaults.ts`
- [ ] Param normalizer called with real params, return value used
- [ ] Anthropic failover restricted to emergency/BYOK
- [ ] `gpt-5-mini` uses `max_completion_tokens`, no `temperature`
- [ ] `npx tsc --noEmit` exits 0

## Completion Report Requirements
Document any new model names added, any normalizer changes, and failover behavior changes.
