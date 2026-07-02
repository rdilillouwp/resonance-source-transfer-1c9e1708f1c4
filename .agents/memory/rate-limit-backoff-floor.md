---
name: Rate-limit (429) backoff floor — 60s minimum
description: OpenAI 429s require a 60s minimum backoff; the 8s RETRY_BACKOFF_MAX_MS ceiling causes all retries to fire inside the same window and also 429.
---

## Rule

When a phase call returns a rate-limit error (HTTP 429 / `RateLimitError`), the retry backoff must be at least 60 seconds — not the standard 8s ceiling used for other transient errors. The provider's `Retry-After` response header gives the exact wait; 60s is the floor when the header is absent.

**Why:** OpenAI rate-limit windows reset on 60s boundaries. The standard `RETRY_BACKOFF_MAX_MS = 8_000` causes retries at ~1s, ~2s, ~4s (all within the same window) → all 429 → `retryExhausted = true` → artifact rejected. Under concurrent benchmark load (4 sessions × 12 phases each), this hits the RPM ceiling predictably and kills required phases. Auto-fill budget doesn't help — this is throughput, not credit exhaustion.

**How to apply:**
- `isRateLimitError(error)` — checks `error.constructor.name === "RateLimitError"` or `error.status === 429` (cast through `unknown` to avoid TS overlap error: `(error as unknown as Record<string, unknown>).status`).
- `rateLimitBackoffMs(error)` — reads `error.headers?.get("retry-after")` (Headers object) or `error.headers?.["retry-after"]` (plain object), parses seconds, clamps to `RATE_LIMIT_BACKOFF_MAX_MS = 90_000`. Falls back to `RATE_LIMIT_BACKOFF_FLOOR_MS = 60_000`.
- Both backoff call sites in retry-manager.ts (`failover_exhausted` and `no_failover` paths) must use: `isRateLimitError(error) ? rateLimitBackoffMs(error) : retryBackoffDelayMs(attempt)`.
- `BENCH_DISABLE_RETRY_BACKOFF` kill-switch still governs both paths.

## NOT universal (confirmed 2026-07-02 audit)

The 60s floor only lives in `retry-manager.ts`'s own two call sites. Each provider file has its own independent lower-level HTTP-retry loop that never adopted it: `providers/openai.ts` (~4s ceiling, Replit-managed-integration retry), `providers/anthropic.ts` (1.5s fixed `ANTHROPIC_RETRY_BACKOFF_MS`), `providers/gemini.ts` (1.5s fixed `GEMINI_RETRY_BACKOFF_MS`). Scripts also have their own ad hoc backoff: `scripts/benchmarks/competitive/collect-track2.ts` (30s ceiling), `scripts/parallel-showcase-run.ts` (6s), `scripts/diag-1769-phase-ac.ts` (8s), `scripts/qa/run-buyer-persona-safe.ts` (30s fixed). Any "the 60s floor is universal" assumption is false until these are wired to `isRateLimitError`/`rateLimitBackoffMs` too.
