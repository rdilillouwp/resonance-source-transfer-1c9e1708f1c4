---
name: Compositional routing is a redesign, not a surgical refactor
description: Why restoring multi-domain reasoning in RESONANCE requires shadow-mode + redesign, not phase-activation tweaks
---

# Exclusive routing is end-to-end; compositional reasoning is a redesign

RESONANCE has **no multi-label activation anywhere**. Every classifier emits exactly
one label (regex `classifyRouteFamily`, regex `classifyDomainRoute`, `classifyRouteFamilyWithLLM`),
the winner is sealed into a single immutable `lockedRouteFamily`, and three stages
hard-block other families' phases (governor detect, governor adapt, dispatch).

**Why a surgical "just stop hard-blocking phases" refactor is wrong:**
- `phase_15` and `phase_15b` both write the same shared keys (`decision.execution`,
  `decision.governing`) — running both = conflicting terminal-state writes.
- Each family has a *different* `requiredOutputContract` + `qualityGateProfile`; there
  is no compositional contract, and the synthesizer dispatches to exactly one builder.
  Quality gates are route-global.
- Contamination is **certification-coupled**: cross-family phase markers (Referee R4)
  force withhold; non-decision-advisory contamination forces certified→degraded. Every
  compositional session would degrade/withhold unless contamination is re-homed to
  synthesis/validation time.
- PAR delivery gates are route-global (keyed on `lockedRouteFamily===PAR`), not
  layer-local — they would mis-fire if PAR became one active layer.

**Why suppression magnitude is unmeasurable today:** offline classification of the 15
competitive fixtures shows all are below the LLM threshold, 5/15 fall back to PAR, the
domain classifier abstains on 7/15, and only ~2/15 surface a (weak) hard-blocked
secondary domain. The instrument that picks the route cannot surface the secondary
layers needed to measure suppression. Dominant measurable failure is **misroute**, not
suppression; synthesis flattening is second.

**Decision (carry forward):** restoring compositional reasoning = SHADOW-MODE
instrumentation FIRST (reuse existing per-family scores, log would-be-activated layers,
no behavior change), THEN routing-model redesign. Do **not** validate a compositional
fix with the same exclusive benchmark instrument that caused the drift — ethics
`contaminationSeverity: "critical"` implies the rubric rewards single-domain focus, so
compositional outputs are non-comparable to historical single-route baselines.

**Why:** Task #2205 spike, gated by a 9-condition guardrail; 6 conditions fail on the
current code, so a surgical refactor is prohibited.
