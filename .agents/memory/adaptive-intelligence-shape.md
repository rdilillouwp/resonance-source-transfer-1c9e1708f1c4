---
name: AdaptiveIntelligenceShape
description: The typed interface for the adaptive_intelligence JSONB column; covers field inventory, $type annotation, write-signature, and index-signature escape hatch.
---

## Rule
`shared/adaptive-intelligence-shape.ts` is the SSOT for all field names on the `adaptive_intelligence` JSONB column. The column is annotated with `$type<AdaptiveIntelligenceShape>()` in `shared/schema.ts`.

**Why:** The column was previously `json(…)` with no type (Drizzle infers `unknown`), causing 208+ cast sites and silent field-access bugs.

## How to apply
- All field names written via `updateSessionAdaptiveIntelligence`, `patchAdaptiveIntelligence`, or `updateSessionAdaptiveIntelligenceField` must be declared as named optional fields in the interface.
- Fields with named-interface types that **lack** their own index signature (e.g. `ExecutionCoverage`, `BestDecisionPayload`, `ArtifactGraph`, `CrossPhaseAdminMetrics`, `FailedTerminalEvidence`) are typed as `unknown` to avoid circular deps and assignment errors. Read sites double-cast: `ai.someField as unknown as SpecificType`.
- `degradedSubsystems` is a `Record<string, unknown>` **map** (keyed by subsystem name), NOT a string array.
- `ecpePipelineError` is `boolean | null` (written as `true` in phase-controller), NOT a string.
- `decisionState` is `Record<string, unknown> | null`; cast to `DecisionState` requires double-cast `as unknown as DecisionState`.
- The `[key: string]: unknown` index signature is an **escape hatch** — see task #2539 for its removal.

## Write-signature
`updateSessionAdaptiveIntelligence(sessionId, data: Partial<AdaptiveIntelligenceShape>)` — changed from `Record<string, unknown>` so all named-field writes are compile-checked. The index sig makes `Partial<AdaptiveIntelligenceShape>` structurally identical to `Record<string, unknown>` for existing callers.

## Production cast pattern
Before: `(session.adaptiveIntelligence as Record<string, unknown> | null) ?? {}`  
After: `(session.adaptiveIntelligence as AdaptiveIntelligenceShape | null) ?? {}`  
(The `as AdaptiveIntelligenceShape` cast is valid because `AdaptiveIntelligenceShape extends Record<string, unknown>` via the index sig.)
