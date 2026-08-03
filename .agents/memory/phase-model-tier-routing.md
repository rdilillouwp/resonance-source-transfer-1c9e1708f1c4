---
name: Per-phase model tier routing
description: Architecture and invariants for the PHASE_MODEL_TIER_ROUTING_V1 pilot that routes lightweight phases to cheaper models.
---

# Per-phase model tier routing

## The rule
Phases in `LIGHTWEIGHT_PHASE_IDS` (phase_7, phase_8, phase_12) use
`OPENAI_MINI_MODEL` (OpenAI) or `ANTHROPIC_BUDGET_FAILOVER_MODEL` (Anthropic)
when `PHASE_MODEL_TIER_ROUTING_V1=1`. All other phases and providers are
unaffected. The flag defaults OFF — a benchmark comparison gate is required
before production enablement.

## Key files
- `server/lib/runtime/phase-classification.ts` — `LIGHTWEIGHT_PHASE_IDS` set + `getPhaseModelTier()` exported
- `server/lib/runtime/feature-flags.ts` — `isPhaseModelTierRoutingEnabled()` reads `PHASE_MODEL_TIER_ROUTING_V1`
- `server/lib/runtime/phase-controller.ts` — `resolvePhaseLightweightModel()` (module-private helper) applied at the main ctx construction site; NOT applied to referee re-runs (those are repair paths where reasoning depth matters)

## Exclusions enforced by resolvePhaseLightweightModel
1. Flag OFF → return baseModel unchanged
2. `governorTier === "HIGH"` with reasoning escalation active → return baseModel unchanged (o3 takes precedence)
3. Phase not in `LIGHTWEIGHT_PHASE_IDS` → return baseModel unchanged
4. Gemini provider → return baseModel unchanged (already uses Flash)
5. BYOK with non-OpenAI/non-Anthropic key → return baseModel unchanged

## Pilot phase rationale
phase_7 (Perspective), phase_8 (Adjacency), phase_12 (Reversal Sharpening) are
`OPTIONAL_ENHANCEMENT_PHASE` — structural annotations with no downstream
synthesis dependency on full-model reasoning depth. They are the lowest-risk
candidates for a lightweight model pilot.

**Why:** Benchmark confirmation needed before expanding the allowlist. Wrong
model for a certification-path phase would degrade output quality silently.
