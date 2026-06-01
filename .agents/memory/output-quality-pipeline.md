---
name: Output quality pipeline — governor ceiling, R6 certificate fields, artifact fallback
description: Key thresholds and fallback rules governing the advisory→certified promotion path
---

## Governor LOW ceiling
`DEFAULT_TIER_THRESHOLDS.lowCeiling` in `execution-governor.ts` must be **0.08**, not 0.25.
With 0.25 as the ceiling, composite scores 0.105–0.165 land in LOW tier and bypass the
deterministic cognition layer entirely — causing ~29% of sessions to skip cognitive processing.

**Why:** The GOVERNOR_LOW_CEILING env var overrides this, so a future change to the default
propagates immediately. Always verify the env var is not set in production before changing
the default.

**How to apply:** If sessions show unexpected LOW-tier bypass, grep for GOVERNOR_LOW_CEILING
and verify the default in the export statement at line ~104 of execution-governor.ts.

## R6 certificate field projection — extended fallback chains
`projectCertificateRequiredFields` in `certificate-required-fields.ts` maps DecisionState
→ R6 per-field map. The canonical chains:
- `primary_risk`: primaryRisk → lockedDominantConstraint.failureConsequence → monitoring.alertConditions[0]
- `reversal_condition`: stability.reversalThreshold → pressure.criticalFailureMode → pressure.breakpoint → monitoring.nextCheckpoint → execution.checkpoint
- `why`: dominantConstraint → why
- `next_action`: execution.doThisNow → execution.doThisNext → execution.criticalActions[0]
- `confidence`: stability.confidenceScore (normalized to [0,1]; strict — omit if null)

**Why:** Sessions where LLM populates DecisionState but leaves primaryRisk/reversal null
still have structural information in adjacent fields. The extended chain recovers those
sessions from advisory→certified without loosening R6 validators.

## V2 advisory/certified artifact_document fallback
`buildArtifactDocumentForSession` in `output/artifact-for-session.ts`:
When V2 terminalOutcome is present but finalAnswer is null AND publication state is
"advisory" or "certified", fall back to session.synthesizedOutput (≥ 200 chars).
**Do NOT** fall back when publication state is "withheld" — that is an intentional
V2-authoritative withhold.

**Why:** Some sessions had null V2 finalAnswer at finalization time (data gap, not
intentional withhold) causing artifact_document to remain permanently null. The fallback
fills the gap while preserving withheld semantics.

## Historical null artifact_documents
~2,985 existing completed sessions (certified/advisory) have null artifact_document.
The Bug-B fix prevents future occurrences. A backfill script is needed to retroactively
populate artifact_document for historical sessions (Task #1782).
