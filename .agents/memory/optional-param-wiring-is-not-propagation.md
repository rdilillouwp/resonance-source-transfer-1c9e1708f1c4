---
name: Optional-param wiring is not propagation
description: How to verify a claimed "X now consults canonical value Y" change actually changes runtime behavior, not just a function signature.
---

A function can gain a new optional parameter, use it correctly internally, pass tsc, and even
be covered by a "structural audit" test that regex-checks the source for the new parameter/logic
— while remaining 100% inert in production, because no real call site was ever updated to supply
a non-default value.

**Why:** additive/optional-parameter changes are deliberately chosen (by task authors and
executing agents alike) specifically because they're safe — they can't break existing behavior.
That safety property is exactly what makes them easy to over-claim as "done": the diff looks like
real wiring, the audit test passes, but grepping the callers shows every call site still invokes
the old, shorter signature.

**How to apply:** when verifying any "propagates canonical object into consumer Z" claim, don't
stop at reading Z's new signature or an audit test that only checks the signature/pattern exists.
Grep every call site of Z repo-wide and check whether at least one live (non-test) call site
actually supplies the new parameter with a real, non-null-by-default value. If zero call sites do,
the wiring is dead code regardless of how correct the internal logic is or how many audit tests
reference it structurally.

## externalSignal — fully wired (Task #2516)

All direct provider call sites now receive an AbortSignal:

**`providers/index.ts`** — central dispatch; always passed `signal` from callers ✓

**`final-answer-synthesizer.ts` (synthesis rungs)** — `callSynthesis` uses `buildSynthesisCallSignal`
  which reads from `synthesisAbortStorage` (set by `runLadderRung`) and composes with per-call
  timeout ✓ (lines ~5154, ~5175, ~5207)

**`final-answer-synthesizer.ts:3895` (PAR domain classifier)** — `classifyPersonalAdvisoryDomainViaLLM`
  now uses `buildSynthesisCallSignal(8_000)` instead of a bare local AbortController.
  Picks up the enclosing `runLadderRung` wall-clock signal from `synthesisAbortStorage` ✓

**`decision-compression.ts:347`** — `compressDecisionOutput` now accepts
  `options.externalSignal?: AbortSignal` and composes it with the 30s local timeout.
  Wired from `finalizeSession`'s `finalizeCtx.externalSignal` ✓

**`quantitative-grounding-engine.ts:892`** — `_runStructuredModelLLM` passes `externalSignal`
  to `callOpenAI`. `runQuantitativeGroundingPhase` args now include `externalSignal` threaded from
  `finalizeSession`'s `finalizeCtx.externalSignal` ✓

## End-to-end abort path (advanceSession flow)

```
HTTP handler (has client signal)
  → advanceSession(signal)
  → advanceSessionInner(signal)
  → finalizeSession(finalizeCtx={ externalSignal: signal })
      → runQuantitativeGroundingPhase({ externalSignal })
          → _runStructuredModelLLM(externalSignal)
              → callOpenAI(..., externalSignal) ✓
      → compressDecisionOutput(..., { externalSignal })
          → callOpenAI(..., abortController.signal [composed with externalSignal]) ✓
      → synthesizeFinalAnswer → runLadderRung [sets synthesisAbortStorage with wallController]
          → classifyPersonalAdvisoryDomainViaLLM
              → buildSynthesisCallSignal(8_000) [reads synthesisAbortStorage] ✓
          → callSynthesis → buildSynthesisCallSignal → callOpenAI/callAnthropic ✓
```

## Remaining gap (not in scope of Task #2516)

`runSessionToCompletionInner` (PC:10261) has no signal parameter — it calls `finalizeSession`
with no `externalSignal`. This path is used for full-protocol batch sessions, not the interactive
`advanceSession` flow that drives real-time sessions. A follow-up task should thread the signal
through `runSessionToCompletion` for completeness.
