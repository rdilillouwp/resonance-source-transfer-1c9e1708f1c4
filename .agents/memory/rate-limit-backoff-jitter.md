---
name: Rate-limit backoff jitter — upward-only, 0-15s
description: rateLimitBackoffMs() now adds 0-15s upward-only jitter. RATE_LIMIT_BACKOFF_FLOOR_MS and RATE_LIMIT_BACKOFF_MAX_MS are exported.
---

## The change

`rateLimitBackoffMs` in `server/lib/runtime/retry-manager.ts` now adds upward-only jitter:
```typescript
const jitterMs = Math.floor(Math.random() * 15_000); // 0–15s
return Math.min(baseMs + jitterMs, RATE_LIMIT_BACKOFF_MAX_MS);
```

**Why upward-only:** The Retry-After header specifies a minimum wait. Downward jitter could cause retries to fire before the rate-limit window resets, negating the back-off entirely.

## Constants are now exported

`RATE_LIMIT_BACKOFF_FLOOR_MS = 60_000` and `RATE_LIMIT_BACKOFF_MAX_MS = 90_000` are now exported from retry-manager.ts (previously unexported, tests got `undefined`).

## Invariant

Three sessions hitting 429 simultaneously now retry at [60s, 75s] uniform instead of all at exactly 60s. Tests verify spread > 1s across 60 samples.
