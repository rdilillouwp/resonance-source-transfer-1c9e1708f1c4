---
name: Per-provider concurrency ceiling
description: How the provider-aware backpressure works and what invariants must be maintained when modifying concurrency or provider dispatch.
---

## The rule
Every upstream LLM call must pass through both the global slot gate AND the per-provider slot gate before reaching the provider API. Neither gate may be bypassed. This applies to: normal session dispatch, batch-bypass path, BYOK baseline sidecar, health probes, and offline audit scripts.

**Why:** The global throttle (8 slots) controls internal RESONANCE concurrency but allows up to 8 simultaneous calls to the same provider. Synchronized bursts (benchmark or user burst) trigger 429s when all global slots fire to OpenAI. The per-provider ceiling prevents that burst for OpenAI without reducing global throughput for other providers.

## Provider limits (as of 2026-08-01)

| Provider | Default | Env var | Rationale |
|---|---|---|---|
| openai | 3 | `MAX_AI_CONCURRENT_OPENAI` | Only provider with empirical 429 burst risk on the managed key |
| anthropic | MAX_CONCURRENT | `MAX_AI_CONCURRENT_ANTHROPIC` | Emergency/BYOK-only; tight cap causes false failures for long phases |
| gemini | MAX_CONCURRENT | `MAX_AI_CONCURRENT_GEMINI` | Same reasoning as Anthropic |
| unknown/new | MAX_CONCURRENT | `MAX_AI_CONCURRENT_DEFAULT` | No burst risk measured; don't pre-emptively cap |

**CRITICAL — do NOT tighten Anthropic, Gemini, or the default below MAX_CONCURRENT** without also raising PROVIDER_SLOT_TIMEOUT_MS well above the longest possible phase. Synthesis phases can hold a provider slot for 8–12 min. A tight cap + 3-minute timeout = false ProviderCapTimeoutError for the queued caller.

## Two separate timeouts — easy to confuse

| Constant | Env var | Default | Purpose |
|---|---|---|---|
| `QUEUE_TIMEOUT_MS` | `THROTTLE_QUEUE_TIMEOUT_MS` | 180 s (3 min) | How long a caller waits to enter the GLOBAL queue |
| `PROVIDER_SLOT_TIMEOUT_MS` | `PROVIDER_SLOT_TIMEOUT_MS` | 20 min | How long a caller waits for a PROVIDER slot AFTER already holding a global slot |

The provider slot timeout must be much longer than the global queue timeout because:
- Callers already hold a global slot when they reach the provider gate — no need to rush them out
- A synthesis phase (8–12 min) holds the provider slot the entire time
- Using QUEUE_TIMEOUT_MS (3 min) here = false failures for any call queued behind a long phase

Health probes override with explicit `acquireProviderSlot(provider, 5_000)` to fail fast.

## Call sites (all wrapped)

- `providers/index.ts` — `_dispatchWithProviderCap()` wraps `dispatchProviderCall`, both batch-bypass and normal paths
- `final-answer-synthesizer.ts` — domain classification, OpenAI synthesis, Anthropic emergency fallback
- `decision-compression.ts` — LLM compression
- `quantitative-grounding-engine.ts` — QGE enrichment
- `byok-sidecar.ts` — all three provider fetch paths (inside `withConcurrencyThrottle`)
- `provider-health.ts` — each probe function uses 5 s explicit timeout
- `scripts/audit/evidence-phase1.ts` — OpenAI audit call

## Key mechanics

- `acquireProviderSlot(provider, timeoutMs?)` — `timeoutMs` defaults to `PROVIDER_SLOT_TIMEOUT_MS`
- `ProviderCapTimeoutError` (retryable=true) — explicitly classified in `classifyProviderError` with an early-return guard before heuristic message matching
- Per-provider waiters are FIFO
- `getProviderLimit(provider)` returns effective cap (uses MAX_CONCURRENT for unknowns)
- `getProviderCapStats()` returns `{ provider: { active, limit, queued } }`
- `resetProviderCapForTesting()` drains waiter queues — call in beforeEach/afterEach

## How to apply
- Any new provider dispatch path must call `acquireProviderSlot` before the actual API call
- Any test that calls `acquireProviderSlot` without releasing MUST call `resetProviderCapForTesting` in afterEach — a leaked slot deadlocks all subsequent tests in the same module instance
- To test the timeout mechanism in tests, always pass an explicit short `timeoutMs` — never rely on the default 20-min timeout firing in a test
