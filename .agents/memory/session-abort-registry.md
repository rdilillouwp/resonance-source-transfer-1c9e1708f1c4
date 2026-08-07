---
name: Session abort controller registry
description: Shared module for abort controller lifecycle; abortSessionExecution called only after persistTerminalTruthAtomic resolves
---

# Session abort controller registry (D-4 repair)

## The rule
The `AbortController` registry for in-flight sessions lives in `server/lib/runtime/session-execution-abort.ts`.
Four exports: `registerSessionAbortController`, `getSessionAbortController`, `clearSessionAbortController`, `abortSessionExecution`.

`abortSessionExecution(sessionId, reason)` MUST be called ONLY after `persistTerminalTruthAtomic` resolves successfully — never before.

## Why
The private `sessionAbortControllers` Map in `routes.ts` was unreachable from `canonical-publication-decision.ts` (CPA). After CPA acquires the terminal lock, phase-9b retries had no mechanism to observe the abort signal, causing redundant provider calls and synthesis attempts on already-terminated sessions.

## How to apply
- `routes.ts`: use `registerSessionAbortController(sessionId, abort)` at loop start; `clearSessionAbortController(sessionId, abort)` in finally; `getSessionAbortController(id)` at the two read sites (watchdog escalation, force-fail endpoint).
- `canonical-publication-decision.ts`: call `abortSessionExecution(sessionId, "canonical_terminal_lock_acquired")` immediately after `await storage.persistTerminalTruthAtomic(...)` resolves.
- Non-blocking in test environments — no controller registered = no-op.
