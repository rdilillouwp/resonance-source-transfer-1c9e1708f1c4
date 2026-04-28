# BUG_FIX_REPORT — Task #1140

**Scope:** the 13-prompt live battery on 2026-04-27 in which prompts 3,
7, and 12 returned no usable answer body and prompts 1 and 11 published
with the wrong posture. The underlying answers existed in the database;
the bugs lived entirely in the synthesis → public-response output path.

**Constraint observed:** no prompt-id or session-id branching anywhere
in the fix.

## What was broken (root causes)

### RC-1 — `sanitizePublicOutput` only stripped `BLOCK_*` markers

`shared/sanitize-public-output.ts` had a regex that removed
`BLOCK_BEGIN_*` / `BLOCK_END_*` paired markers but left other internal
`SCREAMING_SNAKE_CASE` markers (notably `DEPTH_PREVIEW`) in the body.
Downstream the banned-language gate then *correctly* refused to publish
a body containing those markers, so the public response was nuked to
the canned 201-char "I can't release a reliable answer" envelope.

**Visible symptom:** prompt 3 (Q03 / session 12941) — synthesized body
contained a `DEPTH_PREVIEW` marker; published as 201-char canned
envelope.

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

**Visible symptom:** support signals like "Cohort accuracy is 95%
across the validated population" were dropped entirely instead of being
relabeled.

### RC-4 — Negation lead-ins were treated as banned phrases

`containsBannedLanguage` matched the substring `guaranteed` /
`flawless` even when prefixed by a negation (`results aren't
guaranteed`, `there is no flawless model`). This caused otherwise-fine
LLM prose to trigger the nuke path.

**Visible symptom:** prompt 3 (12941) — the synth body's
*"results aren't guaranteed"* sentence tripped the banned-language gate
and forced the response into the canned envelope.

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
| F-2   | `shared/source-precedence.ts` (new)                                    | Added `isCannedNoUsableAnswerEnvelope`, `isSubstantiveSafeBody`, `isConciseFactualBody`, `pickPublicAnswerSource`. All pure, no I/O.             |
| F-3   | `server/lib/runtime/output/banned-language-filter.ts`                  | Added `repairNakedEstimates(s)` (idempotent). Added `NEGATION_LEADINS_BEFORE_MATCH` skip in `containsBannedLanguage`.                            |
| F-4   | `server/lib/runtime/output/public-response-assembler.ts`               | `applyContentFilters` runs `repairNakedEstimates` BEFORE the banned-language check. Added `[PUBLIC-FALLBACK]` log on every collapse / recovery.  |
| F-5   | `server/lib/runtime/output/public-response-assembler.ts`               | Added `canonicalPublicationState` option to `AssembleOptions`. New `modeFromCanonicalState` overrides answerability mapping when canonical set.   |
| F-6   | `server/lib/runtime/output/public-response-for-session.ts`             | Reads `synthesizedOutput` + `standardOutput` + snapshot recovery, runs `pickPublicAnswerSource` ladder, passes chosen body + `canonicalPublicationState` (from `finalStatus` / `terminalAssessment.delivery_tier`) to assembler. Logs `[PUBLIC-FALLBACK]` per session. |
| F-7   | `server/lib/runtime/output/public-response-assembler.ts` (`scrubArray`) | Now propagates `scrubString`'s repaired return value back into the array instead of filtering on it. Drops only elements `scrubString` rejected.  |

No prompt-id or session-id branching was introduced. All changes are
behavioral contracts driven by the shape of the source data.

## Tests added / updated

### New regression tests

- `tests/unit/source-precedence.test.ts` — 32 tests covering:
  - canned-envelope detection (exact + near-exact byte matches)
  - substantive-body length gates with allowable concise-factual escape
  - source-precedence ladder ordering (synth > baseline > advisory > none)
  - `sanitizePublicOutput` marker-stripping for arbitrary `SCREAMING_SNAKE` markers
- `tests/unit/canonical-posture-mapping.test.ts` — 7 tests covering:
  - `certified` → `strong / strongly_supported`
  - `advisory` → `qualified / useful_but_conditional`
  - `withheld` → `honest_failure / not_enough_signal`
  - `null` canonical state preserves answerability-driven mapping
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

| Suite              | Tests | Result |
|--------------------|-------|--------|
| `test`             | 1 814 | passed |
| `test:unit`        | 1 669 | passed |
| `test:contracts`   |   184 | passed |
| `test:canonical`   |     6 | passed |
| `test:dom`         |    11 | passed |
| `typecheck`        |     — | passed |
| `verify-migrations`|     — | passed |

## Verification on the original 13-prompt battery

`scripts/audit/rerun-2026-04-28-postfix.ts` re-invokes
`buildPublicResponseForSession` against each persisted session row
from the 2026-04-27 battery. Full per-prompt comparison is in
`exports/live-run-2026-04-28/REPORT.md`. Headline:

| Original failure                                      | Pre-fix outcome                | Post-fix outcome                              |
|-------------------------------------------------------|--------------------------------|-----------------------------------------------|
| #3 — quit my job to start a business?                | `withheld`, 201 chars (canned) | `strongly_supported`, 2 922 chars (synth)     |
| #7 — sabotaging things that matter to me             | `not_enough_signal`, 0 chars   | `strongly_supported`, 1 383 chars (snapshot)  |
| #12 — entering a new market                          | `not_enough_signal`, 0 chars   | `strongly_supported`, 3 294 chars (synth)     |
| #1 — capital of France (wrong posture)               | `useful_but_conditional`       | `strongly_supported` (canonical override)     |
| #11 — how many continents (wrong posture)            | `useful_but_conditional`       | `strongly_supported` (canonical override)     |

13 / 13 prompts now publish a substantive answer with the correct
posture. 0 prompts on the canned envelope. 0 prompts on
`not_enough_signal` with empty body.

## Operational visibility

Every public-response build now emits a `[PUBLIC-FALLBACK]` log line
with the chosen source, lengths, and reason codes for synth / baseline
/ advisory recovery. When the canonical state overrides the
answerability mapping, a second log line records the override
(`[PUBLIC-FALLBACK] mode override canonical=… assessment-band=… chose=…`).
This makes future regressions of the same family observable from logs
without redeploying instrumentation.
