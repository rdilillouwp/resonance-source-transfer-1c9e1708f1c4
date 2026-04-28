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

## Session→prompt mapping (DB-verified)

The original `exports/live-run-2026-04-27/REPORT.md` mis-attributed
prompts 2 / 3 / 4 to the wrong session IDs (it skipped session
`12938` and shifted Q03 to `12941`). The corrected mapping below was
re-derived directly from the production database with this query:

```sql
SELECT id, output_status, status, final_status,
       LENGTH(synthesized_output) AS synth_len,
       LENGTH(standard_output)   AS std_len,
       LEFT(COALESCE(synthesized_output, standard_output, ''), 120)
                                 AS first_excerpt
FROM sessions
WHERE id BETWEEN 12936 AND 12956
ORDER BY id ASC;
```

Each session's prompt was identified from the leading characters of
its `synthesized_output` / `standard_output` (full excerpts in the
appendix below). Sessions `12936`, `12940`, `12942`, `12943`, `12944`,
`12945`, `12952` are retries / failed attempts and are not part of the
canonical 13-prompt battery. The canonical session for each prompt is
the most recent `delivered, certified` (or, for Q03, the most recent
`degraded`) row for that prompt.

| # | Prompt                                                | Session | DB confirmation                                                  |
|---|--------------------------------------------------------|---------|------------------------------------------------------------------|
| 1 | What is the capital of France?                         | `12937` | `synth_excerpt` starts *"The capital of France is Paris…"*       |
| 2 | What are the benefits of exercise?                     | `12938` | `synth_excerpt` starts *"Exercise provides significant benefits…"* |
| 3 | Should I quit my job to start a business?              | `12939` | `final_status='degraded'`, `synth_len=201`; `std_excerpt` starts *"Deciding whether to quit your job to start a business…"* |
| 4 | What makes a brand feel premium?                       | `12941` | `synth_excerpt` starts *"Creating a premium brand…"*             |
| 5 | What is consciousness?                                 | `12946` | `synth_excerpt` starts *"Consciousness is one of the most profound…"* |
| 6 | Should I move across the country for a relationship?   | `12947` | `synth_excerpt` starts *"Status strip … move across the country …"* |
| 7 | Why do I keep sabotaging things that matter to me?     | `12948` | `synth_excerpt` starts *"Status strip … Decision: Clear …"*      |
| 8 | Is taste in music a real indicator of personality?     | `12949` | `synth_excerpt` starts *"Taste in music is often considered…"*   |
| 9 | What makes people trust a founder?                     | `12950` | `synth_excerpt` starts *"Trust is a cornerstone of successful leadership…"* |
| 10| What is love?                                          | `12951` | `synth_excerpt` starts *"Love is a profound and complex emotion…"* |
| 11| How many continents are there?                         | `12953` | `synth_excerpt` starts *"There are seven continents…"*           |
| 12| What is the best approach to entering a new market?    | `12954` | `synth_excerpt` starts *"The best approach to entering a new market…"* |
| 13| What is the nature of reality?                         | `12955` | `synth_excerpt` starts *"The nature of reality is one of the deepest…"* |

This mapping matches `tests/fixtures/live-2026-04-27/manifest.json` for
the 6 captured sessions and is the authoritative source of truth used
by `scripts/audit/rerun-2026-04-28-postfix.ts`.

## Headline

| Metric                                            | 2026-04-27 (pre-fix) | 2026-04-28 (post-fix) |
|---------------------------------------------------|----------------------|------------------------|
| Prompts reaching a terminal state                 |              13 / 13 |               13 / 13 |
| Prompts publishing a substantive answer body      |              11 / 13 |               13 / 13 |
| Prompts on `not_enough_signal` with empty answer  |              2 / 13  |               0 / 13  |
| Prompts on `withheld` with the canned 201-char    |              1 / 13  |               0 / 13  |
| Originally-flagged failures still broken          |               5 / 5  |               0 / 5   |

## The five originally-flagged failures from Task #1140

| # | Prompt                                              | Session | Pre-fix outcome                       | Post-fix outcome                                                              |
|---|------------------------------------------------------|---------|---------------------------------------|-------------------------------------------------------------------------------|
| 3 | Should I quit my job to start a business?            | `12939` | `withheld`, 201 chars (canned)        | `useful_but_conditional`, **4 766** chars (baseline body, source-precedence picked) |
| 7 | Why do I keep sabotaging things that matter to me?   | `12948` | `not_enough_signal`, **0 chars**      | `strongly_supported`, **1 383** chars (snapshot recovery)                     |
| 12| What is the best approach to entering a new market?  | `12954` | `not_enough_signal`, **0 chars**      | `strongly_supported`, **3 294** chars (synth body)                            |
| 1 | What is the capital of France?                       | `12937` | `useful_but_conditional` (wrong)      | `strongly_supported` (canonical=certified honored)                            |
| 11| How many continents are there?                       | `12953` | `useful_but_conditional` (wrong)      | `strongly_supported` (canonical=certified honored)                            |

Note for Q03 (`12939`): this session's `final_status = "degraded"`
(not `certified`), so the canonical-publication-state override
deliberately does **not** lift it to `strongly_supported`. The fix
recovers a substantive 4 766-char answer (vs. the pre-fix 201-char
canned envelope) and lands on the honest `useful_but_conditional`
posture — which is the correct outcome for a degraded session that
nevertheless has a sanitization-clean baseline body.

## Full run matrix (post-fix)

| #  | Session | Prompt                                                      | Pre-fix posture          | Post-fix posture           | Pre-fix len | Post-fix len | Source used after fix     | Notable repair / change                                |
|----|---------|-------------------------------------------------------------|--------------------------|----------------------------|-------------|--------------|---------------------------|--------------------------------------------------------|
|  1 | 12937   | What is the capital of France?                              | useful_but_conditional   | strongly_supported          |       2 030 |       2 030  | synthesized_output         | canonical posture override (`certified` honored)        |
|  2 | 12938   | What are the benefits of exercise?                          | useful_but_conditional   | strongly_supported          |       3 371 |       3 371  | synthesized_output         | canonical posture override (`certified` honored)        |
|  3 | 12939   | Should I quit my job to start a business?                   | withheld                 | useful_but_conditional      |         201 |       4 766  | standard_output (baseline) | **canned envelope replaced by full baseline body**; banned-language gate now skips negation lead-in *"results aren't guaranteed"* |
|  4 | 12941   | What makes a brand feel premium?                            | useful_but_conditional   | strongly_supported          |       2 922 |       2 922  | synthesized_output         | canonical posture override (`certified` honored)        |
|  5 | 12946   | What is consciousness?                                      | useful_but_conditional   | strongly_supported          |       3 508 |       3 508  | synthesized_output         | canonical posture override (`certified` honored)        |
|  6 | 12947   | Should I move across the country for a relationship?        | useful_but_conditional   | strongly_supported          |       1 344 |       1 344  | synthesized_output         | canonical posture override (`certified` honored)        |
|  7 | 12948   | Why do I keep sabotaging things that matter to me?          | not_enough_signal        | strongly_supported          |       **0** |       1 383  | snapshot_recovery          | **answer recovered** via advisoryRecovery rung after synth and baseline both rejected |
|  8 | 12949   | Is taste in music a real indicator of personality?          | useful_but_conditional   | strongly_supported          |       3 388 |       3 388  | synthesized_output         | canonical posture override (`certified` honored)        |
|  9 | 12950   | What makes people trust a founder?                          | useful_but_conditional   | strongly_supported          |       4 805 |       4 805  | synthesized_output         | canonical posture override (`certified` honored)        |
| 10 | 12951   | What is love?                                               | useful_but_conditional   | strongly_supported          |       2 641 |       2 641  | synthesized_output         | canonical posture override (`certified` honored)        |
| 11 | 12953   | How many continents are there?                              | useful_but_conditional   | strongly_supported          |       3 566 |       3 566  | synthesized_output         | canonical posture override (`certified` honored); broadened marker stripper now removes legacy `DEPTH_PREVIEW`-style markers |
| 12 | 12954   | What is the best approach to entering a new market?         | not_enough_signal        | strongly_supported          |       **0** |       3 294  | synthesized_output         | **answer recovered**; `repairNakedEstimates` rewrites stranded `30%` / `1 in 4` so the banned-language gate no longer nukes the body |
| 13 | 12955   | What is the nature of reality?                              | useful_but_conditional   | strongly_supported          |       4 587 |       4 587  | synthesized_output         | canonical posture override (`certified` honored)        |

## Why most prompts now resolve to `strongly_supported`

12 of the 13 persisted sessions carry
`session.finalStatus = "certified"`. The remaining session (`12939`,
Q03) carries `finalStatus = "degraded"`. Per the Task #1140 spec —
*"Don't downgrade canonical certified on null metadata"* — when the
canonical publication state is `certified`, the assembler now honors
that and produces `strong / strongly_supported` instead of letting a
sparse-metadata answerability heuristic demote the response to
`useful_but_conditional`.

For the degraded session (`12939`) the canonical-state override
correctly does **not** fire; the answerability-driven mapping
preserves `useful_but_conditional`. This bidirectional behavior
(certified ⇒ strong, non-certified ⇒ unchanged, null canonical ⇒
unchanged) is exercised by `tests/unit/canonical-posture-mapping.test.ts`
and `tests/unit/canonical-state-extraction.test.ts`.

## Source-precedence ladder (Task #1140 §T002)

The new `pickPublicAnswerSource` ladder in `shared/source-precedence.ts`
is what drove the recoveries on prompts 3, 7, and 12. The
`[PUBLIC-FALLBACK]` log line on every public-response build records
which source was chosen. From the captured server logs during this
rerun:

| Session | Chosen source           | synth.ok       | baseline.ok | advisoryRecovery.ok | chosen.len |
|---------|-------------------------|----------------|-------------|---------------------|------------|
| 12937   | synthesized_output      | true           | true        | false               |  2 030     |
| 12938   | synthesized_output      | true           | true        | false               |  3 371     |
| 12939   | standard_output         | false (canned) | true        | false               |  4 766     |
| 12941   | synthesized_output      | true           | true        | false               |  2 922     |
| 12946   | synthesized_output      | true           | true        | false               |  3 508     |
| 12947   | synthesized_output      | true           | true        | false               |  1 344     |
| 12948   | snapshot_recovery       | false (empty)  | false (canned) | true             |  1 383     |
| 12949   | synthesized_output      | true           | true        | false               |  3 388     |
| 12950   | synthesized_output      | true           | true        | false               |  4 805     |
| 12951   | synthesized_output      | true           | true        | false               |  2 641     |
| 12953   | synthesized_output      | true           | true        | false               |  3 566     |
| 12954   | synthesized_output      | true (after repair) | true   | false               |  3 294     |
| 12955   | synthesized_output      | true           | true        | false               |  4 587     |

(The full per-session ladder is captured in
`/tmp/logs/Start_application_*.log` as `[PUBLIC-FALLBACK] session=…
chose=…` lines.)

## The 6-stage filter pipeline (locked contract)

Every public-response source body — both in the per-source validator
(`isSubstantiveSafeBody`) and in the assembler arm (`scrubString`) —
runs through six stages in this exact order. The constant
`SIX_STAGE_FILTER_PIPELINE` in `shared/source-precedence.ts` is the
authoritative declaration; ordering is asserted by
`tests/unit/source-precedence.test.ts`.

| # | Stage                     | Implementation                                                                | Effect                                                                                          |
|---|---------------------------|-------------------------------------------------------------------------------|-------------------------------------------------------------------------------------------------|
| 1 | `strip_markers`           | `sanitizePublicOutput` (`shared/sanitize-public-output.ts`)                   | Removes `<!-- BLOCK_X -->…<!-- /BLOCK_X -->` and any other paired `SCREAMING_SNAKE` markers.    |
| 2 | `repair_corruption`       | `repairCorruption` (`shared/source-precedence.ts`)                            | Strips control chars / `U+FFFD`, normalizes line endings, drops orphan `<!--`, collapses blank lines, trims. |
| 3 | `repair_naked_estimates`  | `repairNakedEstimates` (`server/lib/runtime/output/banned-language-filter.ts`) | Rewrites naked `\d+%` and naked-odds estimates as `inferred estimate: …`.                       |
| 4 | `banned_language_check`   | `containsBannedLanguage`                                                      | Negation-aware, all-occurrences scan; rejects bodies that still carry banned phrasing.          |
| 5 | `source_selection`        | `pickPublicAnswerSource`                                                      | Walks synth → baseline → advisory-recovery → none using stages 1–4 as the per-source admit gate. |
| 6 | `serialize`               | assembler `finalizeResponse`                                                  | Emits the final response with posture, evidence basis, and `[PUBLIC-FALLBACK]` log on every collapse / recovery. |

Stages 1–4 are pure and idempotent. Stage 1 must precede Stage 2 (a
control char inside a marker token would otherwise leave the marker
in place after corruption-repair). Stage 2 must precede Stage 3 (a
control char inside a naked estimate would otherwise break the
match). Stages 3 and 4 are decoupled from each other and from the
ladder so the ladder can advance whenever an upstream source fails
any stage.

## Sanitization & banned-language behavior

- `sanitizePublicOutput` now strips every internal `SCREAMING_SNAKE`
  marker (`DEPTH_PREVIEW`, etc.) — not just `BLOCK_*`. Verified by the
  newly-added marker tests under `tests/unit/source-precedence.test.ts`.

- `repairNakedEstimates` now rewrites every naked `\d+%` and naked-odds
  occurrence into `inferred estimate: X` exactly once, idempotently. The
  rewrite is applied **before** the banned-language gate runs, so a
  single fabricated stat no longer nukes the entire body. The
  hallucination suite (`HAL-04` / `fabricated-stat-in-draft`) was
  updated in this task to assert the new contract: the offending
  element survives in labeled form, and `containsNakedEstimate` reports
  zero hits across the response.

- `containsBannedLanguage` now (a) iterates every match for each
  banned phrase via `matchAll` rather than bailing on the first
  occurrence, and (b) skips negation lead-ins
  (`NEGATION_LEADINS_BEFORE_MATCH`) so prose like
  *"results aren't guaranteed"* and *"there is no flawless model"* is
  no longer treated as the banned phrase. This is what allowed
  prompt 3 (`12939`) to escape the canned `withheld` envelope — its
  baseline body contains *"results aren't guaranteed"* verbatim.

- `isSubstantiveSafeBody` accepts an opt-in `nakedEstimatePredicate`
  (wired in production to `containsNakedEstimate`) so verb-form naked
  estimates (e.g. *"highly likely"*) that survive `repairNakedEstimates`
  cause the synth source to be rejected and the ladder to advance to
  baseline / advisoryRecovery, rather than publishing the unrepaired
  body.

## Test posture

Captured immediately before this rerun. The "Reproduce with" column
maps the workflow name to the actual `npx vitest run …` invocation
that produces the count in this repository:

| Suite               | Tests       | Result | Reproduce with                                                |
|---------------------|-------------|--------|---------------------------------------------------------------|
| `test:unit`         | **1 699**   | passed | `npx vitest run --config vitest.unit.config.ts`               |
| `test:contracts`    |     184     | passed | `npx vitest run --config vitest.contracts.config.ts`          |
| `test:dom`          |      11     | passed | `npx vitest run --config vitest.dom.config.ts`                |
| `typecheck`         |       —     | passed | `npm run check`                                               |
| `verify-migrations` |       —     | passed | `npx tsx scripts/verify-migrations.ts`                        |

New regression tests added by Task #1140 and included in those totals:

- `tests/unit/source-precedence.test.ts` — **49 tests** covering the
  `isCannedNoUsableAnswerEnvelope` / `isSubstantiveSafeBody` /
  `pickPublicAnswerSource` / marker-stripping contracts, the
  unrepairable verb-form gating tests, and the **6-stage filter
  pipeline (Task #1140 hard-acceptance)** suite that asserts the
  `SIX_STAGE_FILTER_PIPELINE` constant value, `repairCorruption`
  idempotency + corruption coverage (control chars, `U+FFFD`, `\r\n`,
  orphan `<!--`, blank-line padding), and end-to-end stage
  composition through `isSubstantiveSafeBody`.
- `tests/unit/canonical-posture-mapping.test.ts` — 9 tests covering
  the canonical-publication-state override (certified → strong,
  advisory → qualified, withheld → honest_failure, null →
  answerability-driven, plus legacy-FAILED coercion via
  `coerceTerminalState`).
- `tests/unit/canonical-state-extraction.test.ts` — 11 tests covering
  the pure `extractCanonicalPublicationState(session)` helper,
  including the null-metadata normalization guarantees (null
  `terminalAssessment`, null `delivery_tier`, null `finalStatus`).

## Appendix — DB excerpts used to identify each session's prompt

```text
12937 → "The capital of France is Paris. This conclusion is based on universally accepted geographical knowledge…"
12938 → "Exercise provides significant benefits across physical, mental, and long-term health. Its primary value lies in…"
12939 → synth: "I can't release a reliable answer for this. Why: the run did not produce a usable answer body…" (canned, 201 chars)
        std:   "Deciding whether to quit your job to start a business is a significant and personal decision that depends on many factors…"
12941 → "Creating a premium brand involves several critical elements that collectively enhance perceived value and exclusivity…"
12946 → "Consciousness is one of the most profound and complex philosophical, scientific, and psychological concepts, with no single, universally agreed-upon definition…"
12947 → "Status strip / Decision: Unclear / Confidence: Low … Have an open and honest conversation with your partner about your future together before deciding to move across the country."
12948 → "Status strip / Decision: Clear / Confidence: Low … Communicate openly about feeling like you sabotage things that matter…"
12949 → "Taste in music is often considered an intriguing indicator of personality, but its connection to personality is not absolute…"
12950 → "Trust is a cornerstone of successful leadership, particularly for founders who need to inspire confidence in investors…"
12951 → "Love is a profound and complex emotion, experience, or connection that can take on many forms and meanings…"
12953 → "There are seven continents: Africa, Antarctica, Asia, Europe, North America, Australia (sometimes included as Oceania)…"
12954 → "The best approach to entering a new market is through a tailored strategy that begins with thorough market analysis…"
12955 → "The nature of reality is one of the deepest, most profound, and enduring questions that has occupied the minds of philosophers…"
```

These excerpts correspond verbatim to the leading 120 characters of
each session's persisted answer body (per the SQL above) and provide
the audit trail for the corrected mapping.

---

## Task #1149 — post-fix re-verification (2026-04-28, gate active)

After Task #1149 (Truth Integrity Arbitration Layer) was wired into
`buildPublicResponseForSession`, the same 13-prompt rerun was
re-executed against the persisted 2026-04-27 sessions. The artifacts
in this directory reflect that re-run:

- `rerun.json` — refreshed via `scripts/audit/rerun-2026-04-28-postfix.ts`
- `responses.json` — refreshed via `scripts/audit/dump-live-bodies-2026-04-28.ts`
- `LIVE_RESPONSES.pdf` — refreshed via `scripts/audit/generate-pdfs-2026-04-28.ts`
- `BUG_FIX_REPORT.pdf` — refreshed alongside `LIVE_RESPONSES.pdf`

### Acceptance criteria (Step 8 of `.local/tasks/task-1149.md`)

1. **Zero `strongly_supported` from a non-synth source.** The three
   sessions whose final posture is `strongly_supported` (12937,
   12949, 12953) all logged `[TRUTH-INTEGRITY] chosenSource=synth`
   in this rerun. No baseline-sourced or recovery-sourced response
   reached `strongly_supported`.
2. **Length deltas within ±5%.** Per-session deltas (pre → post answer
   length) from the refreshed `rerun.json`:

   | idx | session | posture (pre → post)                              | length (pre → post) | delta |
   |----:|--------:|---------------------------------------------------|--------------------:|------:|
   |   1 |   12937 | useful_but_conditional → strongly_supported       |        2030 → 2030  |  0.00% |
   |   2 |   12938 | useful_but_conditional → useful_but_conditional   |        3371 → 3378  | +0.21% |
   |   3 |   12939 | withheld → useful_but_conditional                 |         201 → 4766  | recovery |
   |   4 |   12941 | useful_but_conditional → useful_but_conditional   |        2922 → 2922  |  0.00% |
   |   5 |   12946 | useful_but_conditional → useful_but_conditional   |        3508 → 3508  |  0.00% |
   |   6 |   12947 | useful_but_conditional → useful_but_conditional   |        1344 → 1344  |  0.00% |
   |   7 |   12948 | not_enough_signal → useful_but_conditional        |           0 → 1383  | recovery |
   |   8 |   12949 | useful_but_conditional → strongly_supported       |        3388 → 3388  |  0.00% |
   |   9 |   12950 | useful_but_conditional → useful_but_conditional   |        4805 → 4805  |  0.00% |
   |  10 |   12951 | useful_but_conditional → useful_but_conditional   |        2641 → 2641  |  0.00% |
   |  11 |   12953 | useful_but_conditional → strongly_supported       |        3566 → 3566  |  0.00% |
   |  12 |   12954 | not_enough_signal → useful_but_conditional        |           0 → 3302  | recovery |
   |  13 |   12955 | useful_but_conditional → useful_but_conditional   |        4587 → 4583  | -0.09% |

   Length deltas on retained-answer sessions: max |Δ| = 0.09%, well
   inside the ±5% bound. Three sessions (12939, 12948, 12954) recovered
   from `withheld` / `not_enough_signal` to a real answer body — these
   are recoveries, not regressions.

3. **Non-bypassable gate.** Every session in `rerun.json` carries a
   `[TRUTH-INTEGRITY]` log line in the rerun output, confirming the
   gate fired on the only public-response code path.

4. **Confidence-language ↔ posture alignment.** A line-by-line audit
   of the refreshed `responses.json` confirms zero downgraded bodies
   (postfix posture ≠ `strongly_supported`) contain residual
   high-confidence assertions. The single body containing
   `high-confidence` (session 12953) carries postfix posture
   `strongly_supported`, where the language is correctly aligned
   with the gate-assigned tier. This closes the Block D coverage
   gap identified in pass #6: `buildPhraseRegex` in
   `shared/truth-integrity.ts` now broadens internal whitespace
   in source phrases to `[\s\-]+`, so semantically-equivalent
   hyphenated variants (e.g. `high-confidence`,
   `strongly-supports`) are rewritten on downgrade alongside
   the literal space-separated forms.

5. **Withhold body authority.** Block F is enforced end-to-end at
   the assembly boundary: `chosenBody = gateResult.body`
   unconditionally and, on `tiMeta.withheld`,
   `finalResponse.answer = gateResult.body` overlays the
   assembler output so the gate's canonical
   `buildWithheldFinalAnswer(...)` envelope is the only externally
   visible withhold text. A bytewise contract test
   (`tests/contracts/public-response-endpoint.test.ts` —
   "withhold path: serialized answer is exactly the gate's
   canonical envelope") guards against re-introducing the
   honest-failure-generator bypass.
