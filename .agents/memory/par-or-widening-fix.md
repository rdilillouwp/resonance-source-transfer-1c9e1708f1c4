---
name: PAR route detection — use precedence, not OR
description: Computing _isParRoute* via `lockedRouteFamily === "PAR" || routeProfile === "PAR"` widens incorrectly when lockedRouteFamily is set to a non-PAR value.
---

## Rule
When computing whether a session is a PAR (personal_advisory_reflection) route for phase-gate or capacity-exhaustion purposes, use precedence logic (lockedRouteFamily if set, else routeProfile), NOT an OR of both. The OR form incorrectly returns true when `lockedRouteFamily = "decision_ethics_tradeoff"` but `routeProfile = "personal_advisory_reflection"` (stale), activating PAR-specific gate bypasses on a decision session.

**Pattern:**
```typescript
// WRONG — OR-widening
const _isParRoute = lockedRouteFamily === "personal_advisory_reflection"
  || routeProfile === "personal_advisory_reflection";

// CORRECT — precedence
const _effectiveRoute = lockedRouteFamily ?? routeProfile;
const _isParRoute = _effectiveRoute === "personal_advisory_reflection";
```

**Why:** `lockedRouteFamily` is the authoritative post-classification route; `routeProfile` is the initial pre-classification profile. Once locked, `lockedRouteFamily` supersedes `routeProfile`. Using OR treats both as equal authority, allowing a stale `routeProfile` to trigger PAR-specific behavior on a classified decision session.

**How to apply:** Any new `_isParRoute*` computation must use the precedence pattern. Sites in phase-controller.ts were fixed — search for similar patterns in any new phase gate logic.
