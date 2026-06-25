# RESONANCE Release and Deployment Manual

Deployment sequence, production data rules, and schema migration production process. Drawn from `.local/runbooks/deployment-and-backfill-runbook.md`.

---

## Production Deployment Checklist

After every production deployment:

1. **Run publication invariant check** to detect terminal sessions with null `publication_state`:

   ```bash
   # Option A — Script
   npx tsx scripts/post-deploy-null-terminal-audit.ts

   # Option B — API
   GET /api/admin/publication-invariant-check
   ```

2. **Pre/post diff procedure:**
   ```bash
   npx tsx scripts/post-deploy-null-terminal-audit.ts --baseline
   # deploy
   npx tsx scripts/post-deploy-null-terminal-audit.ts
   ```

3. A **PASS** result confirms no new terminal NULL sessions were introduced.

4. If **FAIL**: investigate before proceeding. Do not ignore NULL terminal sessions.

---

## Schema Migration Production Process

### Step 1 — Write Migration
- Create numbered SQL file: `migrations/NNNN_description.sql`
- Support forward and (when data is mutated) reverse operations
- Confirm migration is idempotent where possible

### Step 2 — Update Schema Health
Add new tables/columns to `server/lib/schema-health.ts`:
```typescript
REQUIRED_TABLES.push('new_table_name');
REQUIRED_COLUMNS.push({ table: 'sessions', column: 'new_column' });
```

### Step 3 — Update Drizzle Journal
When applying SQL directly (bypassing Drizzle migrate), update the journal manually so `verify-migrations` tracks it.

### Step 4 — Test in Development
- Run migration in dev
- Verify app starts successfully (schema health check passes)
- Verify feature works

### Step 5 — Production Execution (Operator/Main-Agent Only)
Task agents write and test scripts. They do not claim production execution.

Production procedure for backfills:
1. Run `--dry-run`
2. Save dry-run artifact
3. Operator reviews affected records/counts
4. Operator approves live run
5. Run live backfill
6. Save live artifact
7. Verify expected postcondition
8. Keep `--reverse` command ready

---

## Critical Pending Migrations

### Migration 0066 — session_fk_cascade (NOT YET APPLIED)
- Drops and re-creates 7 FK constraints with `ON DELETE CASCADE`
- Affected tables: `audit_logs`, `phase_executions`, `feedback`, `symbol_extractions`, `generated_assets`, `evidence_items`, `evidence_objects`
- **Impact:** Until applied, deleting a `sessions` row will fail with FK violation
- Any feature that deletes sessions must handle this or wait for application

### Migration 0076 — finalization_claim (Required for multi-process)
- Adds `finalization_claimed_at`, `finalization_claimed_by`
- **Must be applied before running multiple server processes or container replicas**
- Without it: only in-memory per-process finalization guard exists; multiple processes may finalize same session

---

## Trust Extraction Backfill Requirement

If sessions exist with trust extraction failed AND `publication_state = certified`:
- Backfill must downgrade to `advisory/degraded` or appropriate non-certified state
- Must persist `trust_extraction_failed` reason
- Must write audit log entry
- Must support `--reverse` operation
- Must report affected count

---

## Backfill Rules

Task agents may:
- Write backfill scripts
- Run local/dev dry-runs
- Document production command
- Create reverse/rollback script

Task agents may NOT:
- Claim production execution unless explicitly granted production access and instructed by user
- Run backfills during benchmark collection
- Run LLM calls from backfill paths unless explicitly authorized by the task

---

## Publication State NOT NULL Migration

Migration `sessions_terminal_publication_state_not_null` must be applied only after publication invariant check exits 0.

If invariant check fails:
- Abort
- Do not apply migration
- Resolve violations first

---

## Single-Process Mode

Run single-process mode only until migration 0076 is confirmed applied.

When migrating to multi-process:
1. Confirm 0076 is applied
2. Verify `finalization_claimed_at` and `finalization_claimed_by` columns exist
3. Confirm `tryClaimFinalization` atomic UPDATE is live
4. Only then scale to multiple processes

---

## Production URL and Environment

- Production URL: `https://urbanwolfprotocol.com`
- `NODE_ENV=production` in production
- TLS terminated by Replit
- Application secrets managed via Replit environment variables (never committed)

---

## Rollback Command Pattern

Every deployment must have a rollback path documented:

```bash
# Code rollback
git revert <commit>

# Data rollback (if migration was applied)
npx tsx scripts/backfill/<reverse-script>.ts --reverse --dry-run
# After operator review:
npx tsx scripts/backfill/<reverse-script>.ts --reverse
```

---

## Post-Deploy Verification Steps

1. Publication invariant check passes
2. App boots with schema health check passing
3. A test session can be created and reaches terminal state
4. Admin panel accessible
5. Public verification page loads
6. Certificate generation works
