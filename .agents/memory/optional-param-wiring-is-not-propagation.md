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

## externalSignal — resolved case (QGE) and intentional exceptions

**QGE (resolved):** `quantitative-grounding-engine.ts:892` — `callOpenAI` now receives
`externalSignal` threaded from `runQuantitativeGroundingPhase`'s args. This was the only site
with NO abort signal at all.

**Intentional exceptions (own internal AbortController):**
- `decision-compression.ts:347` — creates its own `AbortController` for a timeout-based abort.
  Does not need the client-disconnect `externalSignal` since this is a bounded sub-call.
- `final-answer-synthesizer.ts:3891` — same pattern; internal abort for timeout control.

**Already wired (session-level signals):**
- `final-answer-synthesizer.ts:5171` — passes `openaiCallSignal.signal` (combines timeout + external).
- `final-answer-synthesizer.ts:5203` — passes `anthropicCallSignal.signal` (same pattern).
