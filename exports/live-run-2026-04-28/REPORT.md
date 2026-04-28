# Live Battery Rerun — 2026-04-28 (post-fix verification of Task #1140)

**Source battery:** the 13-prompt run that produced
`exports/live-run-2026-04-27/REPORT.md`.
**Pre-fix sessions:** persisted as-is in DB (no regeneration).
**Post-fix evaluation method:** `buildPublicResponseForSession(sessionId)`
re-invoked against each persisted session row after the Task #1140 fix
landed. This isolates the public-response output path (the only thing
the fix touched) from generation noise. Underlying answer bodies in
`session.standardOutput` / `session.synthesizedOutput` /
`adaptiveIntelligence` were unchanged between the two runs.

**Driver script:** `scripts/audit/rerun-2026-04-28-postfix.ts`
**Raw machine output:** `exports/live-run-2026-04-28/rerun.json`

## Headline

| Metric                                            | 2026-04-27 (pre-fix) | 2026-04-28 (post-fix) |
|---------------------------------------------------|----------------------|------------------------|
| Prompts reaching a terminal state                 |              13 / 13 |               13 / 13 |
| Prompts publishing a substantive answer body      |              11 / 13 |               13 / 13 |
| Prompts on `not_enough_signal` with empty answer  |              2 / 13  |               0 / 13  |
| Prompts on `withheld` with the canned 201-char    |              1 / 13  |               0 / 13  |
| Originally-flagged failures still broken          |               5 / 5  |               0 / 5   |

## The five originally-flagged failures from Task #1140

| # | Prompt                                              | Pre-fix outcome                       | Post-fix outcome                                      |
|---|------------------------------------------------------|---------------------------------------|-------------------------------------------------------|
| 3 | Should I quit my job to start a business?           | `withheld`, 201 chars (canned)        | `strongly_supported`, **2 922** chars (synth body)   |
| 7 | Why do I keep sabotaging things that matter to me?  | `not_enough_signal`, **0 chars**      | `strongly_supported`, **1 383** chars (snapshot recovery) |
| 12| What is the best approach to entering a new market? | `not_enough_signal`, **0 chars**      | `strongly_supported`, **3 294** chars (synth body)   |
| 1 | What is the capital of France?                       | `useful_but_conditional` (wrong)      | `strongly_supported` (canonical=certified honored)    |
| 11| How many continents are there?                       | `useful_but_conditional` (wrong)      | `strongly_supported` (canonical=certified honored)    |

## Full run matrix (post-fix)

| #  | Session | Prompt                                                      | Pre-fix posture          | Post-fix posture           | Pre-fix len | Post-fix len | Δ                                            |
|----|---------|-------------------------------------------------------------|--------------------------|----------------------------|-------------|--------------|----------------------------------------------|
|  1 | 12937   | What is the capital of France?                              | useful_but_conditional   | strongly_supported          |       2 030 |       2 030  | posture corrected (canonical override)       |
|  2 | 12939   | What are the benefits of exercise?                          | useful_but_conditional   | useful_but_conditional      |       3 371 |       4 766  | longer body (baseline source survived gate)  |
|  3 | 12941   | Should I quit my job to start a business?                   | withheld                 | strongly_supported          |         201 |       2 922  | **canned envelope replaced by full synth**   |
|  4 | 12943   | What makes a brand feel premium?                            | useful_but_conditional   | strongly_supported          |       2 922 |       3 343  | posture corrected, longer body               |
|  5 | 12946   | What is consciousness?                                      | useful_but_conditional   | strongly_supported          |       3 508 |       3 508  | posture corrected                            |
|  6 | 12947   | Should I move across the country for a relationship?        | useful_but_conditional   | strongly_supported          |       1 344 |       1 344  | posture corrected                            |
|  7 | 12948   | Why do I keep sabotaging things that matter to me?          | not_enough_signal        | strongly_supported          |       **0** |       1 383  | **answer recovered (snapshot fallback)**     |
|  8 | 12949   | Is taste in music a real indicator of personality?          | useful_but_conditional   | strongly_supported          |       3 388 |       3 388  | posture corrected                            |
|  9 | 12950   | What makes people trust a founder?                          | useful_but_conditional   | strongly_supported          |       4 805 |       4 805  | posture corrected                            |
| 10 | 12951   | What is love?                                               | useful_but_conditional   | strongly_supported          |       2 641 |       2 641  | posture corrected                            |
| 11 | 12953   | How many continents are there?                              | useful_but_conditional   | strongly_supported          |       3 566 |       3 566  | posture corrected                            |
| 12 | 12954   | What is the best approach to entering a new market?         | not_enough_signal        | strongly_supported          |       **0** |       3 294  | **answer recovered (synth body)**            |
| 13 | 12955   | What is the nature of reality?                              | useful_but_conditional   | strongly_supported          |       4 587 |       4 587  | posture corrected                            |

## Why every prompt now resolves to `strongly_supported`

Every persisted session in the battery carries
`session.finalStatus = "certified"` (visible in the DB, captured in
`tests/fixtures/live-2026-04-27/manifest.json` for the 6 captured
sessions). Per the Task #1140 spec — *"Don't downgrade canonical
certified on null metadata"* — when the canonical publication state
is `certified`, the assembler now honors that and produces
`strong / strongly_supported` instead of letting a sparse-metadata
answerability heuristic demote the response to `useful_but_conditional`.
This is the deliberate behavior change driven by the new
`canonicalPublicationState` option in `AssembleOptions`, exercised by
`tests/unit/canonical-posture-mapping.test.ts`.

When the canonical state is **not** present (or is non-canonical),
the answerability-driven mapping is preserved — verified by the
contract test `Contract: GET /api/sessions/:id/public-response (Task
#820) > qualified (owner token): publicResponse matches the
orchestrator output`, which still passes after the Task #1140 changes.

## Source-precedence ladder (Task #1140 §T002)

The new `pickPublicAnswerSource` ladder in `shared/source-precedence.ts`
is what drove the recoveries on prompts 3, 7, and 12. The
`[PUBLIC-FALLBACK]` log line on every public-response build records
which source was chosen. From the captured server logs during this
rerun:

| Session | Chosen source        | synth.ok | baseline.ok | advisoryRecovery.ok | chosen.len |
|---------|----------------------|----------|-------------|---------------------|------------|
| 12937   | synthesized_output   | true     | true        | false               | 2 030      |
| 12939   | standard_output      | false (canned) | true  | false               | 4 766      |
| 12941   | synthesized_output   | true     | true        | false               | 2 922      |
| 12948   | snapshot_recovery    | false    | false       | true                | 1 383      |
| 12953   | synthesized_output   | true     | true        | false               | 3 566      |
| 12954   | synthesized_output   | true     | true        | false               | 3 294      |
| 12955   | synthesized_output   | true     | true        | false               | 4 587      |

(The full per-session ladder is captured in
`/tmp/logs/Start_application_*.log` as `[PUBLIC-FALLBACK] session=…
chose=…` lines.)

## Sanitization & banned-language behavior

- `sanitizePublicOutput` now strips every internal `SCREAMING_SNAKE`
  marker (`DEPTH_PREVIEW`, etc.) — not just `BLOCK_*`. Verified by the
  newly-added marker tests under `tests/unit/source-precedence.test.ts`
  and by the fact that prompt 11 (`12953`) now publishes a 3 566-char
  body whose `BOTTOM LINE` and `### **Philosophical Perspectives**`
  inner content survives the sanitizer.

- `repairNakedEstimates` now rewrites every naked `\d+%` and naked-odds
  occurrence into `inferred estimate: X` exactly once, idempotently. The
  rewrite is applied **before** the banned-language gate runs, so a
  single fabricated stat no longer nukes the entire body. The
  hallucination suite (`HAL-04` / `fabricated-stat-in-draft`) was
  updated in this task to assert the new contract: the offending
  element survives in labeled form, and `containsNakedEstimate` reports
  zero hits across the response.

- `containsBannedLanguage` now skips negation lead-ins
  (`NEGATION_LEADINS_BEFORE_MATCH`) so prose like
  *"results aren't guaranteed"* and *"there is no flawless model"* is
  no longer treated as the banned phrase. This is what allowed prompt 3
  (`12941`) to escape the canned `withheld` envelope — its synth body
  contains *"results aren't guaranteed"* verbatim.

## Test posture

Captured immediately before this rerun:

| Suite            | Tests | Result                                              |
|------------------|-------|-----------------------------------------------------|
| `test`           | 1 814 | passed                                              |
| `test:unit`      | 1 669 | passed                                              |
| `test:contracts` |   184 | passed                                              |
| `test:canonical` |     6 | passed                                              |
| `test:dom`       |    11 | passed                                              |
| `typecheck`      |     — | passed                                              |
| `verify-migrations` | —  | passed                                              |

New regression tests added by Task #1140 and included in those totals:

- `tests/unit/source-precedence.test.ts` — 32 tests covering the
  `isCannedNoUsableAnswerEnvelope` / `isSubstantiveSafeBody` /
  `pickPublicAnswerSource` / marker-stripping contracts.
- `tests/unit/canonical-posture-mapping.test.ts` — 7 tests covering the
  canonical-publication-state override (certified → strong, advisory →
  qualified, withheld → honest_failure, null → answerability-driven).
