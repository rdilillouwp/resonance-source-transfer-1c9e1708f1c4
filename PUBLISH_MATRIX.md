# Task #1244 — 10-Prompt Publish Matrix

Target: `https://urbanwolfprotocol.com`
Generated: 2026-05-03T01:43:06.819Z

## Per-prompt rows

Row order corresponds to prompt index in `shared/qa/grounded-prompts.ts`.
Session IDs are listed in the §Session refs table below.

| lockedRouteFamily | synthesizedOutput.length | verified_phase_output_rescue_used | finalPublicAnswerSource | publicationState | publicationReasonCode | synthesisFailureClass | standardOutput_used |
|---|---:|:---:|---|---|---|---|:---:|
| personal_advisory_reflection | 4784 | false | substantive_answer | advisory | ADVISORY_R6_FIELD_PROJECTION_GAP | - | false |
| research_analysis_evidence | 1784 | false | substantive_answer | withheld | WITHHELD_EMPTY_OR_INVALID | structural_candidate_invalid | false |
| decision_ethics_tradeoff | 5809 | false | substantive_answer | advisory | ADVISORY_R6_FIELD_PROJECTION_GAP | - | false |
| - | 201 | false | empty_or_invalid | advisory | ADVISORY_AMBIGUITY_ROUTED | - | false |
| research_analysis_evidence | 638 | false | substantive_answer | withheld | WITHHELD_EMPTY_OR_INVALID | structural_candidate_invalid | false |
| research_analysis_evidence | 5380 | false | substantive_answer | certified | CERTIFIED | - | false |
| personal_advisory_reflection | 834 | false | substantive_answer | certified | CERTIFIED | - | false |
| - | 201 | false | empty_or_invalid | withheld | WITHHELD_EMPTY_OR_INVALID | structural_candidate_invalid | false |
| research_analysis_evidence | 1618 | false | substantive_answer | withheld | WITHHELD_EMPTY_OR_INVALID | structural_candidate_invalid | false |
| personal_advisory_reflection | 4147 | false | substantive_answer | advisory | ADVISORY_R6_FIELD_PROJECTION_GAP | - | false |

## Session refs

| prompt # | sessionId | auditLogReconstruction | runtimeCandidate | verifiedPhaseBody.len |
|---:|---:|:---:|:---:|---:|
| 1 | 174 | false | true | 0 |
| 2 | 175 | false | true | 0 |
| 3 | 176 | false | true | 0 |
| 4 | 177 | false | true | 0 |
| 5 | 178 | false | true | 0 |
| 6 | 179 | false | true | 0 |
| 7 | 180 | false | true | 0 |
| 8 | 181 | false | true | 0 |
| 9 | 182 | false | true | 0 |
| 10 | 183 | false | true | 0 |

## Hard acceptance rules

| Rule | Result | Detail |
|---|:---:|---|
| 1. Zero WITHHELD_MISSING_CORE_OUTPUT when verified-phase body (≥200 chars) existed | PASS | ok |
| 2. Zero candidate_generation_empty when verified-phase body passes validateSynthesisCandidate | PASS | ok |
| 3. Every published row's finalPublicAnswerSource is on the allowlist | FAIL | violating rows: #1=substantive_answer, #3=substantive_answer, #4=empty_or_invalid, #6=substantive_answer, #7=substantive_answer, #10=substantive_answer |
| 4. standardOutput_used is false on every row | PASS | ok |
| 5. Every withheld row carries a specific non-empty blocker code | PASS | ok |

## Summary

**Overall:** FAILURES PRESENT — see acceptance table

Rows: 10, published: 6, withheld: 4, rescue rung used: 0
