---
name: Phase timing accumulator pattern
description: How phase sub-component timing (LLM, validation, backoff) is captured without threading through RetryResult return types.
---

# Phase timing accumulator pattern

## The rule
Timing segments for a single `executeWithRetry` call are captured via a mutable
object `{ llmMs: number; validationMs: number; backoffMs: number }` passed by
reference as the optional third argument. The caller (`phase-executor.ts`)
creates the accumulator, passes it, and reads the populated values after the
call returns. No changes to `RetryResult` or its many return statements were
needed.

## Capture sites inside executeWithRetry
- **LLM**: `const _llmCallStart = Date.now()` before `withCallTimeout`, `_timingAcc.llmMs += Date.now() - _llmCallStart` after
- **Validation**: `const _validationStart = Date.now()` before `validatePhaseOutput`, accumulate after
- **Backoff**: `_timingAcc.backoffMs += backoffMs` before `sleepMs(backoffMs)` — two paths: `failover_exhausted` and `no_failover`

## Consumption in phase-executor.ts
```typescript
const _timingAcc = { llmMs: 0, validationMs: 0, backoffMs: 0 };
const retryResult = await withCallTimeout(
  () => executeWithRetry(ctx, phaseExec.id, _timingAcc),
  timingBudget,
  phase.id,
);
// phaseTimings construction:
llm_duration_ms: _timingAcc.llmMs > 0 ? _timingAcc.llmMs : null,
validation_duration_ms: _timingAcc.validationMs > 0 ? _timingAcc.validationMs : null,
retry_backoff_ms: _timingAcc.backoffMs > 0 ? _timingAcc.backoffMs : null,
```

## Limitation
`llm_duration_ms` includes provider slot queue wait — the queue wait is NOT
separated from LLM generation time. Separating requires changes to the
providers/index.ts return shape (deferred: needs real timing data to justify
the complexity).

**Why:** Extending `RetryResult` would require updating ~5 return statements at
the bottom of the 2300-line `executeWithRetry` function. The accumulator
pattern avoids that churn while still delivering the measurement data.
