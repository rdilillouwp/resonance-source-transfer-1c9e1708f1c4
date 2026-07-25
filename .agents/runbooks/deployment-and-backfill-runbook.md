# RESONANCE Deployment and Backfill Runbook

This is operational reference. It does not authorize deployment or production mutation by task agents.

---

## Production Deployment Checklist

After every production deployment, run publication invariant check to detect terminal sessions with null publication_state.

Options:

- Workflow: `verify-publication-invariant`
- API: `GET /api/admin/publication-invariant-check`
- Script: `npx tsx scripts/post-deploy-null-terminal-audit.ts`

Pre/post diff:

```bash
npx tsx scripts/post-deploy-null-terminal-audit.ts --baseline
# deploy
npx tsx scripts/post-deploy-null-terminal-audit.ts
```

A PASS result confirms no new terminal NULL sessions were introduced.

---

## Publication State NOT NULL Migration

Migration `sessions_terminal_publication_state_not_null` must be applied only after publication invariant check exits 0.

If invariant check fails:
- abort;
- do not apply migration;
- resolve violations first.

---

## Finalization Claim Migration

Migration `0076` adds:
- `finalization_claimed_at`;
- `finalization_claimed_by`.

It must be applied before running multiple server processes or container replicas.

Without migration 0076:
- DB-level cross-process finalization guard is disabled;
- only in-memory per-process guard exists;
- multiple processes may finalize same session concurrently.

Run single-process mode only until migration 0076 is confirmed applied.

---

## Backfill Rule

Backfills are main-agent/operator-only for production.

Task agents may:
- write scripts;
- run local/dev dry-runs;
- document production command;
- create reverse/rollback script.

Task agents may not claim production execution unless explicitly granted production access and instructed by user.

---

## Required Backfill Behavior

Every production data backfill must support:

```bash
--dry-run
--reverse
```

Production procedure:

1. Run dry-run.
2. Save dry-run artifact.
3. Operator reviews affected records/counts.
4. Operator approves live run.
5. Run live backfill.
6. Save live artifact.
7. Verify expected postcondition.
8. Keep reverse command ready.

---

## Safe Session Deletion

Two admin-only endpoints provide a guarded deletion path that detects RESTRICT constraints before committing.

### Preview

```
GET /api/admin/sessions/:id/delete-preview
```

Returns a `DeletionSummary` without deleting anything. Includes row counts across all child tables and a `restrictedBy` list if any RESTRICT-guarded tables have rows (currently: `decision_proof_objects`, `enterprise_audit_entries`, `decision_certificates`, `falsifiability_records`).

Response shape:

```json
{
  "sessionId": 12345,
  "preview": true,
  "deleted": false,
  "counts": { ... },
  "restrictedBy": []
}
```

### Delete

```
POST /api/admin/sessions/:id/delete
```

Runs a preview first. If `restrictedBy` is non-empty, returns **409 Conflict** with the `restrictedBy` list and does not delete. Otherwise deletes the session and all cascade-eligible child rows in a single transaction and emits a `session_deleted` audit log entry.

Success response shape:

```json
{
  "sessionId": 12345,
  "preview": false,
  "deleted": true,
  "counts": { ... }
}
```

Conflict response (409):

```json
{
  "message": "Session cannot be deleted: RESTRICT constraint(s) block removal.",
  "restrictedBy": ["decision_certificates"]
}
```

Both endpoints require the admin token (`requireAdminToken`). Neither modifies IP-ban state.

---

## C-3 Trust Extraction Backfill Requirement

If sessions exist with:
- trust extraction failed;
- publication_state certified;

Then backfill must:
- downgrade to advisory/degraded or appropriate non-certified state;
- persist `trust_extraction_failed` reason;
- write audit log entry;
- support reverse operation;
- report affected count.
