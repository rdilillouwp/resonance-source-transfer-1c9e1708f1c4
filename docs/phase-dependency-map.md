# Phase Dependency Map (Task #765)

This document captures the dependency structure between runtime phases used by
the decision engine. It is the source-of-truth for what each phase reads from
and writes to `DecisionState` (and the upstream cognitive products), and is
consumed by `server/lib/runtime/phase-dependency-map.ts` to compute conflict-free
parallel groups for the executor.

Two phases can run concurrently iff:

1. Neither writes to a node the other reads, and
2. They do not both write to the same node.

If either condition is violated, the executor must serialize them.

## Cognitive products (run before phase loop)

| Step                                | Reads                                                                               | Writes                                              | Notes                                                               |
| ----------------------------------- | ----------------------------------------------------------------------------------- | --------------------------------------------------- | ------------------------------------------------------------------- |
| `_cognitive.problemModel`           | `user.input`                                                                        | `cognitive.problemModel`                            | LLM call                                                            |
| `_cognitive.hypotheses`             | `user.input`, `cognitive.problemModel`                                              | `cognitive.hypotheses`                              | LLM call                                                            |
| `_cognitive.adversarial`            | `user.input`, `cognitive.problemModel`, `cognitive.hypotheses`                      | `cognitive.adversarial`, `cognitive.hypotheses`     | LLM call. May rewrite `selectedLeading` in hypotheses.              |
| `_cognitive.uncertaintyMap`         | `cognitive.problemModel`, `cognitive.hypotheses`, `cognitive.adversarial`           | `cognitive.uncertaintyMap`                          | Synchronous                                                         |
| `_cognitive.knowledgeConfidence`    | `cognitive.{problemModel,hypotheses,adversarial,uncertaintyMap}`                    | `cognitive.knowledgeConfidence`                     | Synchronous                                                         |
| `_cognitive.evidenceGrounding`      | `user.input`, `cognitive.{problemModel,hypotheses,adversarial,uncertaintyMap}`      | `cognitive.evidenceGrounding`                       | Synchronous                                                         |
| `_cognitive.consequenceSimulation`  | `user.input`, `cognitive.problemModel`, `cognitive.hypotheses`                      | `cognitive.consequenceSimulation`                   | **LLM call. Independent of uncertainty/knowledge/evidence — runs in parallel with them (Task #765).** |

### Cognitive parallel groups

```
[problemModel]
[hypotheses]
[adversarial]
[uncertaintyMap]
[knowledgeConfidence, evidenceGrounding, consequenceSimulation]   ← parallel
```

Implementation lives in `server/lib/runtime/phase-controller.ts`
(advanceSessionInner cognitive IIFE). The consequence-simulation LLM call is
launched as a Promise immediately after `uncertaintyMap` is computed; the
synchronous knowledge-confidence and evidence-grounding work runs while that
LLM call is in flight, and the promise is awaited last.

## Decision phases (1–16)

| Phase      | Reads                                                                                | Writes                                              |
| ---------- | ------------------------------------------------------------------------------------ | --------------------------------------------------- |
| `phase_1`  | `user.input`, `cognitive.problemModel`                                               | `decision.governing`, `decision.constraints`, `decision.assumptions` |
| `phase_2`  | `user.input`, `decision.assumptions`                                                 | `decision.constraints`                              |
| `phase_3`  | `user.input`, `decision.assumptions`                                                 | `decision.assumptions`                              |
| `phase_4`  | `decision.constraints`, `decision.assumptions`                                       | `decision.governing`, `decision.constraints`        |
| `phase_5`  | `decision.governing`, `decision.constraints`, `decision.assumptions`                 | `decision.stability`, `decision.pressure`           |
| `phase_6`  | `decision.governing`, `decision.stability`, `decision.pressure`, `cognitive.adversarial` | `decision.pressure`, `decision.stability`       |
| `phase_7`  | `decision.governing`, `cognitive.hypotheses`                                         | `decision.assumptions`                              |
| `phase_8`  | `decision.governing`, `decision.constraints`                                         | `decision.assumptions`                              |
| `phase_9`  | `decision.governing`, `decision.stability`, `decision.pressure`, `decision.constraints` | `decision.governing`                              |
| `phase_10` | `decision.governing`                                                                 | `decision.execution`                                |
| `phase_11` | `decision.governing`, `decision.execution`                                           | `decision.monitoring`                               |
| `phase_12` | `decision.governing`, `decision.stability`                                           | `decision.stability`                                |
| `phase_13` | `decision.governing`, `decision.pressure`                                            | `decision.governing`                                |
| `phase_14` | `decision.governing`, `decision.constraints`, `decision.assumptions`                 | `decision.governing`                                |
| `phase_15` | `decision.governing`, `decision.execution`                                           | `decision.execution`, `decision.governing`          |
| `phase_16` | `decision.governing`, `decision.monitoring`                                          | `decision.monitoring`, `decision.governing`         |

## Parallelization analysis (Task #765)

Running `computeParallelGroups([phase_1 … phase_16])` produces:

```
[ phase_1 ]                                  ← writes governing+constraints+assumptions
[ phase_2 ]                                  ← writes constraints
[ phase_3 ]                                  ← writes assumptions
[ phase_4 ]                                  ← writes governing
[ phase_5 ]                                  ← writes stability+pressure
[ phase_6 ]                                  ← writes pressure+stability
[ phase_7 ]                                  ← writes assumptions
[ phase_8 ]                                  ← writes assumptions
[ phase_9 ]                                  ← writes governing
[ phase_10 ]                                 ← writes execution
[ phase_11 ]                                 ← writes monitoring
[ phase_12 ]                                 ← writes stability
[ phase_13 ]                                 ← writes governing
[ phase_14 ]                                 ← writes governing
[ phase_15 ]                                 ← writes execution+governing
[ phase_16 ]                                 ← writes monitoring+governing
```

Two structural facts emerge:

1. **The decision route is fully serial under the conservative model.** Most
   phases write to the governing field set under tier-authority rules in
   `decision-state.ts::mergeStateDelta`. Concurrent writes to the same node —
   even apparently additive ones like `phase_7` and `phase_8` both appending
   to `decision.assumptions` — are flagged as conflicts to preserve the
   authority ladder. A future refinement could mark certain collection writes
   as commutative, but that requires per-field analysis and is out of scope.
2. **Multi-phase groups would also need a controller refactor.** Even after
   marking writes as additive, today's `advanceSession()` acquires a
   per-session lock and infers the next phase from session state, so it
   cannot be invoked concurrently for two phases on the same session.
   Enabling real parallel dispatch requires the controller to accept an
   explicit phase id and bypass the implicit advancement — covered in
   follow-up #802 alongside the additive-write annotations.
3. **The cognitive pipeline is where the latency win lives.** The
   pre-phase-loop cognitive IIFE owns the only LLM-heavy step that is fully
   independent of other LLM steps — `consequenceSimulation`. Parallelizing it
   with the synchronous post-adversarial work is the single largest, lowest-risk
   parallelism opportunity in the runtime today.

## Verification

Unit tests in `server/lib/runtime/__tests__/phase-dependency-map.test.ts`
verify the dependency map shape and the parallel-group computation. The
`computeParallelGroups` algorithm preserves route order strictly (a phase is
never reordered past a conflict).
