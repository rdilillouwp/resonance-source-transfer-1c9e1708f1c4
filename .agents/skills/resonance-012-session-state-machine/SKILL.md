---
name: resonance-012-session-state-machine
description: Load when modifying session status transitions, session lifecycle, or session state machine logic.
---

# RESONANCE Session State Machine

## Purpose
Governs all changes to session status transitions, session lifecycle, and state machine logic.

## When To Invoke
- Modifying session status transition logic
- Adding new session statuses
- Changing session lifecycle (creation, in_progress, finalizing, terminal)
- Modifying stuck session recovery or watchdog

## When Not To Invoke
- For phase-only changes that don't affect session status
- For UI-only session display changes

## Required Reading Before Action
- `shared/session-state-machine.ts` — state machine definition
- `.agents/memory/finalization-claim-gate.md`
- `resonance-engineering-os/11_RUNTIME_REASONING_PROTOCOL.md`

## Relevant Files To Inspect
- `shared/session-state-machine.ts` — state machine definition
- `server/routes.ts` — session lifecycle handlers
- `server/lib/runtime/finalization/finalization-watchdog.ts`
- `server/storage.ts` — session status DB updates

## File Ownership Classification

| Category | Files |
|----------|-------|
| OWNED FILES | `shared/session-state-machine.ts`, watchdog logic, crash recovery query |
| SAFE TO MODIFY | Status display labels |
| READ ONLY | Finalization gate files (state machine reads, not writes these) |
| REQUIRES HUMAN APPROVAL | Adding a new session status; any change to `finalizing` status handling; multi-process deployment without migration 0076 |

## Core Invariants
1. Sessions permanently stuck in `finalizing` after crash: in-memory dedup guard is cleared on restart but DB status stays `finalizing` — watchdog does NOT sweep `finalizing` status (known gap)
2. Migration 0076 must be applied before multi-process deployment (`finalization_claimed_at`, `finalization_claimed_by`)
3. Crash-recovery cleanup must filter `AND s.status != 'in_progress'`
4. Session deletion is blocked by FK constraints until migration 0066 applied

## Downstream Consumers
- **Finalization gate** — reads `finalizing` status to guard double-finalization
- **Phase engine** — reads `in_progress` to allow phase dispatch
- **Watchdog** — reads terminal status to determine if session can be recovered
- **API responses** — `status` field exposed to clients for polling
- **Client session list** — renders status badge per session
- **Benchmarks** — filter by terminal status to score completed sessions
- **Admin panel** — shows session status distribution
- **Crash recovery** — queries `in_progress` sessions on startup

## Required Search Procedure
```bash
# Confirm state machine
cat shared/session-state-machine.ts

# Confirm watchdog does not sweep finalizing
grep -n "finalizing" server/lib/runtime/finalization/finalization-watchdog.ts | head -10

# Confirm crash recovery filter
grep -rn "in_progress" server/ | grep -i "cleanup\|recovery\|restart" | head -10
```

## Implementation Rules
- Never allow session deletion without confirming migration 0066 applied
- Crash recovery cleanup must exclude `in_progress` sessions
- Multi-process mode requires migration 0076

## Verification Hierarchy
```
Level 1 — COMPILATION: npx tsc --noEmit → exit 0
Level 2 — OWNED UNIT TESTS: Session state machine unit tests → all pass
Level 3 — INTEGRATION TESTS: Full session lifecycle integration test → status transitions correct
Level 4 — REGRESSION TESTS: Test crash recovery excludes in_progress sessions
Level 5 — GOLDEN CASES: N/A
Level 6 — BENCHMARKS AFFECTED: N/A
Level 7 — DOCUMENTATION: Update architecture handbook if new status added
Level 8 — COMPLETION REPORT: Document session status changes and lifecycle implications
```

## Common Wrong Fixes

❌ **Deleting sessions without confirming migration 0066 is applied**
Migration 0066 adds ON DELETE CASCADE to 7 FK constraints. Without it, deleting a session row fails with FK violations on `audit_logs`, `phase_executions`, `feedback`, etc.

❌ **Deploying multiple server processes without migration 0076**
Without `finalization_claimed_at`/`finalization_claimed_by` columns, only the in-memory per-process guard prevents double-finalization. Multiple processes can race and double-finalize.

❌ **Not filtering `in_progress` sessions in crash recovery cleanup**
In-progress sessions are still running. A cleanup query that touches them violates FK constraints and can corrupt live session state.

❌ **Adding a watchdog sweep for `finalizing` sessions**
Sessions stuck in `finalizing` require investigation — they may be mid-finalization. An automatic sweep that forcibly terminates them can corrupt publication state.

## Forbidden Shortcuts
- Do not delete sessions without FK cascade migration applied
- Do not allow multi-process without migration 0076

## Completion Checklist
- [ ] Crash recovery filter excludes `in_progress`
- [ ] State machine transitions valid
- [ ] Migration dependencies documented if applicable

## Completion Report Requirements
Document any new session statuses and their transition rules.
