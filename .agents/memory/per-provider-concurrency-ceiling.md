---
name: Per-provider concurrency ceiling
description: How the provider-aware backpressure works and what invariants must be maintained when modifying concurrency or provider dispatch.
---

## The rule
Every upstream LLM call must pass through both the global slot gate AND the per-provider slot gate before reaching the provider API. Neither gate may be bypassed.

**Why:** The global throttle (8 slots) controls internal RESONANCE concurrency correctly, but allows up to 8 simultaneous calls to the same provider. The Replit-managed OpenAI key triggers 429s when 3+ sessions start synchronously (benchmark or burst pattern), because all 8 slots can fire simultaneously to OpenAI. The per-provider ceiling prevents that burst without reducing global throughput for other providers.

## Implementation (as of 2026-08-01)

**Enforcement point:** `acquireProviderSlot(provider)` in `server/lib/runtime/concurrency-throttle.ts`

Called inside `_dispatchWithProviderCap()` in `server/lib/runtime/providers/index.ts`, which wraps `dispatchProviderCall`. This wrapper is used in BOTH:
- The batch-bypass path: `_batchTokenRelease !== null ? () => _dispatchWithProviderCap() : ...`
- The normal queue path: `withConcurrencyThrottle(() => _dispatchWithProviderCap(), ...)`

The `coalesceInFlight` call runs OUTSIDE `_dispatchWithProviderCap`, so coalesced waiters never acquire a provider slot — only the originating call does.

## Defaults and env vars

| Provider | Default | Env var |
|---|---|---|
| openai | 3 | `MAX_AI_CONCURRENT_OPENAI` |
| anthropic | MAX_CONCURRENT | `MAX_AI_CONCURRENT_ANTHROPIC` |
| gemini | MAX_CONCURRENT | `MAX_AI_CONCURRENT_GEMINI` |

All limits clamped to [1, MAX_CONCURRENT]. Setting a value ≥ MAX_CONCURRENT effectively disables the sub-limit.

## Key mechanics

- `acquireProviderSlot` is acquired **after** the global slot (either via batch token or withConcurrencyThrottle). The caller **holds the global slot while waiting** for the provider slot — this creates natural backpressure on the global queue.
- `ProviderCapTimeoutError` (retryable=true) is thrown when provider waiter queue exceeds QUEUE_TIMEOUT_MS. The retry manager treats it identically to QueueTimeoutError.
- Per-provider waiters are FIFO (global priority was already honoured before reaching the provider gate).
- `getProviderCapStats()` returns `{ provider: { active, limit, queued } }` for observability.

## How to apply
- Any new provider dispatch path (new provider added, new call site in providers/index.ts) must call `acquireProviderSlot` before the actual API call, inside `coalesceInFlight`'s fn callback.
- Any changes to `dispatchProviderCall` that add a new call site must go through `_dispatchWithProviderCap`.
- New providers default to MAX_CONCURRENT (no sub-limit) unless explicitly configured.
- If MAX_AI_CONCURRENT_SESSIONS is lowered below 3, PROVIDER_LIMITS.openai is automatically clamped down too (readEnvInt max=MAX_CONCURRENT).
