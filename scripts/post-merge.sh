#!/bin/bash
set -e
npm install
npx drizzle-kit push --force

echo "--- Backfilling persisted TerminalAssessment (Task #924) ---"
# Idempotent — only updates rows where terminal_assessment IS NULL.
# Mandatory: any row-level derivation error fails the merge so the
# "all completed sessions" guarantee in the task spec is enforceable
# and auditable. Re-run after fixing whatever caused the failure.
npx tsx scripts/backfill-terminal-assessment.ts

echo "--- Running typecheck ---"
npm run check

echo "--- Running fast tests (unit + contracts) ---"
npx vitest run --config vitest.config.ts
