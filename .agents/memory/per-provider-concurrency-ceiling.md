---
name: Per-provider concurrency ceiling
description: How the provider-aware backpressure works and what invariants must be maintained when modifying concurrency or provider dispatch.
---

## The rule
Every upstream LLM call must pass through both the global slot gate AND the per-provider slot gate before reaching the provider API. Neither gate may be bypassed. This applies to: normal session dispatch, batch-bypass path, BYOK baseline sidecar, health probes, and offline audit scripts.

**Why:** The global throttle (8 slots) controls internal RESONANCE concurrency but allows up to 8 simultaneous calls to the same provider. Synchronized session bursts (benchmark or user burst) trigger 429s when all global slots fire to the same provider. The per-provider ceiling prevents that burst without reducing global throughput for other providers.

## Implementation (as of 2026-08-01)

**Enforcement point:** `acquireProviderSlot(provider, timeoutMs?)` in `server/lib/runtime/concurrency-throttle.ts`

Called inside `_dispatchWithProviderCap()` in `server/lib/runtime/providers/index.ts`, which wraps `dispatchProviderCall`. Used in BOTH:
- The batch-bypass path: `_batchTokenRelease !== null ? () => _dispatchWithProviderCap() : ...`
- The normal queue path: `withConcurrencyThrottle(() => _dispatchWithProviderCap(), ...)`

**Direct-call sites also wrapped** (each holds a global slot AND provider slot):
- `final-answer-synthesizer.ts`: domain classification, OpenAI synthesis, Anthropic emergency fallback
- `decision-compression.ts`: LLM compression call
- `quantitative-grounding-engine.ts`: QGE enrichment call
- `byok-sidecar.ts`: all three provider fetch paths (inside `withConcurrencyThrottle`)
- `scripts/audit/evidence-phase1.ts`: OpenAI audit call

**Health probes** (`server/lib/provider-health.ts`): use `acquireProviderSlot(provider, 5_000)` with 5-second timeout; `ProviderCapTimeoutError` → returns `rate_limited` result immediately without blocking live sessions.

## Defaults and env vars

| Provider | Default | Env var |
|---|---|---|
| openai | 3 | `MAX_AI_CONCURRENT_OPENAI` |
| anthropic | 2 | `MAX_AI_CONCURRENT_ANTHROPIC` |
| gemini | 2 | `MAX_AI_CONCURRENT_GEMINI` |
| unknown/new | 2 | `MAX_AI_CONCURRENT_DEFAULT` |

All limits clamped to [1, MAX_CONCURRENT]. Setting a value ≥ MAX_CONCURRENT effectively disables the sub-limit.

`getProviderLimit(provider)` returns the effective limit (uses DEFAULT_PROVIDER_CAP for unknowns) — use for test inspection.

## Key mechanics

- `acquireProviderSlot` is acquired **after** the global slot. The caller **holds the global slot while waiting** for the provider slot — backpressure propagates to the global queue.
- `timeoutMs` param (optional): defaults to QUEUE_TIMEOUT_MS (180 s); health probes pass 5_000 ms.
- `ProviderCapTimeoutError` (retryable=true) is thrown on timeout. **Explicitly classified as retryable** in `classifyProviderError` (providers/index.ts) with an early-return guard before the message heuristics.
- Per-provider waiters are FIFO (global priority was already honoured before reaching the provider gate).
- `getProviderCapStats()` returns `{ provider: { active, limit, queued } }` for observability.
- `resetProviderCapForTesting()` drains waiter queues — call in beforeEach/afterEach for provider-cap tests.

## How to apply
- Any new provider dispatch path must call `acquireProviderSlot` before the actual API call, inside `coalesceInFlight`'s fn callback.
- Any new direct `callOpenAI`/`callAnthropic`/`callGemini` call site must wrap with `withConcurrencyThrottle` + `acquireProviderSlot`.
- BYOK sidecar uses the provider name from the `ByokProvider` parameter.
- New unknown providers default to DEFAULT_PROVIDER_CAP (2) automatically — no explicit configuration required.
