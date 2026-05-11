#!/bin/bash
set -e
# Post-merge: keep this FAST. Anything slow (full vitest run, integration
# tests, benchmarks) belongs in dedicated workflows, not here. The platform
# post-merge runner ("river") will cancel jobs that take too long, and a
# slow merge step blocks every other merge.
#
# Migrations: applied via `npm run db:migrate` (scripts/migrate.ts) which
# runs versioned SQL files from migrations/ via drizzle-orm's migrator with
# advisory-lock protection. Idempotent — skips already-applied entries.
# Rollback: revert the offending migration commit, re-run this script.

npm install
npm run db:migrate

echo "--- Backfilling persisted TerminalAssessment (Task #924) ---"
# Idempotent — only updates rows where terminal_assessment IS NULL.
npx tsx scripts/backfill-terminal-assessment.ts

echo "--- Running typecheck ---"
npm run check

echo "--- Checking phase registries for duplicate keys (Tasks #1382, #1386) ---"
# Catches silent overwrites in PHASE_CLASSIFICATION_REGISTRY,
# TIER_ASSERTING_PHASE_IDS, ROUTE_PHASE_MAPPINGS, ETHICS_PHASE_GRAPH.
npx tsx scripts/check-registry-duplicates.ts

echo "--- Provisioning benchmark invite code (Task #1433) ---"
# Idempotent — creates BENCH-BASELINE with 50 uses if absent, tops up if low.
npx tsx scripts/benchmarks/ensure-bench-invite.ts

echo "--- Post-merge complete. Full test suites run in dedicated workflows (test, test:unit, test:contracts, test:dom). ---"
