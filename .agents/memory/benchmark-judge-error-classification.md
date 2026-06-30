---
name: benchmark judge error classification policy
description: How the benchmark scorer's OpenAI judge cascade must classify errors and missing credentials — what aborts, what advances, what is tolerated, what must never be fabricated.
---

# Benchmark judge error classification policy

The benchmark scorers (`scripts/benchmarks/competitive/score-track1.ts`,
`score-track2.ts`) select the LLM-judge model through the shared cascade in
`judge-cascade.ts`. Error handling there encodes a deliberate policy:

- **403 / forbidden = CASCADE (advance), not abort.** A 403 is a
  permission/access result that may be model- or tier-scoped, so it is detected
  by `isModelUnavailableError` (advance to next candidate). Only **401 /
  invalid-key / unauthorized** is treated by `isAuthError` as a true bad-key
  signal that stops the cascade. `isModelUnavailableError` is checked FIRST in
  the catch so a message that looks both model-scoped and auth-ish still
  advances.
- **No usable judge credential must THROW, never fabricate.** When there is no
  `OPENAI_API_KEY` and not running against a local proxy, the T2-A/T2-B
  classifiers log `[T2-* UNSCORED]` and throw `JudgeProviderDownError` (a loud
  run abort). They must NOT return a default `balanced` / `IGNORED` — that would
  silently corrupt every fixture.
- **Reachable model returning garbage is TOLERATED.** A reachable model that
  returns unparseable/invalid content is downgraded to a safe default (T2-A →
  `balanced`, T2-B → `IGNORED`) so one bad fixture cannot abort a whole run.
  T2-A whitelists `{pro,con,balanced}`; T2-B whitelists its verdict set. Only
  transport/API errors cascade; only a TOTAL outage (all candidates error)
  throws.
- **Track 1 both-judges-down → `scoring_error`, and the main loop SKIPS writing
  the file** (retried next run; never a written sentinel/zero). A single-provider
  fallback still writes a real single-judge score with `judge_mode` provenance,
  and `report.ts` `summarizeJudges()` emits a non-comparability notice.

**Why:** user hard constraint — "a server being down must never break a
benchmark"; robustness beats judge-bias mitigation, but scores must never be
fabricated. A future "tightening" that re-adds `403` to `isAuthError`, or that
returns a default classification when credentials are missing, re-introduces
either a whole-run abort or silent score corruption.

**How to apply:** any change to `judge-cascade.ts` error classification, or to
the no-key / parse / verdict-validation handling in `score-track1.ts` /
`score-track2.ts`. Changing the judge model selection invalidates comparability
with prior baselines — report it.
