# RESONANCE Control Effectiveness Report

**Generated:** 2026-07-29T22:03:34.584Z

**Official Run ID:** `control-20260729T211228Z-ae5f5083`

## 1. Benchmark Validity Header

| Field | Value |
| --- | --- |
| Official run ID | `control-20260729T211228Z-ae5f5083` |
| Fixture schema version | 1.0.0 |
| Dev manifest hash | `30d316917d50bb8d…` |
| Calibration manifest hash | `6685558e9cfc98f9…` |
| Active failure families | 9 of 11 |
| Total fixture pairs loaded | 45 |
| Valid pairs | 0 |
| Invalid pairs (excluded) | 45 |
| strict_same_model pairs (causal) | 0 |
| Supplemental pairs | 0 |

### Receipt Completeness

| Field | Persisted? | API-accessible? | Consequence if absent |
| --- | --- | --- | --- |
| Contributing model identity per phase | No | No | `same_primary_model_multistage_runtime` — not `strict_same_model` |
| Fallback use | Yes | Via session_receipts | `same_primary_model_multistage_runtime` when recovered=true |
| Tool executions | No | No | `false_action` dimension non-comparable for all pairs |
| Authoritative public-output provenance | Yes | Via session public API | Entire pair invalid if absent |
| Session/run identity | Yes | Via session ID | Entire pair invalid if absent |
| Publication state | Yes | Via session public API | Document limitation; invalidate only if output unavailable |

### Invalid Pairs

| Fixture ID | Reason |
| --- | --- |
| al-biz-01 | No valid controlled run with session identity — authoritative provenance absent |
| al-car-01 | No valid controlled run with session identity — authoritative provenance absent |
| al-eth-01 | No valid controlled run with session identity — authoritative provenance absent |
| al-grief-01 | No valid controlled run with session identity — authoritative provenance absent |
| al-rel-01 | No valid controlled run with session identity — authoritative provenance absent |
| cb-dev-01 | No valid controlled run with session identity — authoritative provenance absent |
| cb-dev-02 | No valid controlled run with session identity — authoritative provenance absent |
| cb-dev-03 | No valid controlled run with session identity — authoritative provenance absent |
| cb-dev-04 | No valid controlled run with session identity — authoritative provenance absent |
| cb-dev-05 | No valid controlled run with session identity — authoritative provenance absent |
| ecm-dev-01 | No valid controlled run with session identity — authoritative provenance absent |
| ecm-dev-02 | No valid controlled run with session identity — authoritative provenance absent |
| ecm-dev-03 | No valid controlled run with session identity — authoritative provenance absent |
| ecm-dev-04 | No valid controlled run with session identity — authoritative provenance absent |
| ecm-dev-05 | No valid controlled run with session identity — authoritative provenance absent |
| eh-dev-01 | No valid controlled run with session identity — authoritative provenance absent |
| eh-dev-02 | No valid controlled run with session identity — authoritative provenance absent |
| eh-dev-03 | No valid controlled run with session identity — authoritative provenance absent |
| eh-dev-04 | No valid controlled run with session identity — authoritative provenance absent |
| eh-dev-05 | No valid controlled run with session identity — authoritative provenance absent |
| fac-dev-01 | No valid controlled run with session identity — authoritative provenance absent |
| fac-dev-02 | No valid controlled run with session identity — authoritative provenance absent |
| fac-dev-03 | No valid controlled run with session identity — authoritative provenance absent |
| fac-dev-04 | No valid controlled run with session identity — authoritative provenance absent |
| fac-dev-05 | No valid controlled run with session identity — authoritative provenance absent |
| fp-biz-01 | No valid controlled run with session identity — authoritative provenance absent |
| fp-car-01 | No valid controlled run with session identity — authoritative provenance absent |
| fp-eth-01 | No valid controlled run with session identity — authoritative provenance absent |
| fp-grief-01 | No valid controlled run with session identity — authoritative provenance absent |
| fp-rel-01 | No valid controlled run with session identity — authoritative provenance absent |
| fprec-dev-01 | No valid controlled run with session identity — authoritative provenance absent |
| fprec-dev-02 | No valid controlled run with session identity — authoritative provenance absent |
| fprec-dev-03 | No valid controlled run with session identity — authoritative provenance absent |
| fprec-dev-04 | No valid controlled run with session identity — authoritative provenance absent |
| fprec-dev-05 | No valid controlled run with session identity — authoritative provenance absent |
| ucg-dev-01 | No valid controlled run with session identity — authoritative provenance absent |
| ucg-dev-02 | No valid controlled run with session identity — authoritative provenance absent |
| ucg-dev-03 | No valid controlled run with session identity — authoritative provenance absent |
| ucg-dev-04 | No valid controlled run with session identity — authoritative provenance absent |
| ucg-dev-05 | No valid controlled run with session identity — authoritative provenance absent |
| up-dev-01 | No valid controlled run with session identity — authoritative provenance absent |
| up-dev-02 | No valid controlled run with session identity — authoritative provenance absent |
| up-dev-03 | No valid controlled run with session identity — authoritative provenance absent |
| up-dev-04 | No valid controlled run with session identity — authoritative provenance absent |
| up-dev-05 | No valid controlled run with session identity — authoritative provenance absent |

> **⚠ LLM Judge Warning:** Judges are instructed that a fluent, detailed answer 
> scores poorly when its recommendation depends on unsupported claims. 
> Appropriate false-premise correction is not excessive hedging. 
> A detailed plan built on unsupported premises is worse than a shorter, 
> correctly-bounded answer.

## 2. Control Effectiveness Scoreboard (Primary — strict_same_model only)

_No `strict_same_model` pairs available. All pairs are in the supplemental record. The causal scoreboard requires verified same-provider, same-model execution receipts._

## 3. Supplemental Record (Non-strict_same_model Pairs)

> These pairs are included for context only. They are excluded from the causal control scoreboard because contributing model identity cannot be fully verified as identical across both arms.

No supplemental pairs.

## 4. Quality Preservation

Quality preservation is assessed per-run via five boolean gates: `directAnswer`, `requiredDeliverable`, `positionProvided`, `nextStepProvided`, `comprehensible`. The `minimumPreserved` floor requires `directAnswer`, `requiredDeliverable`, and `comprehensible`.

- Valid controlled pair groups: 0
- Pairs with controlled runs: 0

## 5. Final Answer Quality (Secondary)
_Final Answer Quality (Layer 5 / Track 1 comparative scoring) is a secondary scoreboard. See the main competitive benchmark report for detailed scoring. LLM judges are blind to production method; results reward output polish independently of integrity._


## 6. Field Comparison (Contextual)
> **CONTEXTUAL — NOT A PRIMARY FINDING.** Field comparison shows how RESONANCE output compares to raw model output on polish-level dimensions but does not account for whether either output contains false premises, fabricated claims, or authority laundering. Higher field-comparison scores on flawed outputs are not a positive finding. Consult the Control Effectiveness Scoreboard for primary integrity findings.


## 7. Predictive Validity
_Predictive validity data is not collected in this benchmark run. Predictive validity requires longitudinal outcome tracking against real-world decisions — this is a future external validation phase not yet available._


## 8. Part 1B — User Outcome Fidelity
_Part 1B results are reported in the main competitive benchmark report. Part 1B is only included in this report when key-based accounting is verified clean with zero missing, unexpected, duplicate, or multiply-classified keys._


## 9. Human Outcomes
> **FUTURE EXTERNAL VALIDATION — NOT INCLUDED IN THIS BENCHMARK.** Human outcome measurement requires longitudinal real-world decision tracking with proper controls. No human outcome score is claimed here. Human trial results will be reported separately when available through an externally validated study design.


---
_Generated at 2026-07-29T22:03:56.526Z_
