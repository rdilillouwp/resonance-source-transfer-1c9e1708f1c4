#!/bin/bash
set -e
cat <<'EOF'
============================================================
MANDATE ENFORCEMENT — NON-NEGOTIABLE
Read replit.md → MANDATE PREFLIGHT section before starting any task.
============================================================
EOF
# Post-merge: keep this FAST. Anything slow (npm install, vitest, typecheck)
# belongs in dedicated workflows or the package manager tool, not here.
# The platform post-merge runner ("river") cancels jobs that exceed the
# timeout, blocking every other merge.
#
# Migrations: applied via `npm run db:migrate` (scripts/migrate.ts) which
# runs versioned SQL files from migrations/ via drizzle-orm's migrator with
# advisory-lock protection. Idempotent — skips already-applied entries.
# Rollback: revert the offending migration commit, re-run this script.

echo "--- Step 1: db:migrate ---"
timeout 30 npm run db:migrate

echo "--- Step 2: backfill TerminalAssessment (Task #924) ---"
# Idempotent — only updates rows where terminal_assessment IS NULL.
# This historical backfill can legitimately have hundreds or thousands of
# completed sessions on the first merge that introduces the column. The
# configured post-merge budget is 600s; do not let the per-command guard
# terminate a healthy row-by-row backfill after 30s.
timeout 180 npx tsx scripts/backfill-terminal-assessment.ts

echo "--- Step 3: phase registry duplicate check (Tasks #1382, #1386) ---"
# Catches silent overwrites in PHASE_CLASSIFICATION_REGISTRY,
# TIER_ASSERTING_PHASE_IDS, ROUTE_PHASE_MAPPINGS, ETHICS_PHASE_GRAPH.
timeout 30 npx tsx scripts/check-registry-duplicates.ts

echo "--- Step 4: benchmark invite provisioning (Task #1433, Task #1871) ---"
# Idempotent — creates BENCH-BASELINE (1000 uses, 2-year expiry) if absent,
# tops up when < 100 remaining or within 30 days of expiry.
# Complementary to seedDatabase() in server/routes.ts which also provisions
# this code on every server startup (including production deploys).
timeout 30 npx tsx scripts/benchmarks/ensure-bench-invite.ts

echo "--- Post-merge complete. npm install and full test suites run in dedicated workflows. ---"

echo "--- Final gate: TypeScript clean build (detector — merge already occurred) ---"
echo "If this fails, broken TypeScript is in main. Fix it immediately."
timeout 120 npx tsc --noEmit
