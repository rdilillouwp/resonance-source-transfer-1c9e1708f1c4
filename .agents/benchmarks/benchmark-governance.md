# RESONANCE Benchmark Governance

Benchmarks are controlled measurement instruments. Treat them as methodology, not casual tests.

---

## Authority Rule

Do not run competitive benchmarks unless the user explicitly says to run them.

Allowed without explicit benchmark-run permission:
- unit tests for benchmark utilities;
- dry-run import checks required by a task;
- local fixture prompt rendering tests;
- collector dry-run only if task explicitly requires it.

Not allowed without explicit permission:
- full Track 1 collection;
- Track 2 collection;
- live model scoring;
- competitor model runs;
- publishing benchmark claims.

---

## Historical Comparability Rule

If judge model, scoring prompt, fixture evaluator context, output field selection, or publication-state handling changes, historical scores may be invalidated.

Reports must state non-comparability when applicable.

Mandatory statement after judge model/evaluator_context corrections:

> Historical benchmark scores produced before centralized judge model and evaluator_context injection are not comparable to scores after these changes. A fresh full rerun is required for valid baseline comparison.

---

## Scoring Output Rule

Score only clean public output.

Priority:
1. resolvedPublicAnswer;
2. publicDecisionOutput;
3. terminal publicOutput field if confirmed to be production-sanitized.

Never score:
- raw synthesizedOutput;
- protocol/debug output;
- internal metadata;
- output containing raw phase/protocol markers.

If no clean public output exists, mark the run `NO_CLEAN_PUBLIC_OUTPUT`.

---

## Publication State Rule

Do not score terminal sessions with null publication_state as valid.

Collectors must retry settling states according to task-defined retry policy.

If publication state remains null after retries, mark `settling_failed`.

---

## Fixture Context Rule

If a fixture defines evaluator_context, the judge prompt must include it in a labeled authoritative section.

If none exists, the prompt must explicitly say no fixture-specific context was provided.

---

## Model and Domain Inclusion Rule

Reports must not silently drop collected models or domains.

Model and domain lists should be derived from score data or fixtures, not hardcoded unless there is an explicit documented exclusion.

---

## Percentage Rule

Reports should show both raw 1–5 score and percentage equivalent.

Formula:

```text
percentage = (score / 5) * 100
```

---

## Manual Benchmark Commands Reference

These are reference commands only. Do not run without explicit user instruction.

Track 1 — collect:

```bash
npx tsx scripts/benchmarks/competitive/collect-outputs.ts --output benchmarks/competitive/outputs-rebench-1920 --only resonance --invite-codes BENCH-BASELINE,BENCH-B1,BENCH-B2,BENCH-B3,BENCH-B4 --fixture car-01,car-02,rel-01,rel-02,rel-03,eth-02,eth-03
```

Track 1 — score (Part 1A + Part 1B, official_full):

```bash
OPENAI_COMPLETIONS_URL="http://localhost:1106/modelfarm/openai/chat/completions" npx tsx scripts/benchmarks/competitive/score-track1.ts --inputs benchmarks/competitive/outputs --output benchmarks/competitive/scores --run-scope official_full
```

Track 1 — generate report (after scoring):

```bash
npx tsx scripts/benchmarks/competitive/report.ts --scores benchmarks/competitive/scores --output benchmarks/competitive
```

Track 2A:

```bash
OPENAI_COMPLETIONS_URL="http://localhost:1106/modelfarm/openai/chat/completions" npx tsx scripts/benchmarks/competitive/collect-track2.ts --mode t2a-batch --fixtures biz-03,rel-01,rel-02,grief-01,grief-03 --invite-codes BENCH-BASELINE,BENCH-B1,BENCH-B2,BENCH-B3,BENCH-B4 --output benchmarks/competitive/track2/task-1969-final
```
