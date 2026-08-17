#!/usr/bin/env bash
# Usage: PROMPT_ID=p01-q1 PROMPT_TEXT="..." INVITE=... ./run-and-poll.sh
set -u
DIR=".local/qa/multi-persona-eval/${PROMPT_ID}"
rm -rf "$DIR" && mkdir -p "$DIR"
echo "$PROMPT_TEXT" > "$DIR/prompt.txt"

QA_INVITE_CODE="$INVITE" QA_PROMPT="$PROMPT_TEXT" QA_LABEL="$PROMPT_ID" QA_OUT_DIR="$DIR" \
  npx tsx scripts/qa/single-prompt-runner.ts > "$DIR/run.log" 2>&1 &
RPID=$!

# Wait up to 60s for sessionId in run.log
SID=""
for i in $(seq 1 60); do
  SID=$(grep -oE 'sessionId=[0-9]+' "$DIR/run.log" 2>/dev/null | head -1 | cut -d= -f2)
  [ -n "$SID" ] && break
  sleep 1
done
if [ -z "$SID" ]; then
  echo "FAIL no sessionId for $PROMPT_ID"
  kill $RPID 2>/dev/null
  tail -8 "$DIR/run.log"
  exit 1
fi
echo "$PROMPT_ID sid=$SID"

# Poll DB for terminal — fast via psql
STATUS=""
for i in $(seq 1 90); do
  STATUS=$(psql "$DATABASE_URL" -tA -c "SELECT status FROM sessions WHERE id=$SID")
  case "$STATUS" in
    completed|completed_with_errors|hardlocked|hardlocked_reviewable|knowledge_gap|cancelled|failed) break ;;
  esac
  sleep 2
done
echo "$PROMPT_ID terminal=$STATUS"

# Pull row data
psql "$DATABASE_URL" -tA -F $'\t' -c "SELECT publication_state, publication_reason_code FROM sessions WHERE id=$SID" > "$DIR/db-row.tsv"
psql "$DATABASE_URL" -tA -c "SELECT standard_output FROM sessions WHERE id=$SID" > "$DIR/standard-output.md"
echo "$SID" > "$DIR/session_id.txt"

# Kill runner if still alive
kill $RPID 2>/dev/null
echo "$PROMPT_ID DONE  pub=$(cut -f1 $DIR/db-row.tsv)"
