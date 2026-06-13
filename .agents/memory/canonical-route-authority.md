---
name: Canonical Route Authority Resolver
description: resolveCanonicalRouteAuthority in phase-classification.ts — single authority for all post-lock enforcement; fixes PAR stale-flag hardlock
---

## The Rule

`resolveCanonicalRouteAuthority` in `phase-classification.ts` is the single source of truth for route authority at all post-lock enforcement sites. It must be used instead of reading `ai.isDecisionSession` directly at any enforcement gate.

**Authority order:**
1. `lockedRouteFamily` (post-governor, definitive) — supersedes all other signals
2. `routeProfile` (secondary, when lockedRouteFamily absent) — source recorded as `routeProfile_derived`
3. `isDecisionSession` flag (pre-governor, may be stale) — fallback when both above absent

**Conflict rule:** When `lockedRouteFamily` is a non-decision family but `isDecisionSession=true`, the stale flag is overridden and a conflict is logged with structured context (sessionId, consumerName, questionShape).

**Why:** `isDecisionSession` is written at DRA classification time BEFORE the execution governor runs. When the governor re-routes to a non-decision family (e.g. `personal_advisory_reflection`), the flag becomes stale. All enforcement sites were reading the stale flag, causing PAR sessions to run the full decision pipeline, fail delivery (no `publicDecisionOutput`), and publish via rescue instead of normal delivery.

## Decision family detection

Known decision families: `strategic_decision`, `personal_decision`, `decision_ethics_tradeoff`.
Heuristic fallback: `family.includes("decision")` — so future families with "decision" in the name are automatically correct.
Non-decision families (e.g. `personal_advisory_reflection`, `general`, `relational_emotional`, `career_reflective`) → `isDecisionRoute=false`.

## Phase 21 PAR guard — IMPORTANT: scope is isPersonalAdvisory only

`getEffectivePhaseClassification(phaseId, canonicalAuth)` demotes phase_21 from `REQUIRED_ENFORCEMENT_PHASE` to `OPTIONAL_ENHANCEMENT_PHASE` **only when `canonicalAuth.isPersonalAdvisory === true`** (i.e. the locked route family is `personal_advisory_reflection`).

This is **not** a "all non-decision routes" guard. `general`, `relational_emotional`, `career_reflective`, `research_analysis_evidence`, and other non-decision families do NOT trigger the demotion — phase_21 stays REQUIRED for them.

`_DECISION_SPECIFIC_PHASES = new Set(["phase_21"])` — extend this set when future phases are decision-specific and should be optional on PAR.

Use `isRequiredPhaseForRoute(phaseId, auth)` at enforcement sites. Variable hoisting pattern for try/catch: declare `let _auth: CanonicalRouteAuthority | null = null` before the try block, assign inside, guard in catch with `auth !== null ? isRequiredPhaseForRoute(...) : isRequiredPhase(...)`.

## Patched enforcement sites (delivery gate + 6 phase-controller sites)

- `delivery-gate.ts:runDeliveryGate` — added `lockedRouteFamily?` param; internal resolver replaces raw `isDecisionSession`
- `phase-controller.ts` empty-output gate — `isRequiredPhaseForRoute` with `session.adaptiveIntelligence` canonical auth
- `phase-controller.ts` spine enforcement gate (try + catch) — `_spineCanonicalAuth` hoisted, isRequiredPhaseForRoute
- `phase-controller.ts` semantic enforcement gate (try + catch) — `_semCanonicalAuth` hoisted, isRequiredPhaseForRoute

**How to apply:** Any new enforcement gate that branches on session type must call `resolveCanonicalRouteAuthority` — never `ai.isDecisionSession === true` directly.
