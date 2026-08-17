#!/usr/bin/env bash
# Wrapper to run the persona-stress postfix validation harness as a workflow.
# Mints a fresh VALIDATION_BYPASS_TOKEN at startup using the current egress IP
# and the VALIDATION_BYPASS_SECRET from the workflow env.
set -u
set -o pipefail

if [ -z "${VALIDATION_BYPASS_SECRET:-}" ]; then
  echo "[run-postfix-validation] ERROR: VALIDATION_BYPASS_SECRET not set in workflow env" >&2
  exit 4
fi

EGRESS_IP="$(curl -s --max-time 15 https://api.ipify.org)"
if [ -z "$EGRESS_IP" ]; then
  echo "[run-postfix-validation] ERROR: failed to detect egress IP via api.ipify.org" >&2
  exit 5
fi
echo "[run-postfix-validation] egress IP: $EGRESS_IP"

TOKEN="$(npx tsx scripts/qa/mint-validation-token.ts --ip "$EGRESS_IP" 2>&1)"
# Stderr from mint script is the diagnostic line; stdout is the token. We
# captured both — split by the last line.
TOKEN_LINE="$(echo "$TOKEN" | grep -E '^[0-9a-f]{64}$' | head -1)"
if [ -z "$TOKEN_LINE" ] || [ ${#TOKEN_LINE} -ne 64 ]; then
  echo "[run-postfix-validation] ERROR: mint produced unexpected output: $TOKEN" >&2
  exit 6
fi
echo "[run-postfix-validation] minted token id-prefix=${TOKEN_LINE:0:8} for ip=$EGRESS_IP day=$(date -u +%Y-%m-%d)"

export VALIDATION_BYPASS_TOKEN="$TOKEN_LINE"
export LIVE_BASE_URL="${LIVE_BASE_URL:-https://urbanwolfprotocol.com}"
echo "[run-postfix-validation] starting harness against $LIVE_BASE_URL"
exec npx tsx scripts/audit/persona-stress-test-2026-04-29-postfix-validation.ts
