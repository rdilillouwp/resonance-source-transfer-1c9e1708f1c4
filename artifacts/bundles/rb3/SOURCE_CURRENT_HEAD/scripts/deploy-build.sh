#!/bin/sh
# Deployment build wrapper — runs the pre-deploy schema check before the
# normal production build. If the schema check fails (missing migrations),
# the build exits non-zero and Replit aborts the deploy before the new
# version goes live.
#
# To wire this as the deployment build command in Replit, set:
#   build = ["sh", "scripts/deploy-build.sh"]
# in the [deployment] section of .replit.
#
# (The pre-deploy-schema-check.ts script exits 0 when journal count ==
# __drizzle_migrations row count, and exits 1 with a plain error message
# naming the gap when they don't match.)

set -e

echo "[BUILD] Running pre-deploy schema check..."
npx tsx scripts/pre-deploy-schema-check.ts

echo "[BUILD] Schema check passed. Running production build..."
npm run build
