# Task #1244 — 10-Prompt Publish Matrix

Target: `https://urbanwolfprotocol.com`
Generated: 2026-05-02T21:00:23.427Z

## Per-prompt rows

Row order corresponds to prompt index in `shared/qa/grounded-prompts.ts`.
Session IDs are listed in the §Session refs table below.

| lockedRouteFamily | synthesizedOutput.length | verified_phase_output_rescue_used | finalPublicAnswerSource | publicationState | publicationReasonCode | synthesisFailureClass | standardOutput_used |
|---|---:|:---:|---|---|---|---|:---:|
| personal_advisory_reflection | 805 | false | withhold_message | advisory | ADVISORY_TRUST_DEGRADED | structural_candidate_invalid | false |
| research_analysis_evidence | 5803 | false | canonical_synthesized_output | certified | CERTIFIED | - | false |
| decision_ethics_tradeoff | 6494 | false | canonical_synthesized_output | advisory | ADVISORY_TRUST_DEGRADED | - | false |
| - | 201 | false | synthesizedOutput | withheld | WITHHELD_OTHER | - | false |
| research_analysis_evidence | 3746 | false | advisory_recovery | advisory | ADVISORY_AMBIGUITY_ROUTED | - | false |
| - | 5216 | false | canonical_synthesized_output | certified | CERTIFIED | - | false |
| - | 2699 | false | provisional_baseline_fallback | certified | CERTIFIED | - | false |
| research_analysis_evidence | 2976 | false | advisory_recovery | advisory | ADVISORY_AMBIGUITY_ROUTED | - | false |
| research_analysis_evidence | 5216 | false | canonical_synthesized_output | certified | CERTIFIED | - | false |
| personal_advisory_reflection | 4376 | false | canonical_synthesized_output | advisory | ADVISORY_TRUST_DEGRADED | - | false |

## Session refs

| prompt # | sessionId | auditLogReconstruction | runtimeCandidate | verifiedPhaseBody.len |
|---:|---:|:---:|:---:|---:|
| 1 | 152 | false | true | 0 |
| 2 | 153 | false | true | 0 |
| 3 | 154 | false | true | 0 |
| 4 | 155 | false | true | 0 |
| 5 | 156 | false | true | 0 |
| 6 | 157 | false | true | 0 |
| 7 | 158 | false | true | 0 |
| 8 | 159 | false | true | 0 |
| 9 | 160 | false | true | 0 |
| 10 | 161 | false | true | 0 |

## Hard acceptance rules

| Rule | Result | Detail |
|---|:---:|---|
| 1. Zero WITHHELD_MISSING_CORE_OUTPUT when verified-phase body (≥200 chars) existed | PASS | ok |
| 2. Zero candidate_generation_empty when verified-phase body passes validateSynthesisCandidate | PASS | ok |
| 3. Every published row's finalPublicAnswerSource is on the allowlist | FAIL | violating rows: #1=withhold_message, #7=provisional_baseline_fallback |
| 4. standardOutput_used is false on every row | PASS | ok |
| 5. Every withheld row carries a specific non-empty blocker code | FAIL | violating rows: #4=WITHHELD_OTHER |

## Summary

**Overall:** FAILURES PRESENT — see acceptance table

Rows: 10, published: 9, withheld: 1, rescue rung used: 0
