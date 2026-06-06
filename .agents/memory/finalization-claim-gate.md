---
name: Finalization claim gate — atomicity and configurability
description: Durable guidance for the DB-backed finalization claim pattern; covers TOCTOU avoidance, configurable stale timeout, and soft-swallow scope in the persist path.
---

## Rule
The finalization claim MUST be a single atomic UPDATE that includes ALL guards in its WHERE predicate — the terminal-status check, the unclaimed check, and the stale-timeout window. No SELECT must precede the UPDATE. A pre-read SELECT followed by a separate UPDATE reintroduces a TOCTOU window under concurrent invocations.

**Why:** Two phase-controller goroutines (or two concurrent HTTP handlers) can both observe "not claimed" on the pre-read and then race on the UPDATE. The correct pattern evaluates all conditions atomically in one predicate:

```sql
UPDATE sessions
SET finalization_claimed_at = NOW(), finalization_claimed_by = $claimerId
WHERE id = $sessionId
  AND status NOT IN ('failed', 'completed', 'completed_with_errors',
                     'knowledge_gap', 'hardlocked', 'hardlocked_reviewable')
  AND (
    finalization_claimed_at IS NULL
    OR finalization_claimed_at < NOW() - ($staleMs * interval '1 millisecond')
  )
RETURNING id
```

**How to apply:** `tryClaimFinalization()` in `server/storage.ts` uses this single-predicate form. Never add a SELECT before it. The stale timeout is configurable via `FINALIZATION_STALE_CLAIM_TIMEOUT_MS` env var (default 600 000 ms = 10 min).

## Soft-swallow scope in persist-terminal-outcome.ts
In the `catch` block around `tryClaimFinalization()`, only soft-swallow errors where
`msg.toLowerCase().includes("column") && msg.toLowerCase().includes("does not exist")` —
indicating migration 0076 has not been applied yet. All other errors (including our own
claim-conflict throw with `[BUG-006][FINALIZATION-CLAIM]` in the message) must be hard
re-thrown. Broad soft-swallowing silently disables the protection in production environments
where the migration IS applied.

## BUG-007 rescue gate — fail-closed is mandatory
The audit-log rescue body integrity gate (`checkOutputIntegrityGate`) in `finalization-gate.ts`
must be fail-CLOSED on any exception. A gate that throws and falls through fail-open allows
a substance-free rescue body to reach users as advisory output. If the gate throws, set
`_rescueGatePassed = false` and log the error.
