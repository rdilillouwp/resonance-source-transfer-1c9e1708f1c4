#!/bin/bash
set -e
# Task #1052 step 7 (#793): merges run `drizzle-kit migrate` against the
# 40-entry _journal.json so production state is journal-derivable. The
# previous merge-time strategy (force-syncing schema.ts directly to the
# database) synthesised the diff at merge time and silently swallowed
# any drift between schema.ts and the migrations directory.
# Rollback procedure: revert the offending migration commit, re-run
# this script — `migrate` is idempotent (skips already-applied
# entries) and Drizzle-tracked, so prior good state is reproducible.
npm install
npx drizzle-kit migrate

echo "--- Backfilling persisted TerminalAssessment (Task #924) ---"
# Idempotent — only updates rows where terminal_assessment IS NULL.
# Mandatory: any row-level derivation error fails the merge so the
# "all completed sessions" guarantee in the task spec is enforceable
# and auditable. Re-run after fixing whatever caused the failure.
npx tsx scripts/backfill-terminal-assessment.ts

echo "--- Running typecheck ---"
npm run check

echo "--- Checking all phase registries for duplicate keys (Tasks #1382, #1386) ---"
# Duplicate keys/entries compile cleanly in TypeScript but cause silent
# overwrites or doubled execution. Covers four registries across three files:
#   • PHASE_CLASSIFICATION_REGISTRY  (phase-classification.ts)
#   • TIER_ASSERTING_PHASE_IDS       (phase-classification.ts)
#   • ROUTE_PHASE_MAPPINGS           (route-governance.ts)
#   • ETHICS_PHASE_GRAPH             (deep-shield.ts)
npx tsx scripts/check-registry-duplicates.ts

echo "--- Running fast tests (unit + contracts) ---"
npx vitest run --config vitest.config.ts

echo "--- Provisioning benchmark invite code (Task #1433) ---"
# Idempotent — creates BENCH-BASELINE with 50 uses if absent, or tops it up
# when remaining uses drop below the minimum. Ensures the benchmark harness
# always has a valid invite code available after every merge.
npx tsx scripts/benchmarks/ensure-bench-invite.ts
