---
name: Psychology shadow-relevance audit event
description: A per-session audit_logs event exists to measure how often psychology is materially relevant but suppressed by the exclusive route lock, without any live routing change.
---

Every session created via `/api/public/run` now emits a fire-and-forget
`psych_shadow_relevance` row to `audit_logs`, computed by reusing the
existing, unmodified `computeActiveCapabilitySet` (route-families.ts) against
the sealed `lockedRouteFamily`. It records `shadowRelevant`, `shadowScore`,
`matchedSignalCount` (count only, never raw signal text), `lockedRouteFamily`,
`psychIsLockedPrimary`, `psychPhasesActuallyExecuted` (checks the separate
live `needsPsych`/`psych_*` phase-ID path), and `suppressedByExclusiveLock`.

**Why:** #2205's compositional-routing spike found the exclusive route lock
can silently discard a materially-relevant psychology signal when a different
family wins classification, but a live fix was ruled unsafe without first
measuring real frequency (6 of 9 surgical-refactor guardrails failed). This
event is the safe first step — log-only, zero live-behavior change — so a
future routing change can be sized from real telemetry instead of guesswork.

**How to apply:** Query `audit_logs WHERE action = 'psych_shadow_relevance'`
for real suppression-frequency data before attempting any live fix to
cross-family psychology routing. An initial 15-fixture offline sample (not
live traffic) showed suppression in ~1/15 cases — small but real; do not
generalize this to production volume without pulling the live rows.
