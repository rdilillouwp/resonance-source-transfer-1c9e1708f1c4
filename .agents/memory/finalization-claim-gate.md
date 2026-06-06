---
name: Finalization claim gate (BUG-006)
description: DB-backed claim gate added to persistTerminalOutcome to prevent double-finalization.
---

# Finalization Claim Gate

The `tryClaimFinalization(sessionId, claimerId)` method in `DatabaseStorage` performs an atomic
`UPDATE sessions SET finalization_claimed_at = NOW(), finalization_claimed_by = $claimerId
WHERE id = $sessionId AND finalization_claimed_at IS NULL RETURNING id`.

Returns `true` when this caller wins the claim; `false` when already claimed.

**Called from**: `persistTerminalOutcome` at entry (after pre-write session read).

**Safety wrapper**: The claim call is wrapped in try-catch. A soft-swallow applies when the
column does not exist (migration 0076 not yet applied) — the gate becomes a no-op in that case.
A PROPOSED follow-up task (#1876) exists to harden this once migration is confirmed on all envs.

**Why:** Two concurrent phase-controller invocations for the same session could both enter
`persistTerminalOutcome` and write inconsistent terminal states. The atomic UPDATE ensures
at-most-once finalization at the DB level.

**Columns**: `finalization_claimed_at timestamp`, `finalization_claimed_by text` — both nullable.
**Migration**: `migrations/0076_finalization_claim.sql`
