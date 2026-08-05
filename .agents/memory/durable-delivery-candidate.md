---
name: Durable delivery candidate pattern
description: D-1 fix — advisory body persisted to AI JSONB before finalization so watchdog pre-emption cannot lose it; read-side recovery in finalization-gate.ts.
---

## Rule

When phase-controller writes an advisory body to `synthesizedOutput`, it must **simultaneously** persist a `DurableDeliveryCandidate` blob to the AI JSONB field `durableDeliveryCandidate` via `patchAdaptiveIntelligence`. Finalization-gate.ts must attempt `readDurableDeliveryCandidate(ai)` before deciding `_synthIsSubstantive = false`.

**Why:** The watchdog can pre-empt finalization between the `updateSessionSynthesizedOutput` write and the later `persistTerminalTruthAtomic` write. When that happens, re-finalization sees `synthesizedOutput = null` and falls through to the canned withhold sentinel. The durable candidate in the JSONB blob survives the watchdog interruption and lets re-finalization recover the advisory body.

**How to apply:**
- Every advisory recovery path that calls `updateSessionSynthesizedOutput` must be followed by `buildDurableDeliveryCandidate` + `patchAdaptiveIntelligence({ durableDeliveryCandidate: ... })`.
- `buildDurableDeliveryCandidate` throws on non-substantive bodies — wrap in try/catch and log, never let the advisory persist fail-open.
- `readDurableDeliveryCandidate` validates the body-hash before returning; a tampered or expired candidate returns null.
- The candidate must have `outputIntegrityPassed: true` to be recoverable (prevents delivering unsafe pre-integrity-gate output).

## Paths that HAVE the write-side wired (as of this session)

- Phase-gate advisory recovery (~L2195 in phase-controller.ts)
- PAR grounded mode (Change 7, ~L4430)

## Paths that still need it (partial implementation)

- Cap-exhausted advisory recovery (~L2529 in phase-controller.ts)
- Answerability fallback path
- Verified-phase rescue path
- Audit-log rescue path

## Key files

- `server/lib/runtime/output/durable-delivery-candidate.ts` — `DurableDeliveryCandidate` interface, build/read/validate
- `server/lib/runtime/finalization-gate.ts` — recovery block reads candidate before `_synthIsSubstantive` computed
- `shared/output-contract-gate.ts` — `validateOutputContract` returns `NO_DELIVERY_CANDIDATE` immediately for canned sentinel bodies
