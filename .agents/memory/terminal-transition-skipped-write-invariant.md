---
name: Terminal-transition skipped-write invariant
description: v2RouteTerminal now returns _V2RouteResult; skipped/lockedIdempotent propagated through all 7 wrappers and 6 watchdog conditions; claim-denied writes are never silent successes.
---

## The invariant (post-repair)

`v2RouteTerminal` in `session-state-transitions.ts` returns `Promise<_V2RouteResult>` where:

- `{ skipped: true }` — claim denied, session not found, or incompatible locked state; **no write occurred**
- `{ lockedIdempotent: true }` — session already locked with the same pub-state; no write needed
- `{}` — successful write

All seven exported wrappers (`markSessionCompleted`, `degradeSession`, `hardlockSession`, `withholdSession`, `failSession`, `markSessionFailedRecoverable`, `markSessionFailedTerminal`) check the result and propagate:
- `skipped: true` → return `{ status: SESSION_STATUS.FAILED, skipped: true }`
- `lockedIdempotent: true` → return `{ status: <normal_status>, lockedIdempotent: true }`
- neither → return normal `{ status: <normal_status> }`

`TerminalTransitionResult` now has `skipped?: true` and `lockedIdempotent?: true`.

All six watchdog conditions (A–F) in `routes.ts` check `_resultX.skipped` / `_resultX.lockedIdempotent` before emitting `createAuditLog` + `updateSessionAdaptiveIntelligence` + success `console.warn`. Skipped writes emit a warning only; idempotent writes emit an info log only.

## Lock compatibility rule (`_lockedPublicationState`)

Maps live session `status` → publication state for the locked-state compatibility check:
- `completed` → `certified`
- `completed_with_errors` → `advisory`
- `knowledge_gap` → `withheld`
- `failed` / `hardlocked` / `hardlocked_reviewable` → `failed`
- anything else → `null` (treated as incompatible → `skipped: true`)

**Why:** A locked session with `status=completed` and a re-entrant `markSessionCompleted` call should not be treated as a skip — it is idempotent. But a `degradeSession` call on a locked-certified session must be rejected with `skipped: true` to prevent silent state corruption.

## New callers of TerminalTransitionResult.skipped

Any new caller of the exported transition helpers that emits recovery events, audit logs, or success console messages MUST gate those emissions on `!result.skipped && !result.lockedIdempotent`.

## Test coverage

`tests/unit/terminal-transition-repair-2732.test.ts` — 28 tests covering:
skipped writes, authorized writes, locked-compatible, locked-incompatible, missing session, repeated idempotent, watchdog propagation for both _markFR and _markFT.
