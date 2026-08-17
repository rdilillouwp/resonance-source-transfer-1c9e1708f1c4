#!/bin/bash
# Loop the step-style harness until orchestrator marks done. Writes per-iter
# log + final summary so the agent can poll status without blocking.
set -u
OUT_DIR="${QA_OUT_DIR:-.local/qa/task1226-live-v2}"
LOG_DIR="$OUT_DIR/_loop"
mkdir -p "$LOG_DIR"
echo "[loop] start $(date -u +%FT%TZ)" >> "$LOG_DIR/loop.log"
ITER=0
MAX_ITER=80
while [ "$ITER" -lt "$MAX_ITER" ]; do
  ITER=$((ITER+1))
  TS=$(date -u +%FT%TZ)
  echo "[loop] iter=$ITER ts=$TS" >> "$LOG_DIR/loop.log"
  timeout 110 npx tsx scripts/qa/run-final-live-production-validation.ts \
    >> "$LOG_DIR/iter-$ITER.log" 2>&1
  # Check done flag
  DONE=$(python3 -c "import json,sys; print(json.load(open('$OUT_DIR/_orchestrator.json')).get('done', False))" 2>/dev/null || echo False)
  echo "[loop] iter=$ITER done=$DONE" >> "$LOG_DIR/loop.log"
  if [ "$DONE" = "True" ]; then
    echo "[loop] DONE after iter=$ITER" >> "$LOG_DIR/loop.log"
    break
  fi
  sleep 1
done
echo "[loop] exit at iter=$ITER $(date -u +%FT%TZ)" >> "$LOG_DIR/loop.log"
