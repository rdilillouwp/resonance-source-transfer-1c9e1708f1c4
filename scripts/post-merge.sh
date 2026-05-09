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

echo "--- Checking phase-classification.ts for duplicate registry keys (Task #1382) ---"
# Duplicate keys compile cleanly in TypeScript but silently overwrite earlier
# entries, changing phase classifications without any type error. This catches
# any repeat of the #1371/#1376 duplicate-ethics-phase merge conflict.
npx tsx scripts/check-registry-duplicates.ts

echo "--- Running fast tests (unit + contracts) ---"
npx vitest run --config vitest.config.ts
