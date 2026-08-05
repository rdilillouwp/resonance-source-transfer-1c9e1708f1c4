---
name: DDC wiring session — repair package Items 1–7
description: Durable lessons from wiring enforceFinalizationMonotonicity, refreshFinalizationLease, and three new DDC write sources into production code.
---

## Wired subsystems (Changes 1–7)

- **Change 1** `enforceFinalizationMonotonicity` — import + call in finalization-gate.ts BEFORE `resolveTerminalOutcome`; computes `_selectedFinalBody` variable once, then passes it to both the monotonicity check and `resolveTerminalOutcome`.
- **Change 2** `refreshFinalizationLease` — import in persist-terminal-outcome.ts; `_leaseClaimId` tracking variable; `_refreshLease` async wrapper with adapter `{ patchAdaptiveIntelligence: (sid, patch) => storage.updateSessionAdaptiveIntelligence(sid, patch) }`; fires at 5 stages: claim_acquired, output_contract_gate_start, terminal_persist_start (×2), terminal_persist_complete (×2).
- **Change 3** cap-exhausted advisory DDC write — phase-controller.ts ~L2539 (pre-edit); `source: "advisory_recovery"`.
- **Change 4** verified-phase rescue DDC write — phase-controller.ts ~L3816; `source: "phase_artifact_rescue"`; `routeFamily: null` because `synthCurrentAI` is not in scope at that position (pre-synthesis rescue block).
- **Change 5** audit-log rescue DDC write — finalization-gate.ts before `resolveTerminalOutcome`; `source: "audit_log_rescue"`.
- **Change 6** `readDurableDeliveryCandidate` generation guard — returns `null` when stored `generationId` doesn't match caller's `currentGenerationId` (both numeric).
- **Change 7** answerability_fallback DDC write — PAR grounded mode (prior session).

## Type-cast patterns used

- `storage.updateSessionAdaptiveIntelligence` with JSONB-blob fields not in the strict `AdaptiveIntelligenceShape` type: cast as `(id: number, patch: Record<string, unknown>) => Promise<void>`.
- `ai.advisoryRecoveryOutput` (not in typed shape): cast `ai as Record<string, unknown>` before reading.
- `synthCurrentAI` not in scope at pre-synthesis rescue block in phase-controller: safe to pass `routeFamily: null` for DDC provenance (informational only).

## Answer-discard audit baseline remap required

My insertions to these files require Python remap of answer-discard-sites.json:
- **finalization-gate.ts**: net +160 lines for entries > L2055; net +159 for > L1973; net +155 for > L1948; net +1 for > L22.
- **persist-terminal-outcome.ts**: entries shifted by varying amounts (+39 to +155) across 9 entries. Must remap by exact current file position, NOT by uniform shift (insertions are scattered).
- **DRIFT_TOLERANCE is only ±3 lines** — any insertion >3 lines from a reviewed site will cause "unreviewed" failures. Python remap is required after any Change-2-scale insertions.

## Route-profile baseline regeneration

Any new `routeProfile` reads in phase-controller.ts or finalization-gate.ts require regenerating route-profile-read-sites.json:
```
npx tsx scripts/audits/route-profile-precedence-scan.ts --write
```

**Why:** The baseline is a locked snapshot; insertions that contain new variable reads (even passing ones) will be flagged as "NEW sites" until the baseline is regenerated.
