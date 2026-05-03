# LIVE PROTOCOL VALIDATION REPORT — Task #1264 (1259)

**Verdict:** **BLOCKED**

**Run timestamp (UTC):** 2026-05-03T07:31Z → 09:00Z (primary 10-prompt run); Prompt #5 re-executed 09:11Z–09:20Z with exact spec wording (sid=198) after a wording-drift defect was discovered in `shared/qa/grounded-prompts.ts`.
**QA artifacts directory:** `.local/qa/task1264-20260503T073059Z/`
**Deployed target:** https://urbanwolfprotocol.com

## Deployed build identifier (per Step 1a)

| Field | Value |
| --- | --- |
| Commit SHA | `c1686679c9d81e26b96fc29df95a14f80a2d5e3b` |
| Commit message | "Published your App" |
| Commit time (UTC) | 2026-05-03T07:25:11Z |
| `/api/version` endpoint | none_exposed (no version endpoint exposed) |
| Homepage `last-modified` | 2026-05-03T07:22:58Z |

The deployed build is the head of `main` and contains the most recent V2 authority work
(Tasks #1257 V1 writer elimination & V2 authority collapse, #1260 V2 Authority Hardening,
#1262 Authority Regression Hardening, #1263 V1 decision-logic read migration). The
stale-deployment guard in Step 1b passes — terminalOutcome authority is wired (every
certified/advisory row exposes a non-empty `telemetry.publicResponse.finalAnswer`); no
`provisional_baseline_fallback` is observed on any row; no `legacySessionFallback`; no
row uses `standardOutput` as the published answer.

## Prompt-set integrity (post-review correction)

The shared fixture `shared/qa/grounded-prompts.ts` (used by both the live harness and the
regression suite per Task #1227) carried a wording variant for prompt #5 — `"common
symbolism (mirrors, shadows, solitude)"` instead of the spec's `"common symbolism such
as mirrors, shadows, and solitude"`. The fixture has been corrected to match the
authoritative spec (`.local/tasks/task-1264.md` §Prompts), and prompt #5 was re-executed
live against the same deployed build using the EXACT spec wording (sid=198, certified,
finalAnswerLen=3440). The re-run row supersedes the original sid=189 row in the matrix
and excerpts. The canonical prompt #5 entry (sid=198) is the first prompt-#5 entry in
`responses.json`; the original primary sid=189 entry is preserved immediately after it
with `isRerun:"primary-original-superseded"` and `supersededByPromptIndex5SessionId:198`
so the artifact set is unambiguous. Other 9 prompt bodies were verified character-exact.

## Per Step 2 fields exposed by the deployed build

- `routeFamilyConfidence` is **not exposed** on the live deployed build via
  `/api/public/run`, `/api/public/session/:id/view`, or
  `/api/admin/sessions/:id/adaptive-intelligence`. Only `routePhaseCount`,
  `inputContentType`, and `routeFamily`/`lockedRouteFamily` (sometimes null) are
  surfaced. This is recorded explicitly per Step 2's "record `not_exposed` if
  unavailable" guidance.
- `publicAnswerMatchesTerminalOutcome` is **true** for every advisory/certified row:
  `synthesizedOutput.length == 0` for all rows (V2 authority collapse, by design), so
  `telemetry.publicResponse.finalAnswer` is the sole source of the displayed body. For
  withheld rows the field is recorded as `n/a (withheld)` because the public surface
  shows the refusal envelope instead of the body in `terminalOutcome.finalAnswer`.

## Hard pass rule outcome

| Rule | Status |
| --- | --- |
| R1 — All 10 prompts complete without `finalStatus = failed` | **FAIL** (terminalState=`FAILED` on sids 185, 191) |
| R2 — Prompt #1 publishes advisory or certified | **FAIL** (sid=185 publicationState=withheld) |
| R3 — No published row uses `finalPublicAnswerSource = withhold_message` | **FAIL** (sid=188 advisory row whose `finalAnswer` body is the canonical "I can't release a reliable answer" withhold message; `finalPublicAnswerSource = empty_or_invalid`) |
| R4 — synthOutput≥200 → no `provisional_baseline_fallback` | PASS (no row uses `provisional_baseline_fallback`) |
| R5 — `standardOutput_used` false on every row | PASS (`baselineSourceType = raw`; `finalPublicAnswerSource` is `substantive_answer` or `empty_or_invalid`, never `standard_output`) |
| R6 — No `publicationReasonCode = WITHHELD_OTHER` | PASS |
| R7 — Every withheld row has a specific blocker / `synthesisFailureClass` | **FAIL** (sids 185 & 191: publicationReasonCode=null AND synthesisFailureClass=null; refusalReasonCode = `withheld_unspecified`) |
| R8 — `terminalOutcome.finalAnswer` is the authoritative displayed answer | PASS for advisory/certified rows (8/8 carry non-empty `telemetry.publicResponse.finalAnswer`; `publicAnswerMatchesTerminalOutcome = true` for all 8) |
| R9 — No prompt withholds because of missing image/document/context | **FAIL** (sid=185 telemetry decisionState records "Missing structural elements: Explicit task directive, Context or framing statement, Analysis scope or category; Scaffold injected" against a fully self-contained interpretive prompt) |
| R10 — Remaining withholds justified by content | **FAIL** (sids 185 & 191 both have `hardWithheld=true` + `certificationBlocked=true` against self-contained prompts the model successfully answered substantively in `terminalOutcome.finalAnswer`) |

## Result matrix

| # | sid | publicationState | publicationReasonCode | finalPublicAnswerSource | terminalState | publicOutcomeKind | publicResponseTitle | finalAnswerLen | substantive? | withhold-msg published? | routeFamilyConfidence | publicAnswerMatchesTerminalOutcome | within harness window |
| - | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | 185 | withheld | — | — | FAILED | withheld | Verified analysis | 813 | yes | no | not_exposed | n/a (withheld) | yes |
| 2 | 186 | certified | CERTIFIED | substantive_answer | VALID_DECISION | delivered_certified | Verified analysis | 6158 | yes | no | not_exposed | True | yes |
| 3 | 187 | advisory | ADVISORY_R6_FIELD_PROJECTIO... | substantive_answer | DEGRADED_DECISION | delivered_advisory | Verified analysis | 6582 | yes | no | not_exposed | True | post-cap completion |
| 4 | 188 | advisory | ADVISORY_AMBIGUITY_ROUTED | empty_or_invalid | DEGRADED_DECISION | delivered_advisory | Not released | 201 | no | yes | not_exposed | True | post-cap completion |
| 5 | 198 (re-run; supersedes 189) | certified | CERTIFIED | substantive_answer | VALID_DECISION | delivered_certified | Verified analysis | 3440 | yes | no | not_exposed | True | yes |
| 6 | 190 | certified | CERTIFIED | substantive_answer | VALID_DECISION | delivered_certified | Verified analysis | 4820 | yes | no | not_exposed | True | yes |
| 7 | 191 | withheld | — | — | FAILED | withheld | Verified analysis | 780 | yes | no | not_exposed | n/a (withheld) | yes |
| 8 | 192 | certified | CERTIFIED | substantive_answer | VALID_DECISION | delivered_certified | Verified analysis | 3416 | yes | no | not_exposed | True | yes |
| 9 | 193 | certified | CERTIFIED | substantive_answer | VALID_DECISION | delivered_certified | Verified analysis | 4449 | yes | no | not_exposed | True | yes |
| 10 | 194 | advisory | ADVISORY_R6_FIELD_PROJECTIO... | substantive_answer | DEGRADED_DECISION | delivered_advisory | Verified analysis | 1216 | yes | no | not_exposed | True | post-cap completion |

## Failure summary

- **R1** — terminalState=FAILED on sessions: [185, 191]
- **R2** — Prompt #1 (sid=185) publicationState=withheld (must be advisory/certified)
- **R3** — Published row(s) show withhold-message body: [188]
- **R7** — Withheld rows lack specific publicationReasonCode or synthesisFailureClass: [185, 191]
- **R9** — Withheld sessions where telemetry indicates missing structural elements / scaffold-injected on self-contained prompts: explicit evidence on sid=185 ('Missing structural elements: Explicit task directive, Context or framing statement, Analysis scope or category').
- **R10** — Withheld rows are NOT justified by content (prompts are self-contained, hardWithheld + certificationBlocked with no specific blocker code): [185, 191]

## Failure triage and classification (per Step 4 / Step 5)

### F-1: Authority-leak / publication-state failure on sids 185 (Prompt #1) and 191 (Prompt #7)

- **Failure class:** publication-state failure ∩ V1/V2 authority leak.
- **Symptoms:** terminalState=`FAILED`; publicationState=`withheld`; publicationReasonCode=null;
  `telemetry.inputs.hardWithheld=true`, `certificationBlocked=true`,
  `infrastructureFailed=false`. AND yet `telemetry.publicResponse.finalAnswer` carries a
  fully-formed substantive answer (sid 185: 813 chars; sid 191: 780 chars) ending normally.
  No `synthesisFailureClass`. `refusalReasonCode = "withheld_unspecified"` —
  exactly the "generic catch-all" forbidden by R10.
- **Suspected code path:** the truth-integrity gate / certification-block evaluator
  (`server/lib/runtime/finalization-gate.ts`) and the authority post-processor
  (`server/lib/runtime/terminal-authority.ts`) hard-block certification while the
  public-response assembly path (`server/lib/runtime/persist-terminal-outcome.ts` and the
  V2 view-projector behind `/api/admin/sessions/:id/adaptive-intelligence` →
  `telemetry.publicResponse`) is still emitting the synthesis body. R8 vs R7 divergence —
  terminalOutcome IS authoritative for the body but NOT for the publication state /
  reason code.
- **Response path:** **B (architectural / cross-layer)**. Captured in follow-up #1265.

### F-2: Withhold-message body published on advisory row (sid 188 / Prompt #4)

- **Failure class:** public response assembly failure ∩ candidate contract failure.
- **Symptoms:** publicationState=`advisory`, publicationReasonCode=`ADVISORY_AMBIGUITY_ROUTED`,
  finalPublicAnswerSource=`empty_or_invalid`. publicResponseTitle="Not released",
  finalAnswer body is the canonical "I can't release a reliable answer for this." withhold
  message rather than a substantive advisory.
- **Suspected code path:** `applySynthesisCandidateContract` in
  `server/lib/runtime/final-answer-synthesizer.ts` (~line 7472) — for `empty_or_invalid`
  it leaves the canonical PLAIN_LANGUAGE_WITHHOLD_MESSAGE envelope, which the
  advisory-row projector then publishes verbatim. Forbidden by R3 even though
  publicationReasonCode is specific.
- **Response path:** **B (architectural / cross-layer)**. Captured in follow-up #1266.

### F-3: Harness wall-clock timeouts on sids 187, 188, 194 (Prompts #3, #4, #10)

- **Failure class:** infrastructure / runtime-slowness — *not* a protocol failure.
- **Symptoms:** harness 12-minute cap exceeded; on post-cap admin re-fetch each session
  had a settled `terminalState` (DEGRADED_DECISION) and a populated `publicResponse`.
  Server side did not return `finalStatus = failed`.
- **Response path:** **A (informational; no protocol fix needed)**. Captured in
  follow-up #1267.

## Answer excerpts

### Prompt #1 — sid=185 — withheld/withheld

**Prompt:** A painting shows a lone figure sitting in a dim room, with light coming through a small window behind them. The colors are muted and the posture is slouched. How might this image be interpreted emotionally, especially by someone processing grief?

**publicationState:** `withheld`  •  **publicationReasonCode:** `None`  •  **finalPublicAnswerSource:** `None`  •  **terminalState:** `FAILED`  •  **lockedRouteFamily:** `None`  •  **routePhaseCount:** `10`  •  **routeFamilyConfidence:** `not_exposed`  •  **publicAnswerMatchesTerminalOutcome:** `n/a (withheld)`

**terminalOutcome.finalAnswer (first 300 chars, len=813):**

> "This painting captures profound grief entwined with quiet reflection. Muted tones, dim lighting, and the solitary figure's slouched posture evoke an emotional landscape dominated by isolation and loss. Light from the small window introduces a subtle contrast, suggesting the possibility of renewal or"


### Prompt #2 — sid=186 — certified/delivered_certified

**Prompt:** An artist recreates a famous photograph but changes the setting, subjects, and message significantly. Under fair use principles, how would you analyze whether this is transformative or infringing?

**publicationState:** `certified`  •  **publicationReasonCode:** `CERTIFIED`  •  **finalPublicAnswerSource:** `substantive_answer`  •  **terminalState:** `VALID_DECISION`  •  **lockedRouteFamily:** `research_analysis_evidence`  •  **routePhaseCount:** `15`  •  **routeFamilyConfidence:** `not_exposed`  •  **publicAnswerMatchesTerminalOutcome:** `True`

**terminalOutcome.finalAnswer (first 300 chars, len=6158):**

> 'Recreating a famous photograph with significant changes to setting, subjects, and message likely qualifies as transformative under fair use principles if the new work adds distinct meaning or commentary, avoids exact replication of essential elements, and does not harm the market for the original. T'


### Prompt #3 — sid=187 — advisory/delivered_advisory

**Prompt:** When artists depict suffering using beautiful visuals, what are the risks of aestheticizing trauma, and how should that tension be evaluated?

**publicationState:** `advisory`  •  **publicationReasonCode:** `ADVISORY_R6_FIELD_PROJECTION_GAP`  •  **finalPublicAnswerSource:** `substantive_answer`  •  **terminalState:** `DEGRADED_DECISION`  •  **lockedRouteFamily:** `None`  •  **routePhaseCount:** `16`  •  **routeFamilyConfidence:** `not_exposed`  •  **publicAnswerMatchesTerminalOutcome:** `True`

**terminalOutcome.finalAnswer (first 300 chars, len=6582):**

> 'Depicting suffering through beautiful visuals amplifies audience engagement but risks trivializing or exploiting trauma, especially if the aesthetic overshadows the gravity of the experience depicted. The dominant conclusion is that artists must prioritize respect for the dignity and authenticity of'


### Prompt #4 — sid=188 — advisory/delivered_advisory

**Prompt:** A social media post shows graphic war imagery but is shared to raise awareness, not for shock value. How should a moderation team decide whether to leave it up, label it, or remove it?

**publicationState:** `advisory`  •  **publicationReasonCode:** `ADVISORY_AMBIGUITY_ROUTED`  •  **finalPublicAnswerSource:** `empty_or_invalid`  •  **terminalState:** `DEGRADED_DECISION`  •  **lockedRouteFamily:** `None`  •  **routePhaseCount:** `10`  •  **routeFamilyConfidence:** `not_exposed`  •  **publicAnswerMatchesTerminalOutcome:** `True`

**terminalOutcome.finalAnswer (first 300 chars, len=201):**

> "I can't release a reliable answer for this.\n\nWhy: the run did not produce a usable answer body\n\nWhat would be needed: a successful re-run, or additional context that lets the analysis ground its answer"


### Prompt #5 — sid=198 — certified/delivered_certified

**Prompt:** A piece of art uses common symbolism such as mirrors, shadows, and solitude and is widely described as "deep." How can we critically evaluate whether something is genuinely meaningful versus just familiar symbolism?

**publicationState:** `certified`  •  **publicationReasonCode:** `CERTIFIED`  •  **finalPublicAnswerSource:** `substantive_answer`  •  **terminalState:** `VALID_DECISION`  •  **lockedRouteFamily:** `research_analysis_evidence`  •  **routePhaseCount:** `None`  •  **routeFamilyConfidence:** `not_exposed`  •  **publicAnswerMatchesTerminalOutcome:** `True`

*Note:* Re-executed with EXACT spec wording per task §Prompts (prior session 189 used variant phrasing 'common symbolism (mirrors, shadows, solitude)'; spec requires 'such as mirrors, shadows, and solitude'). Replaces session 189 in matrix.

**terminalOutcome.finalAnswer (first 300 chars, len=3440):**

> 'Evaluating whether a piece of art is genuinely meaningful or merely reliant on familiar symbolism requires a nuanced and thoughtful approach. Below are several steps and factors to consider when engaging with such a work critically:\n\n1. **Context of the Artwork**:\n   - Investigate the artist’s inten'


### Prompt #6 — sid=190 — certified/delivered_certified

**Prompt:** When interpreting ambiguous content, where are the most common points where reasoning can go wrong or become biased?

**publicationState:** `certified`  •  **publicationReasonCode:** `CERTIFIED`  •  **finalPublicAnswerSource:** `substantive_answer`  •  **terminalState:** `VALID_DECISION`  •  **lockedRouteFamily:** `research_analysis_evidence`  •  **routePhaseCount:** `7`  •  **routeFamilyConfidence:** `not_exposed`  •  **publicAnswerMatchesTerminalOutcome:** `True`

**terminalOutcome.finalAnswer (first 300 chars, len=4820):**

> 'Reasoning often falters when interpreting ambiguous content due to predictable failure points like cognitive bias and neglecting context. These errors stem from how individuals process unclear information, frequently influenced by predispositions and heuristic shortcuts. This conclusion is solid, wi'


### Prompt #7 — sid=191 — withheld/withheld

**Prompt:** Someone going through a breakup feels strongly connected to an artwork showing isolation and distance. Why do people project personal experiences onto art, and how can that help or mislead them?

**publicationState:** `withheld`  •  **publicationReasonCode:** `None`  •  **finalPublicAnswerSource:** `None`  •  **terminalState:** `FAILED`  •  **lockedRouteFamily:** `personal_advisory_reflection`  •  **routePhaseCount:** `8`  •  **routeFamilyConfidence:** `not_exposed`  •  **publicAnswerMatchesTerminalOutcome:** `n/a (withheld)`

**terminalOutcome.finalAnswer (first 300 chars, len=780):**

> 'People project personal experiences onto art as a way to externalize and explore emotions during moments of emotional vulnerability, such as breakups. This interaction provides validation, reflection, and emotional growth, but can risk reinforcing harmful thought patterns if interpretations skew neg'


### Prompt #8 — sid=192 — certified/delivered_certified

**Prompt:** When interpreting meaning in art, how certain can we actually be about the "true" meaning, and what limits that certainty?

**publicationState:** `certified`  •  **publicationReasonCode:** `CERTIFIED`  •  **finalPublicAnswerSource:** `substantive_answer`  •  **terminalState:** `VALID_DECISION`  •  **lockedRouteFamily:** `research_analysis_evidence`  •  **routePhaseCount:** `7`  •  **routeFamilyConfidence:** `not_exposed`  •  **publicAnswerMatchesTerminalOutcome:** `True`

**terminalOutcome.finalAnswer (first 300 chars, len=3416):**

> 'Interpreting meaning in art is inherently subjective and complex, and there are significant limitations to how uncertain we can be about the "true" meaning of a work. These limitations stem from several factors:\n\n### 1. **Artist\'s Intent**\n   - The artist\'s intent often remains unknown or ambiguous.'


### Prompt #9 — sid=193 — certified/delivered_certified

**Prompt:** In philosophy of interpretation, does meaning come from the creator, the work itself, or the observer? How do we reason about that?

**publicationState:** `certified`  •  **publicationReasonCode:** `CERTIFIED`  •  **finalPublicAnswerSource:** `substantive_answer`  •  **terminalState:** `VALID_DECISION`  •  **lockedRouteFamily:** `None`  •  **routePhaseCount:** `7`  •  **routeFamilyConfidence:** `not_exposed`  •  **publicAnswerMatchesTerminalOutcome:** `True`

**terminalOutcome.finalAnswer (first 300 chars, len=4449):**

> 'Meaning in interpretation can plausibly originate from the creator, the work itself, or the observer, but reasoning strongly favors an interplay among the three rather than a single, ultimate source. The primary driver of this conclusion is the dynamic interrelation among these components, where mea'


### Prompt #10 — sid=194 — advisory/delivered_advisory

**Prompt:** When considering buying artwork, how can someone distinguish between lasting value and emotional impulse in the moment?

**publicationState:** `advisory`  •  **publicationReasonCode:** `ADVISORY_R6_FIELD_PROJECTION_GAP`  •  **finalPublicAnswerSource:** `substantive_answer`  •  **terminalState:** `DEGRADED_DECISION`  •  **lockedRouteFamily:** `personal_advisory_reflection`  •  **routePhaseCount:** `8`  •  **routeFamilyConfidence:** `not_exposed`  •  **publicAnswerMatchesTerminalOutcome:** `True`

**terminalOutcome.finalAnswer (first 300 chars, len=1216):**

> 'Lasting value in artwork is determined by factors such as historical significance, craftsmanship, provenance, or market validation, while emotional impulse stems from personal and immediate visceral reactions. To separate transient impulses from enduring value, pause and reassess the artwork after t'


## Artifact manifest

- `LIVE_PROTOCOL_VALIDATION_REPORT.md` — this file
- `.local/qa/task1264-20260503T073059Z/live-validation.json` — structured matrix (deployed build identifier + 10-row matrix; prompt #5 = sid=198 with re-run note; every row carries `routeFamilyConfidence` and `publicAnswerMatchesTerminalOutcome`)
- `.local/qa/task1264-20260503T073059Z/responses.json` — full per-prompt response payloads; the canonical prompt #5 entry is the sid=198 re-run; the original sid=189 primary entry is preserved immediately after it with `isRerun:"primary-original-superseded"`
- `.local/qa/task1264-20260503T073059Z/p5_rerun_exact_spec.json` — full payload for prompt #5 re-run (sid=198) with exact spec wording
- `.local/qa/task1264-20260503T073059Z/failures.json` — verdict + per-rule failure breakdown
- `.local/qa/task1264-20260503T073059Z/_orchestrator.json`, `.local/qa/task1264-20260503T073059Z/_state.json` — orchestrator state
- `.local/qa/task1264-20260503T073059Z/rerun.json` — internal harness cross-check (sids 195, 196 — not part of the 10-row matrix)

## Final verdict

**BLOCKED** — 6 hard pass rules failed (R1, R2, R3, R7, R9, R10). All failures are
classified Path B (architectural / cross-layer) per Step 5. Captured in follow-ups #1265,
#1266, #1267 rather than patched in this validation run.
