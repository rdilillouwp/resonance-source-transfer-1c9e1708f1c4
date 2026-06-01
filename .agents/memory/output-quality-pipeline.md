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
and verify the default in the export statement in execution-governor.ts.

## R6 certificate field projection — extended fallback chains
`projectCertificateRequiredFields` in `certificate-required-fields.ts` maps DecisionState
to the R6 per-field map. The canonical fallback chains are:
- `primary_risk`: primaryRisk → lockedDominantConstraint.failureConsequence → monitoring.alertConditions[0]
- `reversal_condition`: stability.reversalThreshold → pressure.criticalFailureMode → pressure.breakpoint → monitoring.nextCheckpoint → execution.checkpoint
- `why`: dominantConstraint → why
- `next_action`: execution.doThisNow → execution.doThisNext → execution.criticalActions[0]
- `confidence`: stability.confidenceScore (0-100 scale normalized to [0,1]) → stabilityVerdictToScore (stable→80, conditional→50, unstable→25) → pressure.resilienceScore

**Why:** Sessions where LLM populates DecisionState but leaves primaryRisk/reversal/confidence
null still have structural information in adjacent fields. The extended chains recover those
sessions from advisory→certified without loosening R6 validators.

**How to apply:** When adding a new R6 field, follow the same fallback pattern — canonical
field first, then semantic equivalents, never default to a hardcoded value.

## Confidence fallback: stabilityVerdict-to-score mapping
`stabilityVerdictToScore` (private to certificate-required-fields.ts) maps:
- "stable" → 80  (mirrors confidenceLabelToScore "High" tier = 85)
- "conditional" → 50  (mirrors "Medium" = 55)
- "unstable" → 25  (mirrors "Low" = 25)
Returns null for unrecognized/null verdicts so the fallback chain can continue.

**Why:** The stability verdict is the semantic confidence tier. Using it as a proxy for
numeric confidence is semantically coherent. The mapping aligns with the existing
`confidenceLabelToScore` function to keep tier semantics consistent.

## Test convention for confidence omission
Tests asserting confidence is OMITTED must null out the entire fallback chain:
`stabilityVerdict: null` AND `resilienceScore: null` in addition to `confidenceScore: null`.
The base test fixture has `stabilityVerdict: "stable"` and `resilienceScore: 0.7`, so a
test that only nulls `confidenceScore` will now get confidence from the verdict fallback.

## V2 advisory/certified artifact_document fallback
`buildArtifactDocumentForSession` in `output/artifact-for-session.ts`:
When V2 terminalOutcome is present but finalAnswer is null AND publication state is
"advisory" or "certified", fall back to session.synthesizedOutput only when it is
substantive (>= 200 chars after trim).
**Do NOT** fall back when publication state is "withheld" — that is an intentional
V2-authoritative withhold.
**Do NOT** fall back when synthesizedOutput is short (< 200 chars) — such content is
low-signal and not a reliable artifact source.

**Why:** Some sessions had null V2 finalAnswer at finalization time (data gap, not
intentional withhold) causing artifact_document to remain permanently null. The fallback
fills the gap while preserving withheld semantics and guarding against low-signal content.

## Historical null artifact_documents
~2,985 existing completed sessions (certified/advisory) have null artifact_document.
The Bug-B fix prevents future occurrences. A backfill script is needed to retroactively
populate artifact_document for historical sessions.
