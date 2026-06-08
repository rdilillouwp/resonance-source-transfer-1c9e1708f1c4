---
name: Canned-envelope normalization in resolver
description: Fix for stuck-finalizing caused by canned synthesizedOutput being treated as a real candidate by the gate/classifier/picker.
---

# Canned-envelope normalization in resolve-terminal-outcome.ts

## The rule
Before calling the truth-integrity gate, `classifySourceAnswer`, or any `pickFinalAnswerCandidate` call inside `resolveTerminalOutcome`, normalize `synthesizedOutput` via:

```typescript
const _synthForCandidate = isCannedNoUsableAnswerEnvelope(input.synthesizedOutput) ? null : input.synthesizedOutput;
```

Then pass `_synthForCandidate` to the gate, classifier, and all picker calls. Keep `input.synthesizedOutput` only for `collectSuppressedCandidates`.

## Why
The synthesis pipeline writes the canned "no usable answer" envelope into the `synthesized_output` column when it cannot produce content. This is a sentinel, not a real answer. Without normalization:
1. The gate evaluates the canned text as a substantive candidate and may NOT withhold it (canned body is multi-sentence, passes length floors).
2. The classifier routes it as `clarification_request` (the canned body contains "need" phrasing).
3. `resolveTerminalOutcome` emits `advisory` + canned body OR `certified` + canned body.
4. `assertValidPublicationOutcome` throws `CANNED_ENVELOPE_AS_ADVISORY` AFTER `tryClaimFinalization` acquired the finalization claim.
5. No finally/catch released the claim → session permanently stuck in `finalizing`.

## How to apply
Any new gate call, classifier call, or `pickFinalAnswerCandidate` call added to `resolveTerminalOutcome` must use `_synthForCandidate`, not `input.synthesizedOutput`.

The companion fix (claim-release on throw) is in `persist-terminal-outcome.ts`: `let _persistClaimId: string | null = null;` tracks the acquired claim; a try/catch wrapper around all post-claim logic calls `storage.clearFinalizationClaim` on any throw.

## Related files
- `server/lib/runtime/terminal-outcome/resolve-terminal-outcome.ts` — `_synthForCandidate` normalization at §2b (after safety block)
- `server/lib/runtime/terminal-outcome/persist-terminal-outcome.ts` — `_persistClaimId` + try/catch claim-release wrapper
- `server/lib/runtime/finalization-rescue.ts` — Fix 3: check `_rescueResult.skipped` before writing `finalization_rescue_completed`
- `server/index.ts` — Fix 4: `_watchdogRetryCount` Map + `WATCHDOG_MAX_RETRIES=5`; check `_watchdogPersistResult.skipped`
- `shared/source-precedence.ts` — `isCannedNoUsableAnswerEnvelope()` detector
- `tests/unit/stuck-finalizing-canned-envelope.test.ts` — 19 tests covering the full fix chain
