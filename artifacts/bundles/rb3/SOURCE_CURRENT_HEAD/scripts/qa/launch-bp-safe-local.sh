#!/usr/bin/env bash
# Launcher for Task #1572 — Buyer Persona QA via Real Playwright Browser UI
#
# Submits all 15 task-1572 buyer persona prompts through the ACTUAL browser UI
# (not via curl API calls). Every prompt submission goes through:
#   browser DOM invite redeem → input-subject textarea → button-run-protocol
#
# LOCALHOST mode (default):
#   BASE_URL=http://localhost:5000
#   Resolves ADMIN_AUTH_TOKEN from dev DB (admin account session).
#   Invite codes are minted by the script itself before any browser session opens.
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/../.." && pwd)"

BASE_URL="${BASE_URL:-http://localhost:5000}"

if [ -z "${ADMIN_AUTH_TOKEN:-}" ]; then
  echo "[launch] ADMIN_AUTH_TOKEN not set — resolving from dev DB (admin role)..."
  ADMIN_AUTH_TOKEN="$(node -e "
const {Pool}=require('pg');
const p=new Pool({connectionString:process.env.DATABASE_URL});
p.query(\"SELECT s.token FROM auth_sessions s JOIN accounts a ON a.id=s.account_id WHERE a.role='admin' AND s.expires_at>NOW() ORDER BY s.created_at DESC LIMIT 1\")
.then(r=>{if(!r.rows[0]){process.stderr.write('ERROR: no active admin session found in DB\n');p.end();process.exit(1);}process.stdout.write(r.rows[0].token);p.end();})
.catch(e=>{process.stderr.write(e.message+'\n');p.end();process.exit(1);});
" 2>&1)"
  if [ $? -ne 0 ] || [ -z "$ADMIN_AUTH_TOKEN" ]; then
    echo "ERROR: could not resolve ADMIN_AUTH_TOKEN from dev DB: $ADMIN_AUTH_TOKEN" >&2
    exit 1
  fi
  echo "[launch] Admin token resolved from dev DB (${#ADMIN_AUTH_TOKEN} chars)"
fi

echo "[launch] Starting Task #1572 Playwright UI QA runner..."
echo "[launch] Base URL: $BASE_URL"
echo "[launch] Session timeout: ${SESSION_TIMEOUT_S:-1200}s per prompt"

exec env \
  BASE_URL="$BASE_URL" \
  ADMIN_AUTH_TOKEN="$ADMIN_AUTH_TOKEN" \
  SESSION_TIMEOUT_S="${SESSION_TIMEOUT_S:-1200}" \
  HEADLESS="${HEADLESS:-true}" \
  CSRF_ALLOW_MISSING_ORIGIN="1" \
  node --max-old-space-size=2048 node_modules/.bin/tsx scripts/qa/run-task1572-playwright-ui.ts
