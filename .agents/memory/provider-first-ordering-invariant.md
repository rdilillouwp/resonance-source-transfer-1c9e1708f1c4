---
name: Provider-first ordering invariant
description: Every billable LLM call site must acquire a provider slot BEFORE acquiring a global execution slot. Violated order causes cross-provider starvation.
---

## The rule

At every billable LLM call site, the correct sequence is:

```typescript
const _rel = await acquireProviderSlot(provider);
try {
  return await withConcurrencyThrottle(() => callProvider(...), { signal, ... });
} finally {
  _rel();
}
```

`acquireProviderSlot` MUST be called and return BEFORE `withConcurrencyThrottle` is called. A caller only occupies a global execution slot once it has a guaranteed provider slot.

**Why:** If `withConcurrencyThrottle` is called first, a session can hold a global execution slot while waiting for a saturated provider. This strands other sessions using a different provider (Anthropic, Gemini, BYOK), causing cross-provider starvation.

**How to apply:** Any new LLM call that uses `withConcurrencyThrottle` must follow this pattern. Review final-answer-synthesizer.ts (3 sites: lines ~3933, ~5235, ~5274), decision-compression.ts, quantitative-grounding-engine.ts, byok-sidecar.ts, web-grounding.ts for reference implementations.

## Signal wiring

- `externalSignal` is passed to `withConcurrencyThrottle` via `meta.signal`, not to `callProvider` directly (except where callProvider already has its own abort controller).
- A pre-aborted signal causes `QueueAbortError` at `withConcurrencyThrottle` — `callProvider` is NEVER reached. Tests must not assert `callProvider` was called for a pre-aborted signal.

## Scope of fix

Files fixed: final-answer-synthesizer.ts (PAR classifier + primary synthesis + Anthropic fallback), decision-compression.ts, quantitative-grounding-engine.ts, byok-sidecar.ts, web-grounding.ts (both search paths).

Coverage verified by: tests/unit/scheduler-provider-first-e2e.test.ts (16 tests).
