#!/bin/sh
# Deployment build wrapper — validates the deployment schema and builds the
# production bundle. Runtime readiness/canary evidence is not a prerequisite
# for publishing; it remains an independent diagnostic workflow.
#
# To wire this as the deployment build command in Replit, set:
#   build = ["sh", "scripts/deploy-build.sh"]
# in the [deployment] section of .replit.
#
# The schema check compares exact SQL hashes; row counts and manual-DDL claims
# are not accepted as proof.

set -e

echo "[BUILD] Running pre-deploy schema check..."
npx tsx scripts/pre-deploy-schema-check.ts

echo "[BUILD] Schema check passed. Running production build..."
npm run build
