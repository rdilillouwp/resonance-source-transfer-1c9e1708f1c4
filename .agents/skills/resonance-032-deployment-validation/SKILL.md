---
name: resonance-032-deployment-validation
description: Load when validating a deployment, running post-deploy checks, or confirming production health after a release.
---

# RESONANCE Deployment Validation

## Purpose
Governs post-deployment validation: publication invariant checks, schema health confirmation, and production health verification.

## When To Invoke
- After any production deployment
- When validating whether a deployment succeeded
- When investigating a post-deploy issue

## When Not To Invoke
- For pre-deployment code changes (see resonance-033)
- For development environment validation

## Required Reading Before Action
- `resonance-engineering-os/09_RELEASE_AND_DEPLOYMENT_MANUAL.md`
- `.agents/runbooks/deployment-and-backfill-runbook.md`

## Relevant Files To Inspect
- `scripts/post-deploy-null-terminal-audit.ts` — publication invariant checker
- `server/lib/schema-health.ts` — schema health check (runs on startup)

## File Ownership Classification

| Category | Files |
|----------|-------|
| OWNED FILES | None — deployment validation is operational, not code |
| SAFE TO MODIFY | None during validation |
| READ ONLY | All production entry points, schema-health.ts |
| REQUIRES HUMAN APPROVAL | Applying any migration after validation; any decision to proceed with a FAIL state |

## Core Invariants
1. After every deployment: run `npx tsx scripts/post-deploy-null-terminal-audit.ts`
2. PASS = no new terminal sessions with null `publication_state` introduced
3. FAIL = investigate before proceeding — do not apply NOT NULL migration on failure
4. Schema health check runs on app startup — check logs for schema health failures
5. Production URL: `https://urbanwolfprotocol.com`

## Downstream Consumers
- **Production state confidence** — failed invariant check means production state is corrupted
- **Migration scheduling** — NOT NULL migration cannot be applied until invariant check passes
- **Session integrity** — schema health failure means app didn't start correctly
- **User experience** — deployment validation confirms users can create and complete sessions
- **Admin operations** — admin panel accessibility confirms admin routes are working

## Required Search Procedure
```bash
# Run publication invariant check
npx tsx scripts/post-deploy-null-terminal-audit.ts

# Check schema health in server startup logs
# (Check Replit workflow console for schema-health output)

# Confirm production URL is responsive
curl -s -o /dev/null -w "%{http_code}" https://urbanwolfprotocol.com
```

## Implementation Rules
- Publication invariant check MUST pass before applying `sessions_terminal_publication_state_not_null` migration
- If schema health fails on startup, the app refuses to start — check logs immediately
- Single-process mode only until migration 0076 confirmed applied

## Verification Hierarchy
```
Level 1 — SCHEMA HEALTH: App starts → schema health passes in startup logs
Level 2 — INVARIANT CHECK: npx tsx scripts/post-deploy-null-terminal-audit.ts → PASS
Level 3 — SMOKE TEST: Test session creates and reaches terminal state
Level 4 — ADMIN CHECK: Admin panel accessible
Level 5 — PUBLIC CHECK: Public verification page loads
Level 6 — MIGRATION STATUS: Confirm migration schedule is correct
Level 7 — DOCUMENTATION: Note any post-deploy issues found
Level 8 — COMPLETION REPORT: Document invariant check result, schema health, post-deploy issues
```

## Required Documentation Updates
- Document any post-deploy issues in deployment manual

## Common Wrong Fixes

❌ **Deploying without running the publication invariant check**
The invariant check detects sessions with null `publication_state`. Skipping it means corrupted state may go undetected and affect users before the issue is discovered.

❌ **Applying NOT NULL migration when invariant check fails**
If the invariant check fails, there are sessions with null `publication_state`. Applying the NOT NULL constraint at this point will fail the migration (constraint violation) and may leave the DB in a broken state.

❌ **Multi-process deployment without migration 0076**
Without the `finalization_claimed_at`/`finalization_claimed_by` columns, multiple server processes can race to finalize the same session, producing double-finalization and corrupted publication state.

❌ **Ignoring schema health failures at startup**
Schema health failures mean required tables or columns are missing. The app will either refuse to start or crash on the first query for the missing schema. This is never safe to ignore.

## Forbidden Shortcuts
- Do not skip publication invariant check after deployment
- Do not apply NOT NULL migration on FAIL state

## Completion Checklist
- [ ] Publication invariant check runs and passes
- [ ] Schema health check passes (app starts)
- [ ] Test session creates and reaches terminal state
- [ ] Admin panel accessible
- [ ] Public verification page loads

## Completion Report Requirements
Document invariant check result, schema health result, and any post-deploy issues found.
