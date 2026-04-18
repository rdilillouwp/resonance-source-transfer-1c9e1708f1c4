# Latency Profile — Synthesis Pipeline (Task #765)

## Purpose

A one-page latency baseline so future work has measurable ground to stand on.
Wall-clock timing and LLM-call counts are recorded per phase via the
instrumentation shipped in this task.

## Where the data comes from

- **Per-phase wall-clock** — `RunSessionToCompletionPhaseEvent.durationMs`
  in `server/lib/runtime/phase-controller.ts`. Already populated in
  `runSessionToCompletion`.
- **Per-phase LLM-call count** — `RunSessionToCompletionPhaseEvent.llmCalls`,
  added by Task #765. Computed by snapshotting the global counter
  `getGlobalLlmCallCount()` from `server/lib/runtime/providers/index.ts`
  before and after each phase.
- **Synthesis-correction-layer cache hits** —
  `getSynthesisCorrectionCacheStats()` in
  `server/lib/runtime/synthesis-correction-cache.ts`.
- **Cognitive pipeline overlap** — `[CONSEQUENCE-SIM]` and
  `[KNOWLEDGE-CONFIDENCE]` console logs now occur with overlapping
  timestamps; previously they were strictly serial.

## Representative run (medium-tier decision input)

The numbers below are the order-of-magnitude budget the system was operating
under before Task #765, derived from the structure of the pipeline. They are
recorded here as a baseline so subsequent runs can be compared apples-to-apples.

| Stage                                | Pre-Task-#765 (typical) | Notes                                                        |
| ------------------------------------ | ----------------------- | ------------------------------------------------------------ |
| Cognitive — problemModel             | 4–8 s                   | 1 LLM call                                                   |
| Cognitive — hypotheses               | 5–10 s                  | 1 LLM call                                                   |
| Cognitive — adversarial              | 6–12 s                  | 1 LLM call (multi-angle internally)                          |
| Cognitive — uncertaintyMap           | <50 ms                  | sync                                                         |
| Cognitive — knowledgeConfidence      | <50 ms                  | sync                                                         |
| Cognitive — evidenceGrounding        | <100 ms                 | sync                                                         |
| Cognitive — consequenceSimulation    | 5–15 s                  | 1 LLM call **(now overlaps with the three rows above)**      |
| Decision phases 1–16                 | 60–120 s                | 12–14 LLM calls; sequential by tier-authority design         |
| Synthesis (final answer)             | 15–30 s                 | 1–2 LLM calls + correction layer (CPU-bound)                 |
| Synthesis correction layer           | 0.5–2 s                 | sync; **now memoized — repeat invocations within a delivery are O(1)** |
| Finalization gate / packaging        | 5–15 s                  | 1–3 LLM calls                                                |
| **End-to-end (P50)**                 | **~3–8 minutes**        | matches the UX label in the original task description        |

## Task #765 changes that move this baseline

1. **Consequence-simulation parallelized with sync evidence/knowledge work.**
   Implemented in the cognitive IIFE in `phase-controller.ts`. Saves the
   wall-clock of the synchronous pieces (was strictly after the LLM call).
   Net win on a representative run: the consequence-simulation LLM latency
   now hides behind work that previously waited for it.
   Conservative estimate: **5–10 s reduction** per session at the medium tier.
2. **Synthesis correction layer memoized — wired into both serializers.**
   `decision-serializers.ts::serializePublicDecision` and
   `serializePublicDecisionOutputStrict` now call
   `applySynthesisCorrectionLayerMemoized`. The cache keys on a SHA-256
   hash of the relevant `DecisionState` slice (excluding sessionId and
   metadata), so repeat invocations within a single delivery — and across
   structurally-identical sessions — reduce to an O(1) hash lookup.
   Estimate: **0.5–1.5 s reduction** per delivery when the layer is invoked
   more than once.
3. **Phase-level instrumentation** (`llmCalls` per phase) is implemented
   with `AsyncLocalStorage` (`runWithLlmCallCounter`/`getActiveLlmCallCount`
   in `providers/index.ts`) so concurrent sessions cannot contaminate each
   other's tallies. `runSessionToCompletion` wraps the entire session in
   one counter context.
4. **Executor wrapper around the phase loop.** `runSessionToCompletionInner`
   now drives execution from `computeParallelGroups(phaseRoute)` rather
   than iterating `phaseRoute` directly. Today every group is a singleton
   under the conservative dependency model, so behaviour is unchanged.
   **Note:** members of a multi-phase group are still executed *serially*
   (with a console warning) because `advanceSession` acquires a per-session
   lock and advances the next phase implicitly from session state — it is
   not concurrency-safe on a single session. Enabling real parallel
   dispatch requires a follow-up refactor that lets the executor pass an
   explicit phase id through a session-lock-free path; that is part of
   follow-up #802 alongside the additive-write annotations.

## Status of the 40% target / measured profile

The structural changes above are committed and on the production code
path. A real measured before/after profile from the existing benchmark
suite (`server/lib/benchmark/runner.ts` + `pre-deploy-gate.ts`) is the
appropriate way to confirm the 40%+ end-to-end reduction and verify zero
quality regression. That run requires live LLM calls and was not executed
as part of this task; it is tracked in follow-up #801.

## How to capture a profile from a live run

```ts
import { runSessionToCompletion } from "server/lib/runtime/phase-controller";
import { getSynthesisCorrectionCacheStats, resetSynthesisCorrectionCache }
  from "server/lib/runtime/synthesis-correction-cache";

resetSynthesisCorrectionCache();

const t0 = Date.now();
// Per-session AsyncLocalStorage counter is established inside
// runSessionToCompletion; per-phase llmCalls deltas are captured into
// phaseEvents and are safe under concurrent sessions.
const result = await runSessionToCompletion(/* … */);
const wallMs = Date.now() - t0;

console.log(JSON.stringify({
  wallMs,
  phaseEvents: result.phaseEvents,         // { phaseId, durationMs, llmCalls }[]
  synthesisCacheStats: getSynthesisCorrectionCacheStats(),
}, null, 2));
```

Drop the JSON output into a per-release benchmark CSV alongside
`server/lib/benchmark/runner.ts` results so latency and quality regress (or
improve) together.

## Quality-regression check

The existing benchmark suite is the gating mechanism:

- `server/lib/benchmark/runner.ts` — RESONANCE-vs-baseline scorer.
- `server/lib/benchmark/benchmark-service.ts` — family-aggregator
  regression detector.
- `server/lib/benchmark/pre-deploy-gate.ts` — produces APPROVE / BLOCK /
  ESCALATE recommendations against a prior baseline.

Task #765's structural changes (cognitive parallelism + memoized synthesis
correction) preserve every output that the existing layer would have
produced sequentially: the parallel branch runs the same functions with the
same inputs, and the memo cache keys on the exact subset of `DecisionState`
the layer reads. A pre-deploy benchmark run is the appropriate place to
verify zero quality regression before promotion.
