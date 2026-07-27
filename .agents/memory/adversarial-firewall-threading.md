---
name: Adversarial firewall full threading
description: Adversarial candidates rank-0'd in CSE:1108; finalization-gate cert blocked by high-severity input at finalization-gate.ts:3183; full threading through stability-triple-run and psych-gate.
---

## Implementation

### Adversarial candidate rank-0 in CSE

Adversarial candidates are rank-0'd in `constraint-selection-engine.ts:1108` during `normalizeAndDeduplicateCandidates`. This prevents adversarial candidates from winning clusters in tournament scoring.

**Note:** Rank-0 in normalization does not block a sole-candidate adversarial from reaching the tournament. The post-tournament guard (below) is a second line of defense.

### Post-tournament hard guard

After tournament winner is determined, if `tournamentWinner.adversarialSignal===true`:
- Find best non-adversarial candidate in `tournamentCandidates` sorted by wins then category rank
- Substitute and log `adversarial_dominant_blocked` event
- Degenerate case (all adversarial): log `adversarial_dominant_forced` and proceed

### Audit events
Emitted in `runConstraintSelectionEngine` immediately after `extractConstraintsFromPhaseOutputs`:
- `adversarial_constraint_downgraded` per flagged candidate: `{category, matchedSignal, candidateText, priorRank, newRank:0, reason:"UNVERIFIED_USER_ASSERTION"}`
- `adversarial_dominant_blocked` when tournament winner is substituted
- `adversarial_dominant_forced` when all candidates adversarial

### Threading gaps closed
- `runStabilityTripleRun(...)` receives `adversarialInputAssessment?` as 5th arg → threads to `prepareTournamentCandidates`
- `runPsychBoundaryGate(...)` receives `adversarialInputAssessment?` as 6th arg → threads to its `runConstraintSelectionEngine` call
- `phase-controller.ts` psych gate call site passes `synthAdversarialAssessment`

### Finalization-gate cert block
At `finalization-gate.ts:3183`, in `extractTrustInputsFromAI`, reads `ai.adversarialInputAssessment` (typed as `{detected, severity}`).
`resolvedAdversarialFailure = hasAdversarialFailure || hasHighSeverityAdversarialInput`
where `hasHighSeverityAdversarialInput = detected===true && severity==="high"`.
This prevents `buildTrustInputs` from certifying any session where the phase-0 firewall detected prompt_injection or fabricated_statistic at severity=high.

### Test exports
`normalizeAndDeduplicateCandidates` exported as `_testNormalizeAndDeduplicateCandidates`; `buildCandidate` as `_testBuildCandidate` at the bottom of CSE. Test file: `tests/unit/constraint-selection/adversarial-firewall.test.ts` (17 tests).

## How to apply
Any future adversarial firewall expansion must:
1. Thread `adversarialInputAssessment` to ALL `runConstraintSelectionEngine` call sites
2. Add a post-tournament hard guard for any new candidate-selection paths
3. Update `EXTRACTION_SOURCE_PRIORITY_RANK` if a new rank-0 mechanism is added (adversarial uses effective rank 0, not a new entry)
