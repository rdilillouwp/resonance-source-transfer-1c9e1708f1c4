---
name: OR-widening precedence bugs in routeProfile/lockedRouteFamily checks
description: A second precedence-bug shape beyond bare routeProfile reads — `isX(routeProfile) || isX(lockedRouteFamily)` OR-widening lets a stale routeProfile override an authoritative lockedRouteFamily decision.
---

Beyond the already-known "bare `routeProfile` read with no `lockedRouteFamily` awareness" defect shape, there is a second, subtler shape: `isNonDecisionAdvisoryFamilyString(routeProfile) || isNonDecisionAdvisoryFamilyString(lockedRouteFamily)`. This looks safe (it checks both fields) but is still wrong — if `lockedRouteFamily` is a real decision family and `routeProfile` is a stale non-decision-looking value, the OR still returns `true`, silently granting non-decision-advisory treatment to a locked decision session.

**Why:** OR-widening was original design intent for exactly one case (fall back to `routeProfile` when `lockedRouteFamily` is absent/never locked), but implementing it as `A(x) || A(y)` instead of `A(precedence(y, x))` conflates "fallback when absent" with "override when present-but-disagreeing." The fix is to resolve precedence to a single value first (`resolveRouteProfilePrecedence` in `phase-classification.ts`: lockedRouteFamily wins if non-empty, else routeProfile), then classify once — never OR two independent classifications of the two raw fields.

**How to apply:** When auditing routeProfile/lockedRouteFamily precedence sites, grep for `(routeProfile)` and `(lockedRouteFamily)` used as separate arguments to the *same* predicate joined by `||`, not just bare unguarded `routeProfile` reads — the scanner's regex-based guard detection can be blind to this shape since both identifiers are technically present in the line.

**Task #2511 canonical fix:** All three PAR-check sites in phase-controller.ts now use `resolveCanonicalRouteAuthority({lockedRouteFamily, isDecisionSession, routeProfile, executionPlan}).isPersonalAdvisory` (sites 1-2) or `.effectiveFamily` (site 3). The `??` 2-tier pattern is no longer sufficient — use the full 4-tier canonical resolver so executionPlan and domainFamily are respected. Answer-discard-sites.json and route-profile-reviewed-exceptions.json entries in phase-controller.ts shift by +9 (lines 1681–2343), +17 (2346–2756), or +19 (≥2766) after these three block edits.
