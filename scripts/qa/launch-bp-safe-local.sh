#!/usr/bin/env bash
# Launcher for run-buyer-persona-safe.ts (Task #1571)
#
# PRODUCTION mode (default once Publish migrates the schema):
#   BASE_URL=https://urbanwolfprotocol.com
#   Uses ADMIN_EMAIL + ADMIN_PASSWORD from env for login.
#   NOTE: Production currently returns 500 on all auth endpoints because the
#   deployed schema is missing the `is_admin` boolean column added in a later
#   migration.  Re-run after publishing to apply the migration.
#
# LOCALHOST mode (current working path):
#   BASE_URL=http://localhost:5000  (override or set as default below)
#   Reads ADMIN_AUTH_TOKEN from dev DB (qa-safe-runner@test.local session)
#   and PREFAB_INVITE_CODES from .local/qa/bp-prefab-codes.json.
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/../.." && pwd)"
PREFAB_FILE="$REPO_ROOT/.local/qa/bp-prefab-codes.json"

BASE_URL="${BASE_URL:-http://localhost:5000}"

if [ "$BASE_URL" = "http://localhost:5000" ]; then
  # ── Localhost mode ────────────────────────────────────────────────────────
  if [ ! -f "$PREFAB_FILE" ]; then
    echo "ERROR: $PREFAB_FILE not found. Regenerate pre-minted invite codes first." >&2
    exit 1
  fi
  PREFAB_CODES="$(cat "$PREFAB_FILE")"

  if [ -z "${ADMIN_AUTH_TOKEN:-}" ]; then
    echo "[launch] ADMIN_AUTH_TOKEN not set — resolving from dev DB..."
    ADMIN_AUTH_TOKEN="$(node -e "
const {Pool}=require('pg');
const p=new Pool({connectionString:process.env.DATABASE_URL});
p.query(\"SELECT s.token FROM auth_sessions s JOIN accounts a ON a.id=s.account_id WHERE a.email='qa-safe-runner@test.local' AND s.expires_at>NOW() ORDER BY s.created_at DESC LIMIT 1\")
.then(r=>{if(!r.rows[0]){process.stderr.write('ERROR: no active session for qa-safe-runner@test.local\n');p.end();process.exit(1);}process.stdout.write(r.rows[0].token);p.end();})
.catch(e=>{process.stderr.write(e.message+'\n');p.end();process.exit(1);});
" 2>&1)"
    if [ $? -ne 0 ] || [ -z "$ADMIN_AUTH_TOKEN" ]; then
      echo "ERROR: could not resolve ADMIN_AUTH_TOKEN from dev DB: $ADMIN_AUTH_TOKEN" >&2
      exit 1
    fi
    echo "[launch] Token resolved from dev DB (${#ADMIN_AUTH_TOKEN} chars)"
  fi

  exec env \
    BASE_URL="$BASE_URL" \
    ADMIN_AUTH_TOKEN="$ADMIN_AUTH_TOKEN" \
    PREFAB_INVITE_CODES="$PREFAB_CODES" \
    SUBMIT_GAP_MS="${SUBMIT_GAP_MS:-4000}" \
    RETRY_WAIT_MS="${RETRY_WAIT_MS:-30000}" \
    POLL_TIMEOUT="${POLL_TIMEOUT:-1800}" \
    node --max-old-space-size=2048 node_modules/.bin/tsx scripts/qa/run-buyer-persona-safe.ts
else
  # ── Production mode ───────────────────────────────────────────────────────
  # Requires ADMIN_EMAIL + ADMIN_PASSWORD in env.  VALIDATION_BYPASS_SECRET
  # must also be set so a fresh bypass token is computed for the egress IP.
  exec env \
    BASE_URL="$BASE_URL" \
    SUBMIT_GAP_MS="${SUBMIT_GAP_MS:-4000}" \
    RETRY_WAIT_MS="${RETRY_WAIT_MS:-30000}" \
    POLL_TIMEOUT="${POLL_TIMEOUT:-1800}" \
    node --max-old-space-size=2048 node_modules/.bin/tsx scripts/qa/run-buyer-persona-safe.ts
fi
