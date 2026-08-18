#!/bin/sh
# Deployment build wrapper — requires both exact migration receipts and a
# fresh exact-source deployment approval minted by the full readiness run.
# The approval verification is offline: it validates receipt and canary bytes
# without spending credits or rerunning a live canary during the build.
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

echo "[BUILD] Verifying exact-HEAD deployment approval..."
npx tsx scripts/verify-deployment-approval.ts

echo "[BUILD] Approval and schema checks passed. Running production build..."
npm run build

echo "[BUILD] Re-verifying approval after build..."
npx tsx scripts/verify-deployment-approval.ts
