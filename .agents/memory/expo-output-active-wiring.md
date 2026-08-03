---
name: Expo Manager — output-active wiring
description: How the expo coordinator's two output flags (expoBlockCertification, expoDisclosedUncertainties) and the new signal fields (expoSignals) connect to the delivery pipeline.
---

## Three AI blob fields added to AdaptiveIntelligenceShape

- `expoSignals?: Array<{type, sourcePhaseId, summary, priority, timestamp, targetPhaseId?}> | null` — written by phases to communicate findings needing follow-up
- `expoBlockCertification?: boolean | null` — written by convergence gate's `pre_publication` point when critical work is unresolved
- `expoDisclosedUncertainties?: string[] | null` — accumulated by coordinator; read by delivery layer

## Signal detection — three new detection blocks in `onGroupComplete`

**Signal 2b: expoSignals** — reads `aiRaw.expoSignals`, creates typed discovery + work item per signal. Signals with `targetPhaseId` are attempted immediately via `authorizeRouteAdaptation`; signals without stay pending for the convergence gate. Budget rejection → `skipped_budget` + uncertainty disclosed.

**Signal 2c: contradictionFlags** — reads `aiRaw.contradictionFlags` (non-empty array); creates `contradiction` discovery + `referee` work item marked `completed` (existing referee already handled it).

**Signal 2d: evidenceAlignmentPrePublicationDowngrade** — if `true`, creates `evidence_gap` discovery + `retrieval` work item marked `completed`, discloses grounding uncertainty.

## Critical type distinction: capability_phase vs. verification/retrieval

**Why:** The convergence gate only counts `type === "capability_phase" && status === "pending"` items toward `unresolvedCritical`. Work items created from signals without a `targetPhaseId` use `type = "verification"/"retrieval"` — they are NOT counted as critical blockers and will never be scheduled by the gate.

**How to apply:** Tests for certification blocking must use `type: "capability_phase"` work items. Signal detection creates the correct type automatically based on `_mapSignalToWorkItemType`.

## skipped_budget items are resolved — they do not block certification

When budget is rejected for a `targetPhaseId`, the work item becomes `skipped_budget` and the uncertainty is disclosed. At `pre_publication` the convergence gate only counts `status === "pending"` items; skipped items are already resolved (uncertainty disclosed). Blocking cert for skipped items would be wrong.

## Certification blocking — finalization-gate.ts injection

After the `fourLayerRunFailed` block in `computeFinalizationGate`, reads `(ai as Record<string,unknown>).expoBlockCertification === true` and mutates `certForbidden.forbidden = true` + `forceDegraded.force = true`. Advisory path remains available.

## Uncertainty delivery — public-response-for-session.ts injection

`_expoUncerts` is computed right after `const ai = ...`. A module-level `_applyExpoUncerts<T>(response: T, uncerts: string[]): T` helper appends a formatted block to both `answer` and `presentation.resolvedPublicAnswer` (if non-empty). Must use `as unknown as T` double-cast since `PublicResponse` does not extend `Record<string, unknown>`.

Applied at BOTH `return finalResponse;` points (early canonical path ~line 441, main path ~line 729).

## formatExpoUncertaintiesForAnswer (exported from expo-manager.ts)

Formats uncertainty strings as a "A note on what could not be fully resolved during this session:" block with bullet items. Returns `""` for empty input. Used by tests directly and conceptually mirrors what `_applyExpoUncerts` uses inline.

## Regression test file

`tests/unit/runtime/expo-manager-integration.test.ts` — 29 tests covering:
- Claim signals → verification work items, phase scheduling, budget rejection → uncertainty
- Deduplication prevents duplicate discoveries
- contradictionFlags → contradiction discovery + completed referee item
- evidenceAlignmentPrePublicationDowngrade → evidence_gap + uncertainty disclosed
- pre_publication gate blocks cert when critical capability_phase item is pending
- skipped_budget does NOT block cert
- pre_synthesis gate schedules work when budget available
- Structural source checks (finalization-gate, public-response-for-session contain required strings)
