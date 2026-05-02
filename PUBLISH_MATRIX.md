# Task #1244 — 10-Prompt Publish Matrix

Target: `https://urbanwolfprotocol.com`
Generated: 2026-05-02T16:48:58.201Z

## Per-prompt rows

Row order corresponds to prompt index in `shared/qa/grounded-prompts.ts`.
Session IDs are listed in the §Session refs table below.

| lockedRouteFamily | synthesizedOutput.length | verified_phase_output_rescue_used | finalPublicAnswerSource | publicationState | publicationReasonCode | synthesisFailureClass | standardOutput_used |
|---|---:|:---:|---|---|---|---|:---:|
| personal_advisory_reflection | 4464 | false | canonical_synthesized_output | advisory | ADVISORY_TRUST_DEGRADED | - | false |
| - | 1155 | false | advisory_recovery | advisory | ADVISORY_AMBIGUITY_ROUTED | - | false |
| decision_ethics_tradeoff | 4222 | false | canonical_synthesized_output | advisory | ADVISORY_TRUST_DEGRADED | - | false |
| decision_ethics_tradeoff | 201 | false | synthesizedOutput | withheld | WITHHELD_OTHER | - | false |
| research_analysis_evidence | 3674 | false | advisory_recovery | advisory | ADVISORY_AMBIGUITY_ROUTED | - | false |
| - | 1054 | false | provisional_baseline_fallback | certified | CERTIFIED | structural_candidate_invalid | false |
| personal_advisory_reflection | 2993 | false | provisional_baseline_fallback | certified | CERTIFIED | - | false |
| - | 3162 | false | advisory_recovery | advisory | ADVISORY_AMBIGUITY_ROUTED | - | false |
| - | 5601 | false | canonical_synthesized_output | certified | CERTIFIED | - | false |
| personal_advisory_reflection | 3741 | false | canonical_synthesized_output | advisory | ADVISORY_TRUST_DEGRADED | - | false |

## Session refs

| prompt # | sessionId | auditLogReconstruction | runtimeCandidate | verifiedPhaseBody.len |
|---:|---:|:---:|:---:|---:|
| 1 | 142 | false | true | 0 |
| 2 | 143 | false | true | 0 |
| 3 | 144 | false | true | 0 |
| 4 | 145 | false | true | 0 |
| 5 | 146 | false | true | 0 |
| 6 | 147 | false | true | 0 |
| 7 | 148 | false | true | 0 |
| 8 | 149 | false | true | 0 |
| 9 | 150 | false | true | 0 |
| 10 | 151 | false | true | 0 |

## Hard acceptance rules

| Rule | Result | Detail |
|---|:---:|---|
| 1. Zero WITHHELD_MISSING_CORE_OUTPUT when verified-phase body (≥200 chars) existed | PASS | ok |
| 2. Zero candidate_generation_empty when verified-phase body passes validateSynthesisCandidate | PASS | ok |
| 3. Every published row's finalPublicAnswerSource is on the allowlist | FAIL | violating rows: #6=provisional_baseline_fallback, #7=provisional_baseline_fallback |
| 4. standardOutput_used is false on every row | PASS | ok |
| 5. Every withheld row carries a specific non-empty blocker code | FAIL | violating rows: #4=WITHHELD_OTHER |

## Summary

**Overall:** FAILURES PRESENT — see acceptance table

Rows: 10, published: 9, withheld: 1, rescue rung used: 0
