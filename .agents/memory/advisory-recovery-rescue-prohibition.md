---
name: Advisory Recovery Rescue-Prohibition Pattern
description: Advisory recovery template can silently overwrite a prior substantive synthesis in the DB; every new advisory-recovery write path needs a rescue-prohibition guard.
---

# Advisory Recovery Rescue-Prohibition Pattern

**Rule:** Before any `storage.updateSessionSynthesizedOutput` call in an advisory-recovery path (e.g., `recoverDecisionUnderUncertainty`), check whether the DB already holds a substantive prior synthesis. If it does, preserve it instead of writing the advisory template.

**How to apply:**
- Read `preFinalizeSession?.synthesizedOutput` (or equivalent pre-finalize session snapshot).
- A body is "substantive prior" when: `trim().length >= 800 AND !isCannedNoUsableAnswerEnvelope(body) AND !body.includes(ADVISORY_SENTINEL)`.
- The same guard must be applied at all `buildAnswerabilityFallbackAdvisory` call sites in the resolver.
- Emit an audit event when the guard fires so it's observable in logs.

**Why:** car-01 (session 33095): PAR route → psych phase cascade-BLOCKED → phase gate at 54.2% → `recoverDecisionUnderUncertainty({synthesizedOutput: null})` → advisory sentinel body persisted to DB → resolver published the sentinel template as final answer. The real synthesis body from earlier phases was lost.

**Guard exports (Task #2389):**
- `_hasPriorSubstantiveSynthesis` in `resolve-terminal-outcome.ts`
- `_PRIOR_SYNTH_FLOOR_2389 = 800` 
- `_ADVISORY_RECOVERY_SENTINEL_2389`
