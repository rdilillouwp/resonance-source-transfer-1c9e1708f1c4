---
name: Provider 429 inner-retry stacking — FIXED
description: Three independent provider adapters were retrying 429s before the outer retry-manager could see them, bypassing Retry-After handling and jitter.
---

## The fixed pattern

All three provider adapters previously retried 429s inline before propagating to retry-manager:
- **Anthropic/Gemini**: `isTransientHttpStatus(429)` returned true → 3 inner retries at 1.5s each, then threw plain `new Error("rate limit exceeded")` — **no `.status=429`, no headers**. retry-manager's `isRateLimitError()` returned false, so it used short jitter instead of the 60s+ floor.
- **OpenAI `doCallWithRetry`**: condition `isRateLimitError(err) || isInfrastructureError(err)` — both include 429 — caused 3 inner retries at 2s/4s backoff.
- **OpenAI Replit integration loop**: explicit `isRateLimitError(err) && retry < REPLIT_RETRY_ATTEMPTS - 1` early-continue retried 429 twice before the fallback branch.

## The fix

1. **Anthropic/Gemini `isTransientHttpStatus`**: now returns false for 429 (only 5xx).
2. **Anthropic/Gemini 429 throw**: now `Object.assign(new Error(msg), { status: 429, headers: { "retry-after": retryAfterStr } })` — typed so `isRateLimitError()` recognises it and `rateLimitBackoffMs()` reads the Retry-After header.
3. **OpenAI `doCallWithRetry`**: retry condition changed to `isInfrastructureError(err) && !isRateLimitError(err)` — 5xx/network retried, 429 not.
4. **OpenAI Replit loop**: 429 early-continue block removed; 429 falls through to `isInfrastructureError` which correctly triggers the direct-key fallback.

## Invariant

Any new provider adapter MUST:
- Throw `Object.assign(new Error(msg), { status: 429, headers: { "retry-after": retryAfterStr } })` for 429s — never a plain `new Error("rate limit...")`.
- NOT retry 429 internally — let the outer retry-manager apply the 60s+ back-off.
- Only retry 5xx / network errors (isInfrastructureError without rate-limit).

**Why:** Inner 429 retries always fire within the same rate-limit window (1.5s–8s gaps vs a 60s window). They produce noise, waste time, and make the error unclassifiable by the outer retry-manager.
