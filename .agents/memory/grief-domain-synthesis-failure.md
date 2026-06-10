---
name: Grief-domain synthesis failure
description: grief/non-decision advisory prompts were producing canned withhold envelopes; FIXED by non-decision advisory recovery rung
---

## Rule
Grief/support/emotional prompts on the `personal_advisory_reflection` route that are
answerable but not decision-shaped fall through to canned withhold via the dead zone:
`tryAdvisoryRecovery → detectDecisionShape(null) → NO_DECISION_OBJECT → withhold`.

**FIXED** (June 2026): `tryNonDecisionPersonalAdvisoryRecovery` rung added to
`final-answer-resolver.ts`. Fires at both the hard-gate path and end-of-resolver
interceptor when `recovery.establishedStrictCode === "NO_DECISION_OBJECT"` AND
`routeProfile === "personal_advisory_reflection"`.

## Why
`recoverDecisionUnderUncertainty` requires a detected decision shape. Purely reflective
prompts ("Am I grieving wrong?", "Why can't I let go?") have no `if/then`/`should I`
decision structure — `detectDecisionShape` returns null → `NO_DECISION_OBJECT` → the
resolver had no path other than withhold. The new rung closes the dead zone without
modifying any existing function.

## How to apply
- Affected fixtures: grief-01, grief-02, grief-03, biz-02 (on personal_advisory route)
- Body builder: `buildNonDecisionPersonalAdvisoryBody()` — exported pure function
- Eligibility guard blocks: `safetyBlocked`, `structurallyIncoherent`,
  `subjectMissingBeyondRecovery`, any `strictWithholdReasonCode`
- Delivered as `advisory_recovery` source (advisory, never certified)
- If grief/advisory prompts fail again, check that `routeProfile` is correctly set to
  `"personal_advisory_reflection"` — the rung is gated strictly on that value
