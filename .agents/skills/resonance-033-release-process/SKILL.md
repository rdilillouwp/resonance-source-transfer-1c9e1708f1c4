---
name: resonance-033-release-process
description: Load when preparing a release, managing the deployment sequence, or coordinating a production push.
---

# RESONANCE Release Process

## Purpose
Governs the full release process from code complete to production validation.

## When To Invoke
- Preparing for a production deployment
- Coordinating a release with pending migrations
- After a release, completing post-deploy validation

## When Not To Invoke
- For development-only changes with no production impact

## Required Reading Before Action
- `resonance-engineering-os/09_RELEASE_AND_DEPLOYMENT_MANUAL.md`
- `.agents/runbooks/deployment-and-backfill-runbook.md`

## Relevant Files To Inspect
- `scripts/post-deploy-null-terminal-audit.ts` — post-deploy invariant check
- `migrations/` — pending migrations
- `server/lib/schema-health.ts` — schema health check

## File Ownership Classification

| Category | Files |
|----------|-------|
| OWNED FILES | None — release is operational coordination, not code |
| SAFE TO MODIFY | Release notes, deployment documentation |
| READ ONLY | All production code, migration files |
| REQUIRES HUMAN APPROVAL | Every production migration execution; any hotfix deployment; any decision to proceed with a known risk |

## Core Invariants
1. Pre-deploy: confirm all task agents have rebased and tests pass
2. Pre-deploy: identify all pending migrations and their risk level
3. Post-deploy: publication invariant check must pass
4. Post-deploy: schema health must pass (app starts)
5. High-risk migrations (0066 FK cascade, 0076 finalization claim) require operator review before application

## Release Sequence
```
1. Confirm all tasks merged and rebased
2. npx tsc --noEmit → must exit 0
3. Run full test suite → all pass
4. Review pending migrations → risk-assess each
5. Deploy application code
6. Run publication invariant check → PASS required
7. Apply pending migrations (operator-authorized only)
8. Run post-migration validation
9. Confirm production health (session create → terminal state)
```

## Downstream Consumers
- **Production stability** — release sequence ensures no broken state is deployed
- **Migration scheduling** — invariant check gates migration application
- **User continuity** — release process minimizes user-visible disruption
- **Rollback capability** — pre-deploy validation ensures rollback is available

## Required Search Procedure
```bash
# Check for pending migrations
ls migrations/ | sort | tail -10

# Check all tests pass
npx tsc --noEmit; npx vitest run --config vitest.unit.config.ts

# Identify high-risk migrations
grep -n "NOT NULL\|DROP\|ALTER COLUMN" migrations/*.sql | head -20
```

## Implementation Rules
- Never deploy with TypeScript errors
- Never apply a migration before the invariant check passes
- Production migration execution is operator-only — task agents document the command
- Rollback command must be documented before deployment

## Verification Hierarchy
```
Level 1 — PRE-DEPLOY: npx tsc --noEmit → exit 0; tests pass
Level 2 — MIGRATION REVIEW: All pending migrations risk-assessed
Level 3 — DEPLOYMENT: Application deployed
Level 4 — INVARIANT CHECK: Post-deploy invariant check → PASS
Level 5 — MIGRATION EXECUTION: Operator applies migrations
Level 6 — POST-MIGRATION: Validation passes after migrations
Level 7 — PRODUCTION HEALTH: Session create → terminal state confirmed
Level 8 — COMPLETION REPORT: Release sequence steps documented
```

## Required Documentation Updates
- Update deployment manual with any new high-risk migrations
- Document rollback command in completion report

## Common Wrong Fixes

❌ **Deploying with `npx tsc --noEmit` failures**
TypeScript errors in production mean some code paths will fail at runtime. Even if "only in tests", the deployment is not safe.

❌ **Applying migrations before invariant check passes**
The invariant check is a gate before migration application. Applying migrations before the check passes means applying them to a potentially corrupted DB state.

❌ **Task agent claiming production migration execution**
Task agents document the migration command and expected result. An operator executes it. Task agents claiming execution is a process violation.

❌ **No rollback command documented**
Every deployment must have a documented rollback path. "We'll figure it out if needed" is not acceptable when production is down.

## Forbidden Shortcuts
- Do not deploy with tsc errors
- Do not apply migrations without post-deploy invariant check passing first

## Completion Checklist
- [ ] `npx tsc --noEmit` exits 0
- [ ] Tests pass
- [ ] Pending migrations identified and risk-assessed
- [ ] Post-deploy publication invariant check passes
- [ ] Schema health passes
- [ ] Rollback command documented

## Completion Report Requirements
Document release sequence steps completed, migration status, rollback command, and any post-deploy issues.
