---
name: Capability-vs-route conflation (phase deletion)
description: How RESONANCE route families delete reasoning capabilities — the dual exclusion systems, the inert category gate, and where the real teeth are.
---

# Capability-vs-route conflation

RESONANCE's real "reasoning capability" layer is the `phaseFamily` tag on each phase in
`protocol/generated/protocol.phases.json`. There are 7: `decision`, `psychological`
(psych_1..10), `symbolic_interpretation` (phase_12,15b,16), `content_object`
(phase_8,10,11,14,15), `packaging` (phase_17..22), `literal_observation` (phase_7),
`media_analysis` (phase_13). Route families were given authority to DELETE these per route.

## There are TWO separate ROUTE_FAMILIES objects with different vocabularies
1. `route-families.ts` `ROUTE_FAMILIES` — excludes by CATEGORY name
   (`hardExcludedPhaseCategories`: symbolic_interpretation, media_analysis, content_object,
   packaging + 7 vestigial commerce categories). Classifier = `classifyRouteFamily`.
2. `deep-shield.ts` local `ROUTE_FAMILIES` — excludes by PHASE ID (`hardExcludedPhaseIds`),
   exported as `DOMAIN_HARD_EXCLUSIONS`. Classifier = `classifyDomainRoute`.

**Only DOMAIN_HARD_EXCLUSIONS (deep-shield, phase-ID based) has real execution teeth.**
Consumed at `phase-controller.ts` dispatch (~10666) + result-time (~12164),
`finalization-gate.ts` (~3028), `execution-governor.ts` (~43).

## The route-families CATEGORY gate is INERT at dispatch (vocabulary mismatch)
At `phase-controller.ts:~10656` the category check calls
`getPhaseClassification(currentPhase.id)` and passes the result to
`isHardExcludedPhaseCategory(...)`. But `getPhaseClassification` (`phase-classification.ts:193`)
returns the ENFORCEMENT TIER (`REQUIRED_ENFORCEMENT_PHASE` / `OPTIONAL_ENHANCEMENT_PHASE`),
NOT the `phaseFamily`. `isHardExcludedPhaseCategory` compares against category names, so it
ALWAYS returns false. The richest capability-aware exclusion vocabulary therefore does nothing
at execution; it survives only as post-hoc `checkRouteContamination` reporting + contract/quality-gate selection.

**Why this matters:** don't assume `hardExcludedPhaseCategories` is what's deleting phases at
runtime — trace `DOMAIN_HARD_EXCLUSIONS` (phase IDs) instead. If you ever "fix" the category gate
by feeding it phaseFamily, you will SILENTLY ACTIVATE a second deletion layer on top of the
phase-ID one — verify intended behavior first.

## Psychology is the clearest trapped capability
- Hard-blocked for the ethics route via `ethics-phase-graph.ts` `isLegacyPhaseBlockedForEthics`
  (`/^psych_/`, ethics family only). psych_* phases are NOT in any DOMAIN_HARD_EXCLUSIONS list.
- For other non-PAR routes psychology is gated at route-profile selection + the synthesis layer,
  not by hard exclusion.
- `final-answer-synthesizer.ts:3982` ("Task #2048 — universal psych-hypothesis injection for
  non-PAR routes") re-injects psych context for non-PAR — but PARTIAL: gated by
  `detectPersonalStakes` AND requires a pre-existing `psychHypothesisContext` (cross-session
  per-account store). New accounts on non-PAR routes get no psychology. It restores memory TEXT,
  not in-session psych phase execution. It is the ONLY true capability-reinjection patch in the runtime.

## Contrast: the architecture already does cross-cutting axes correctly
`classifyComplexity` (route-detection.ts:281, ComplexityTier) and `routeCognitiveIntensity`
(cognitive-router.ts:114) are ADDITIVE, composable, non-destructive axes (budget/metadata) that
compose with any route and never delete each other. Domain reasoning was just never modeled this
way — it was modeled as a subtractive exclusive execution authority. This is the proof the
conflation is drift, not necessity.

**How to apply:** any fix should make routes WEIGHT/PRIORITIZE capabilities, not DELETE them
(mirror the cognitive-intensity axis). Route-pair "reinject capability X into route Y" patches
(the #2048 pattern) do NOT converge: ~4-5 capabilities × 5 routes, each patch growing accretion.
Full audit: `.local/reports/2207-capability-deletion-matrix.md`.
