#!/usr/bin/env bash
# Launcher for run-buyer-persona-safe.ts against localhost (Task #1571)
# Reads PREFAB_INVITE_CODES from .local/qa/bp-prefab-codes.json
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/../.." && pwd)"
PREFAB_FILE="$REPO_ROOT/.local/qa/bp-prefab-codes.json"

if [ ! -f "$PREFAB_FILE" ]; then
  echo "ERROR: $PREFAB_FILE not found. Run 'node -e ...' to regenerate." >&2
  exit 1
fi

PREFAB_CODES="$(cat "$PREFAB_FILE")"

if [ -z "${ADMIN_AUTH_TOKEN:-}" ]; then
  echo "[launch] ADMIN_AUTH_TOKEN not set — resolving from DB (auth_sessions for qa-safe-runner@test.local)..."
  ADMIN_AUTH_TOKEN="$(node -e "
const {Pool}=require('pg');
const p=new Pool({connectionString:process.env.DATABASE_URL});
p.query(\"SELECT s.token FROM auth_sessions s JOIN accounts a ON a.id=s.account_id WHERE a.email='qa-safe-runner@test.local' AND s.expires_at>NOW() ORDER BY s.created_at DESC LIMIT 1\")
.then(r=>{if(!r.rows[0]){process.stderr.write('ERROR: no active session for qa-safe-runner@test.local\n');p.end();process.exit(1);}process.stdout.write(r.rows[0].token);p.end();})
.catch(e=>{process.stderr.write(e.message+'\n');p.end();process.exit(1);});
" 2>&1)"
  if [ $? -ne 0 ] || [ -z "$ADMIN_AUTH_TOKEN" ]; then
    echo "ERROR: could not resolve ADMIN_AUTH_TOKEN from DB: $ADMIN_AUTH_TOKEN" >&2
    exit 1
  fi
  echo "[launch] Token resolved from DB (${#ADMIN_AUTH_TOKEN} chars)"
fi

exec env \
  BASE_URL="${BASE_URL:-http://localhost:5000}" \
  ADMIN_AUTH_TOKEN="$ADMIN_AUTH_TOKEN" \
  PREFAB_INVITE_CODES="$PREFAB_CODES" \
  SUBMIT_GAP_MS="${SUBMIT_GAP_MS:-4000}" \
  RETRY_WAIT_MS="10000" \
  POLL_TIMEOUT="900" \
  node --max-old-space-size=2048 node_modules/.bin/tsx scripts/qa/run-buyer-persona-safe.ts
