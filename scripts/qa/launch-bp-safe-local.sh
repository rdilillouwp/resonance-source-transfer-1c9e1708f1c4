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

exec env \
  BASE_URL="http://localhost:5000" \
  ADMIN_AUTH_TOKEN="a9bfbd94afe42f78a0cda092a0560dd41617802175bfd3abb202b2df2bf77356" \
  PREFAB_INVITE_CODES="$PREFAB_CODES" \
  SUBMIT_GAP_MS="2000" \
  RETRY_WAIT_MS="10000" \
  POLL_TIMEOUT="900" \
  node --max-old-space-size=2048 node_modules/.bin/tsx scripts/qa/run-buyer-persona-safe.ts
