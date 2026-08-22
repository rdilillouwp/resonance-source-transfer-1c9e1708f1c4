#!/bin/sh
# Deployment build wrapper — validates the deployment schema and builds the
# production bundle. Runtime readiness/canary evidence is not a prerequisite
# for publishing; it remains an independent diagnostic workflow.
#
# To wire this as the deployment build command in Replit, set:
#   build = ["sh", "scripts/deploy-build.sh"]
# in the [deployment] section of .replit.
#
# The schema check blocks unknown/duplicate migration receipts. Clean pending
# source migrations are allowed so Replit Publish can apply its schema diff
# before the application starts.

set -e

echo "[BUILD] Running pre-deploy schema check..."
npx tsx scripts/pre-deploy-schema-check.ts

echo "[BUILD] Schema check passed. Running production build..."
npm run build
