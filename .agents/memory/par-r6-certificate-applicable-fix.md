---
name: R6 certificateApplicable route-scoping (cross-phase referee)
description: Why R6 in cross-phase-contradiction-referee.ts must gate on lockedRouteFamily, and why the gate must be asymmetric (only exclude on explicit non-decision lock, not require explicit decision confirmation).
---

`certificateApplicable` for R6 (WITHHELD_CROSS_PHASE_CONTRADICTION) originally checked only
`decisionState` + `terminalState === "VALID_DECISION"`. Those two fields are stale leftovers: the
execution governor can lock a session to a non-decision family (e.g. personal_advisory_reflection)
after they were written, and nothing clears the DB-persisted values — only a local variable in
phase-controller.ts's finalizeSession gets reset. Result: real PAR/non-decision answers wrongly
required decision-only certificate fields and were withheld.

**Rule:** only exclude R6 applicability when `ai.lockedRouteFamily` is explicitly present AND
resolves (via `resolveCanonicalRouteAuthority`) to a non-decision family. If no `lockedRouteFamily`
signal exists at all, fall back unchanged to the original decisionState+terminalState predicate.

**Why:** requiring `canonicalRouteAuthority.isDecisionRoute === true` unconditionally (i.e.
positive decision confirmation) breaks legitimate decision-route sessions/tests that never write a
`lockedRouteFamily` at all and only signal "this is a decision" via `decisionState` itself
(confirmed against `tests/integration/cross-phase-referee.test.ts` Task #849/#1902/#835 scenarios).
The asymmetric (exclude-only-on-explicit-non-decision) version fixes the PAR bug without breaking
those.

**How to apply:** any future fix to a stale-decisionState-style gate in this file (or similar
"decisionState implies decision session" logic elsewhere) should use the same asymmetric pattern —
positive route confirmation is too strong a bar when many legitimate paths never populate
`lockedRouteFamily`.
