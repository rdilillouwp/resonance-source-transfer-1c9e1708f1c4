---
name: applyFinalizationGate lock check must precede computeFinalizationGate
description: computeFinalizationGate has its own persistCanonicalTerminalState call sites; a terminalStateLocked guard placed AFTER computeFinalizationGate runs too late.
---

# applyFinalizationGate — Lock Check Placement Rule

## The Rule
When adding a `terminalStateLocked` pre-check to `applyFinalizationGate`, the check MUST come BEFORE the `computeFinalizationGate(sessionId)` call — not after it.

## Why
`computeFinalizationGate` contains multiple internal `persistCanonicalTerminalState` call sites:
- ADES delivery-gate withhold path (two call sites)
- Hardlocked path (one call site)

If the lock check is placed after `computeFinalizationGate`, any of those three internal call sites will already have triggered `governance_contract_lock_violation` before the guard fires.

## How To Apply
In `applyFinalizationGate` (finalization-gate.ts), `sessionAI` is loaded at the top of the function from `session.adaptiveIntelligence`. Use it immediately — no extra DB round-trip needed:

```typescript
if (sessionAI.terminalStateLocked === true) {
  // write finalization_gate_applied audit log
  // return minimal FinalizationResult using existingFinalStatus/existingOutputStatus
}

const result = await computeFinalizationGate(sessionId);  // NEVER reached when locked
```

The early return prevents ALL of `computeFinalizationGate`'s side effects (terminal writes, ADES delivery gate, hardlock path) for sessions that Writer A already locked.
