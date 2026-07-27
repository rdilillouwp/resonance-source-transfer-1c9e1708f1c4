---
name: AdaptiveIntelligenceShape
description: The typed interface for the adaptive_intelligence JSONB column; covers field inventory, $type annotation, write-signature, and index-signature removal.
---

## Rule
`shared/adaptive-intelligence-shape.ts` is the SSOT for all field names on the `adaptive_intelligence` JSONB column. The column is annotated with `$type<AdaptiveIntelligenceShape>()` in `shared/schema.ts`.

**Why:** The column was previously `json(…)` with no type (Drizzle infers `unknown`), causing 208+ cast sites and silent field-access bugs.

## Index signature — REMOVED
The `[key: string]: unknown` index signature has been removed. Any new top-level key written via `updateSessionAdaptiveIntelligence`, `patchAdaptiveIntelligence`, or `updateSessionAdaptiveIntelligenceField` MUST be declared as a named optional field in the interface or `tsc` will reject the write site.

## How to apply
- All fields written to the AI JSONB must be declared in the interface.
- Fields whose concrete types are server-only (e.g. `ExecutionCoverage`, `BestDecisionPayload`, `ArtifactGraph`, `ConvergenceResult`, `TerminalStateResolution`) are typed `unknown` — read sites double-cast: `ai.someField as unknown as SpecificType`.
- `degradedSubsystems` is `Record<string, unknown>` (map keyed by subsystem), NOT a string array.
- `ecpePipelineError` is `boolean | null`.
- `decisionState` is `Record<string, unknown> | null`; cast to `DecisionState` requires double-cast.
- Several timestamp fields are ISO 8601 strings (not Unix numbers): `breachOutputCollapseAt`, `ecpeCertifiedDowngradedAt`, `governanceContractStampedAt`, `trustExtractionFailedAt`, `adesPostDeliveryWithholdAt`, `terminalizationGuardRemappedAt`, `terminalizationGuardViolationAt`, `finalPublicAnswerResolvedAt`, `failedTerminalAt`, `failedRecoverableAt`.
- `terminalizationGuardViolation` is `boolean | string | null` (sometimes written with a string reason code).
- `deliveredAt` is `string | number | null` (written as ISO string at some sites, as Unix ms number at others).
- `hardlockJustification` is `unknown` (typed `HardlockJustification` object, not a scalar string).
- `inevitabilityCriteria` is `unknown` (structured object, not an array).
- `routeFamilyConfidence` is `string | null` ("high" | "medium" | "low"), not a number.
- `cpaEvidenceSignals` is `Record<string, unknown> | null` (spread into objects at call sites).
- `parallelGroupsUsed` is `unknown[] | null` (array of telemetry objects).
- `originalRouteBeforeOverride` / `injectedRoute` are `string | string[] | null`.

## Write-signature
`updateSessionAdaptiveIntelligence(sessionId, data: Partial<AdaptiveIntelligenceShape>)` — all named-field writes are compile-checked.

## Call-site cast pattern for Record<string,unknown> parameters
Many utility functions (`extractTrustInputsFromAI`, `readActiveCompositionView`, `createActiveModeFromAI`, `getCanonicalFinalAnswer`, `derivePublicationState`, etc.) still accept `Record<string, unknown>`. Cast at the call site:
```typescript
someFunction(ai as unknown as Record<string, unknown>)
```
Do NOT change function signatures — cast at each call site instead.

## Storage.ts string-index pattern
`updateSessionAdaptiveIntelligenceField` uses a dynamic string key to delete from the AI object. Cast for delete:
```typescript
delete (incoming as Record<string, unknown>)[decision.field];
```
