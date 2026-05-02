# Task #1244 — 10-Prompt Publish Matrix

Target: `https://urbanwolfprotocol.com`
Generated: 2026-05-02T22:36:21.420Z

## Per-prompt rows

Row order corresponds to prompt index in `shared/qa/grounded-prompts.ts`.
Session IDs are listed in the §Session refs table below.

| lockedRouteFamily | synthesizedOutput.length | verified_phase_output_rescue_used | finalPublicAnswerSource | publicationState | publicationReasonCode | synthesisFailureClass | standardOutput_used |
|---|---:|:---:|---|---|---|---|:---:|
| personal_advisory_reflection | 4668 | false | canonical_synthesized_output | advisory | ADVISORY_TRUST_DEGRADED | - | false |
| research_analysis_evidence | 5336 | false | canonical_synthesized_output | certified | CERTIFIED | - | false |
| - | 6285 | false | - | withheld | WITHHELD_CROSS_PHASE_CONTRADICTION | - | false |
| - | 3623 | false | advisory_recovery | advisory | ADVISORY_AMBIGUITY_ROUTED | - | false |
| research_analysis_evidence | 6444 | false | canonical_synthesized_output | certified | CERTIFIED | - | false |
| - | 1057 | false | provisional_baseline_fallback | certified | CERTIFIED | - | false |
| research_analysis_evidence | 3239 | false | advisory_recovery | advisory | ADVISORY_AMBIGUITY_ROUTED | - | false |
| research_analysis_evidence | 5413 | false | canonical_synthesized_output | certified | CERTIFIED | - | false |
| personal_advisory_reflection | 850 | false | withhold_message | advisory | ADVISORY_TRUST_DEGRADED | structural_candidate_invalid | false |

## Session refs

| prompt # | sessionId | auditLogReconstruction | runtimeCandidate | verifiedPhaseBody.len |
|---:|---:|:---:|:---:|---:|
| 1 | 162 | false | true | 0 |
| 2 | 163 | false | true | 0 |
| 3 | 164 | false | true | 0 |
| 5 | 166 | false | true | 0 |
| 6 | 168 | false | true | 0 |
| 7 | 170 | false | true | 0 |
| 8 | 171 | false | true | 0 |
| 9 | 172 | false | true | 0 |
| 10 | 173 | false | true | 0 |

## Hard acceptance rules

| Rule | Result | Detail |
|---|:---:|---|
| 1. Zero WITHHELD_MISSING_CORE_OUTPUT when verified-phase body (≥200 chars) existed | PASS | ok |
| 2. Zero candidate_generation_empty when verified-phase body passes validateSynthesisCandidate | PASS | ok |
| 3. Every published row's finalPublicAnswerSource is on the allowlist | FAIL | violating rows: #7=provisional_baseline_fallback, #10=withhold_message |
| 4. standardOutput_used is false on every row | PASS | ok |
| 5. Every withheld row carries a specific non-empty blocker code | PASS | ok |

## Summary

**Overall:** FAILURES PRESENT — see acceptance table

Rows: 9, published: 8, withheld: 1, rescue rung used: 0
