---
name: Canonical Route Authority Resolver
description: resolveCanonicalRouteAuthority in phase-classification.ts — single authority for all post-lock enforcement; fixes PAR stale-flag hardlock
---

## The Rule

`resolveCanonicalRouteAuthority` in `phase-classification.ts` is the single source of truth for route authority at all post-lock enforcement sites. It must be used instead of reading `ai.isDecisionSession` directly at any enforcement gate.

**Authority order:**
1. `lockedRouteFamily` (post-governor, definitive) — supersedes all other signals
2. `isDecisionSession` flag (pre-governor, may be stale) — fallback when locked family is absent

**Conflict rule:** When `lockedRouteFamily` is a non-decision family but `isDecisionSession=true`, the stale flag is overridden and a WARN is emitted.

**Why:** `isDecisionSession` is written at DRA classification time BEFORE the execution governor runs. When the governor re-routes to a non-decision family (e.g. `personal_advisory_reflection`), the flag becomes stale. All 9 post-lock enforcement sites were reading the stale flag, causing PAR sessions to run the full decision pipeline, fail delivery (no `publicDecisionOutput`), and publish via rescue instead of normal delivery.

## Decision family detection

Known decision families: `strategic_decision`, `personal_decision`, `decision_ethics_tradeoff`.
Heuristic fallback: `family.includes("decision")` — so future families with "decision" in the name are automatically correct.
Non-decision families (e.g. `personal_advisory_reflection`, `general`, `relational_emotional`, `career_reflective`) → `isDecisionRoute=false`.

## The 9 patched sites

All in `phase-controller.ts` except the last:
1. `synthIsDecisionSession` — synthesis entry, controls decision state pipeline
2. `isDecisionForAdes` — ADES enforcement trigger
3. `deliveryIsDecision` — delivery gate decision-structure check (primary hardlock cause)
4. `isDecisionForPreGate` — pre-publication evidence alignment gate
5. `isDecisionSessionForEvidence` — post-delivery evidence alignment gate
6. `isDecisionSession` (cert) — decision certificate generation gate
7. `tcIsDecisionSession` — terminal convergence bypass
8. `pdIsDecision` — progressive decision-state merge per phase
9. `isDecisionSession` in `finalization-gate.ts:3190` — deliverable output check

## Tests

`tests/unit/resolve-canonical-route-authority.test.ts` — 20 tests covering all cases.

**How to apply:** Any new enforcement gate that branches on session type must call `resolveCanonicalRouteAuthority` — never `ai.isDecisionSession === true` directly.
