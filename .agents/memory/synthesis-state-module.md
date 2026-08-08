---
name: synthesis-state.ts canonical predicates
description: The two exported predicates that determine whether synthesis has durably started or completed, used to prevent false stamps and synthesisStatus downgrades.
---

# synthesis-state.ts module

## Location
`server/lib/runtime/synthesis-state.ts`

## Exports

```typescript
export function hasTrustedSynthesisStarted(ai: Record<string, unknown>): boolean
export function hasTrustedCompletedSynthesis(ai: Record<string, unknown>): boolean
```

## The rule
**`hasTrustedSynthesisStarted(ai)`**: Returns true when `synthesisAttempted === true` AND `synthesisStartedAt` is a non-empty ISO string. Use to confirm synthesis actually began (not an OCG false stamp).

**`hasTrustedCompletedSynthesis(ai)`**: Returns true when the above is true AND `synthesisStatus === "completed"` AND `synthesisStartedAt` is present. Use to guard `synthesisStatus="completed"` claims — if this returns false but the status claims "completed", downgrade to "failed".

## Why
The OCG (canned-withhold) bypass path in `persist-terminal-outcome.ts` previously stamped `synthesisAttempted=true, synthesisStatus="completed"` unconditionally, with no actual LLM call. These predicates give a canonical test for whether the stamp reflects real synthesis work.

## How to apply
- In `canonical-publication-decision.ts`: if `ai.synthesisStatus === "completed"` but `!hasTrustedCompletedSynthesis(ai)`, downgrade to `"failed"` before building the publication decision.
- In any new terminal path that reads synthesisStatus: always use `hasTrustedCompletedSynthesis` to guard trust.
- Never trust `synthesisStatus` alone without the `synthesisStartedAt` + `synthesisAttempted` co-witnesses.
