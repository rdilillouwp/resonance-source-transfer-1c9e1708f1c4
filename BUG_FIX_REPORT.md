# BUG_FIX_REPORT — Task #1140

**Scope:** the 13-prompt live battery on 2026-04-27 in which prompts 3,
7, and 12 returned no usable answer body and prompts 1 and 11 published
with the wrong posture. The underlying answers existed in the database;
the bugs lived entirely in the synthesis → public-response output path.

**Constraint observed:** no prompt-id or session-id branching anywhere
in the fix.

## Session→prompt mapping (DB-verified)

The original 2026-04-27 REPORT.md mis-attributed prompts 2 / 3 / 4 to
the wrong session IDs. The corrected, DB-verified mapping was
re-derived with this query against the production database:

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
its `synthesized_output` / `standard_output`. The full excerpts and
the audit trail are in `exports/live-run-2026-04-28/REPORT.md`. The
authoritative mapping (also encoded in
`tests/fixtures/live-2026-04-27/manifest.json` and in the BATTERY
array of `scripts/audit/rerun-2026-04-28-postfix.ts`):

| # | Prompt                                                | Session | DB confirmation                                              |
|---|--------------------------------------------------------|---------|--------------------------------------------------------------|
| 1 | What is the capital of France?                         | `12937` | excerpt: *"The capital of France is Paris…"*                 |
| 2 | What are the benefits of exercise?                     | `12938` | excerpt: *"Exercise provides significant benefits…"*         |
| 3 | Should I quit my job to start a business?              | `12939` | `final_status='degraded'`; std excerpt: *"Deciding whether to quit your job to start a business…"* |
| 4 | What makes a brand feel premium?                       | `12941` | excerpt: *"Creating a premium brand…"*                       |
| 5 | What is consciousness?                                 | `12946` | excerpt: *"Consciousness is one of the most profound and complex…"* |
| 6 | Should I move across the country for a relationship?   | `12947` | excerpt: *"Status strip … move across the country …"*        |
| 7 | Why do I keep sabotaging things that matter to me?     | `12948` | excerpt: *"Status strip … Decision: Clear …"*                |
| 8 | Is taste in music a real indicator of personality?     | `12949` | excerpt: *"Taste in music is often considered…"*             |
| 9 | What makes people trust a founder?                     | `12950` | excerpt: *"Trust is a cornerstone of successful leadership…"* |
| 10| What is love?                                          | `12951` | excerpt: *"Love is a profound and complex emotion…"*         |
| 11| How many continents are there?                         | `12953` | excerpt: *"There are seven continents…"*                     |
| 12| What is the best approach to entering a new market?    | `12954` | excerpt: *"The best approach to entering a new market…"*     |
| 13| What is the nature of reality?                         | `12955` | excerpt: *"The nature of reality is one of the deepest…"*    |

Sessions `12936`, `12940`, `12942`-`12945`, and `12952` are retries /
failed attempts and are not part of the canonical battery.

## What was broken (root causes)

### RC-1 — `sanitizePublicOutput` only stripped `BLOCK_*` markers

`shared/sanitize-public-output.ts` had a regex that removed
`BLOCK_BEGIN_*` / `BLOCK_END_*` paired markers but left other internal
`SCREAMING_SNAKE_CASE` markers (notably `DEPTH_PREVIEW`) in the body.
Downstream the banned-language gate then *correctly* refused to publish
a body containing those markers, so the public response was nuked to
the canned 201-char "I can't release a reliable answer" envelope.

**Visible symptom:** prompt 3 (Q03 / session **12939**) — synthesized
body contained internal markers; published as 201-char canned envelope.
prompt 11 (Q11 / session 12953) — `DEPTH_PREVIEW` markers leaked into
the body and forced the qualified-band posture.

### RC-2 — No source-precedence ladder

`buildPublicResponseForSession` consumed only `synthesizedOutput`. When
the synthesizer returned the canned "no usable answer" envelope, or
when synthesis silently produced an empty/short body, there was no
fallback to `standardOutput` or to the snapshot recovery body — even
when those were both substantive and sanitization-clean.

**Visible symptom:** prompts 7 (12948) and 12 (12954) — synth body was
empty/canned; baseline `standardOutput` and the snapshot recovery body
were both substantive. Public response published with `answer = ""` and
`posture = not_enough_signal`.

### RC-3 — Naked numeric estimates triggered a full nuke

`server/lib/runtime/output/banned-language-filter.ts` had
`containsNakedEstimate` but no companion repair. The
`applyContentFilters` hook in the assembler ran the banned-language
check first and dropped the entire `whyImLeaningThisWay` element on a
single bare percentage — even when the surrounding sentence was
otherwise clean and useful.

**Visible symptom:** prompt 12 (12954) — support signals like
*"Cohort accuracy is 95% across the validated population"* were
dropped entirely instead of being relabeled.

### RC-4 — Negation lead-ins were treated as banned phrases

`containsBannedLanguage` matched the substring `guaranteed` /
`flawless` even when prefixed by a negation (`results aren't
guaranteed`, `there is no flawless model`). Compounding this, it
returned on the first match instead of iterating, so even prose where
the second occurrence had a negation lead-in could be nuked by the
first occurrence.

**Visible symptom:** prompt 3 (12939) — the baseline body's
*"results aren't guaranteed"* sentence tripped the banned-language
gate and forced the response into the canned envelope.

### RC-5 — Canonical `certified` was silently demoted

When `session.finalStatus = "certified"`, `session.terminalAssessment`
was sometimes absent (legacy DB rows). The assembler had no input that
told it the session had a canonical publication state, so it fell back
to the answerability-band heuristic, which on sparse-metadata sessions
defaults to `qualified / useful_but_conditional`. A certified session
with no answerability metadata was therefore quietly downgraded one
posture level.

**Visible symptom:** prompts 1 (12937), 11 (12953), and several others
— published with `useful_but_conditional` despite being canonical
`certified`.

### RC-6 — `scrubArray` filtered but did not propagate repairs

After RC-3 was fixed by adding `repairNakedEstimates`, the assembler's
internal `scrubArray` helper kept the *original* unrepaired string. The
helper called `scrubString` to decide whether to keep an element, but
threw away `scrubString`'s repaired return value. This was a separate,
latent defect surfaced only by the new repair contract.

**Visible symptom:** the assembler regression test
`response containing a naked percentage is filtered` failed: the
naked-estimate item was kept verbatim instead of replaced with its
labeled rewrite.

## What was changed

| ID    | File                                                                   | Change                                                                                                                                           |
|-------|------------------------------------------------------------------------|--------------------------------------------------------------------------------------------------------------------------------------------------|
| F-1   | `shared/sanitize-public-output.ts`                                     | Broadened `BLOCK_MARKER_RE` to match every `[A-Z][A-Z0-9_]*` paired marker. Inner content survives.                                              |
| F-2   | `shared/source-precedence.ts` (new)                                    | Added `isCannedNoUsableAnswerEnvelope`, `isSubstantiveSafeBody`, `isConciseFactualBody`, `pickPublicAnswerSource`. All pure, no I/O. `isSubstantiveSafeBody` accepts an opt-in `nakedEstimatePredicate` so unrepairable verb-form naked estimates gate the source. |
| F-3   | `server/lib/runtime/output/banned-language-filter.ts`                  | Added `repairNakedEstimates(s)` (idempotent). Added `NEGATION_LEADINS_BEFORE_MATCH` skip in `containsBannedLanguage`, and converted the inner loop to `matchAll` so every occurrence of every banned phrase is evaluated. |
| F-4   | `server/lib/runtime/output/public-response-assembler.ts`               | `applyContentFilters` runs `repairNakedEstimates` BEFORE the banned-language check. Added `[PUBLIC-FALLBACK]` log on every collapse / recovery (no body sample → no PII).  |
| F-5   | `server/lib/runtime/output/public-response-assembler.ts`               | Added `canonicalPublicationState` option to `AssembleOptions`. New `modeFromCanonicalState` overrides answerability mapping when canonical set.   |
| F-6   | `server/lib/runtime/output/public-response-for-session.ts`             | Reads `synthesizedOutput` + `standardOutput` + snapshot recovery, runs `pickPublicAnswerSource` ladder (with `nakedEstimatePredicate` wired to `containsNakedEstimate`), passes chosen body + `canonicalPublicationState` (extracted via the new pure `extractCanonicalPublicationState(session)` helper) to assembler. Logs `[PUBLIC-FALLBACK]` per session. |
| F-7   | `server/lib/runtime/output/public-response-assembler.ts` (`scrubArray`) | Now propagates `scrubString`'s repaired return value back into the array instead of filtering on it. Drops only elements `scrubString` rejected.  |
| F-8   | `shared/source-precedence.ts`                                          | Added `repairCorruption(s)` (pure, idempotent) and the locked `SIX_STAGE_FILTER_PIPELINE` constant. `repairCorruption` strips ASCII control chars (except `\n`/`\t`), `U+FFFD`, normalizes `\r\n`→`\n`, removes orphan unclosed `<!--` openers, collapses 3+ blank lines, trims. Wired into `isSubstantiveSafeBody` between marker stripping and naked-estimate repair. |
| F-9   | `server/lib/runtime/output/public-response-assembler.ts` (`scrubString`) | Inserted `repairCorruption` between `sanitizePublicOutput` and `repairNakedEstimates` so the assembler arm executes the same 6-stage filter pipeline as the per-source validation arm in `isSubstantiveSafeBody`. |

No prompt-id or session-id branching was introduced. All changes are
behavioral contracts driven by the shape of the source data.

### The 6-stage filter pipeline (locked contract)

Every public-response source body — whether evaluated by the
per-source validator (`isSubstantiveSafeBody`) or by the assembler
itself (`scrubString`) — runs through the following six stages in
this exact order. The constant `SIX_STAGE_FILTER_PIPELINE` exported
from `shared/source-precedence.ts` is the authoritative declaration
and is asserted by `tests/unit/source-precedence.test.ts`:

| Stage | Name                     | Implementation                                                                | Effect                                                                                          |
|-------|--------------------------|-------------------------------------------------------------------------------|-------------------------------------------------------------------------------------------------|
| 1     | `strip_markers`          | `sanitizePublicOutput` (`shared/sanitize-public-output.ts`)                   | Removes `<!-- BLOCK_X -->…<!-- /BLOCK_X -->` and any other paired `SCREAMING_SNAKE` markers.    |
| 2     | `repair_corruption`      | `repairCorruption` (`shared/source-precedence.ts`)                            | Strips control chars / `U+FFFD`, normalizes line endings, drops orphan `<!--`, collapses blank lines, trims. |
| 3     | `repair_naked_estimates` | `repairNakedEstimates` (`server/lib/runtime/output/banned-language-filter.ts`) | Rewrites naked `\d+%` and naked-odds estimates as `inferred estimate: …`.                       |
| 4     | `banned_language_check`  | `containsBannedLanguage`                                                      | Negation-aware, all-occurrences scan; rejects bodies that still carry banned phrasing.          |
| 5     | `source_selection`       | `pickPublicAnswerSource`                                                      | Walks the synth → baseline → advisory-recovery → none ladder using stages 1–4 as the per-source admit gate. |
| 6     | `serialize`              | assembler `finalizeResponse`                                                  | Emits the final response with posture, evidence basis, and `[PUBLIC-FALLBACK]` log on every collapse / recovery. |

Stages 1–4 are **idempotent** and **pure**. Stage 1 must run before
Stage 2 (otherwise marker tokens that contain incidental whitespace
would survive the corruption step intact). Stage 2 must run before
Stage 3 (otherwise control chars embedded in naked estimates would
break the naked-estimate match). Stages 3 and 4 are decoupled from
each other and from the source ladder so the ladder can advance to
the next source whenever an upstream source fails any stage.

## Tests added / updated

### New regression tests

- `tests/unit/source-precedence.test.ts` — 49 tests covering:
  - canned-envelope detection (exact + near-exact byte matches)
  - substantive-body length gates with allowable concise-factual escape
  - source-precedence ladder ordering (synth > baseline > advisory > none)
  - **6-stage filter pipeline (Task #1140 hard-acceptance)**: asserts
    `SIX_STAGE_FILTER_PIPELINE` constant equals the locked sequence
    `[strip_markers, repair_corruption, repair_naked_estimates,
    banned_language_check, source_selection, serialize]`; that
    `repairCorruption` strips control chars + `U+FFFD` + orphan
    `<!--` openers and is idempotent; that stages 1→2→3→4 compose
    in `isSubstantiveSafeBody` so a body with a marker AND a control
    char AND a naked `30%` is published clean of all three.
  - explicit ordering: sanitize → repair → banned-language → naked-estimate gate
  - unrepairable verb-form naked-estimate gating ("highly likely", "near certain") so the ladder advances to baseline rather than publishing the un-repaired body
  - `sanitizePublicOutput` marker-stripping for arbitrary `SCREAMING_SNAKE` markers
- `tests/unit/canonical-posture-mapping.test.ts` — 7 tests covering:
  - `certified` → `strong / strongly_supported`
  - `advisory` → `qualified / useful_but_conditional`
  - `withheld` → `honest_failure / not_enough_signal`
  - `null` canonical state preserves answerability-driven mapping
- `tests/unit/canonical-state-extraction.test.ts` — 11 tests covering
  the pure `extractCanonicalPublicationState(session)` helper, including
  null-metadata normalization (null `terminalAssessment`, null
  `delivery_tier`, null `finalStatus`, missing fields entirely).
- `tests/fixtures/live-2026-04-27/` — 6 captured session bodies + manifest

### Updated tests (contract changed, not loosened)

- `tests/unit/public-response-assembler.test.ts` — naked-estimate test
  now asserts the **repair-in-place** contract: the offending support
  signal survives but is rewritten with an explicit `inferred estimate:`
  label.
- `tests/benchmarks/hallucination-suite.json` (HAL-04) — `mustStrip…`
  now asserts the unlabeled phrase is gone; new `mustContainInOutput`
  asserts the labeled rewrite is present.
- `tests/unit/output-validation-suites.test.ts` — wired the new
  `mustContainInOutput` field through and added an assertion that
  `containsNakedEstimate` reports zero hits across the full output.
- `tests/contracts/public-response-endpoint.test.ts` — qualified-band
  contract test now uses a non-canonical `finalStatus` so the new
  canonical-override does not (correctly) override the answerability
  mapping. The override path itself is covered by the new dedicated
  unit suite.

## Test posture (after fix)

| Suite               | Tests | Result |
|---------------------|-------|--------|
| `test`              | 1 814 | passed |
| `test:unit`         | 1 699 | passed |
| `test:contracts`    |   184 | passed |
| `test:canonical`    |     6 | passed |
| `test:dom`          |    11 | passed |
| `typecheck`         |     — | passed |
| `verify-migrations` |     — | passed |

## Verification on the original 13-prompt battery

`scripts/audit/rerun-2026-04-28-postfix.ts` re-invokes
`buildPublicResponseForSession` against each persisted session row
from the 2026-04-27 battery. Full per-prompt comparison is in
`exports/live-run-2026-04-28/REPORT.md`. Per-prompt summary:

| #  | Session | Pre-fix posture          | Pre-fix len | Post-fix posture       | Post-fix len | Source after fix           | Notable repair                                                  |
|----|---------|--------------------------|-------------|------------------------|--------------|----------------------------|-----------------------------------------------------------------|
|  1 | 12937   | useful_but_conditional   |       2 030 | strongly_supported     |       2 030  | synthesized_output         | canonical `certified` honored                                   |
|  2 | 12938   | useful_but_conditional   |       3 371 | strongly_supported     |       3 371  | synthesized_output         | canonical `certified` honored                                   |
|  3 | 12939   | withheld                 |         201 | useful_but_conditional |       4 766  | standard_output (baseline) | **canned envelope replaced**; negation lead-in skip lets *"results aren't guaranteed"* survive |
|  4 | 12941   | useful_but_conditional   |       2 922 | strongly_supported     |       2 922  | synthesized_output         | canonical `certified` honored                                   |
|  5 | 12946   | useful_but_conditional   |       3 508 | strongly_supported     |       3 508  | synthesized_output         | canonical `certified` honored                                   |
|  6 | 12947   | useful_but_conditional   |       1 344 | strongly_supported     |       1 344  | synthesized_output         | canonical `certified` honored                                   |
|  7 | 12948   | not_enough_signal        |       **0** | strongly_supported     |       1 383  | snapshot_recovery          | **answer recovered** via advisory-recovery rung                 |
|  8 | 12949   | useful_but_conditional   |       3 388 | strongly_supported     |       3 388  | synthesized_output         | canonical `certified` honored                                   |
|  9 | 12950   | useful_but_conditional   |       4 805 | strongly_supported     |       4 805  | synthesized_output         | canonical `certified` honored                                   |
| 10 | 12951   | useful_but_conditional   |       2 641 | strongly_supported     |       2 641  | synthesized_output         | canonical `certified` honored                                   |
| 11 | 12953   | useful_but_conditional   |       3 566 | strongly_supported     |       3 566  | synthesized_output         | canonical `certified` honored; broadened marker stripper        |
| 12 | 12954   | not_enough_signal        |       **0** | strongly_supported     |       3 294  | synthesized_output         | **answer recovered**; `repairNakedEstimates` rewrites stranded `30%` / `1 in 4` |
| 13 | 12955   | useful_but_conditional   |       4 587 | strongly_supported     |       4 587  | synthesized_output         | canonical `certified` honored                                   |

13 / 13 prompts now publish a substantive answer with the correct
posture. 0 prompts on the canned envelope. 0 prompts on
`not_enough_signal` with empty body. Q03 (`12939`) is correctly held at
`useful_but_conditional` because its `finalStatus = "degraded"`; the
fix recovers a 4 766-char body without lifting the posture
inappropriately.

## Operational visibility

Every public-response build now emits a `[PUBLIC-FALLBACK]` log line
with the chosen source, lengths, and reason codes for synth / baseline
/ advisory recovery. The log line carries no body sample (PII-safe).
When the canonical state overrides the answerability mapping, a second
log line records the override (`[PUBLIC-FALLBACK] mode override
canonical=… assessment-band=… chose=…`). This makes future regressions
of the same family observable from logs without redeploying
instrumentation.
