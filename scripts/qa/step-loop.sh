#!/usr/bin/env bash
# Step the harness multiple times. Usage: step-loop.sh <max_iters> [iter_timeout_s]
set -u
MAX="${1:-15}"
T="${2:-110}"
LOG="${LOG:-.local/qa/task1226-live-v2/_loop/step.log}"
mkdir -p "$(dirname "$LOG")"
echo "[step-loop] start $(date -u +%FT%TZ) max=$MAX timeout=$T" >> "$LOG"
for i in $(seq 1 "$MAX"); do
  echo "[step-loop] iter=$i ts=$(date -u +%FT%TZ)" >> "$LOG"
  timeout "$T" npx tsx scripts/qa/run-final-live-production-validation.ts >> "$LOG" 2>&1
  rc=$?
  echo "[step-loop] iter=$i rc=$rc" >> "$LOG"
  done_flag=$(python3 -c "import json,os; p='${QA_OUT_DIR:-.local/qa/task1226-live-v2}/_orchestrator.json'; o=json.load(open(p)); print('1' if o.get('done') else '0')" 2>/dev/null || echo 0)
  if [ "$done_flag" = "1" ]; then
    echo "[step-loop] DONE at iter=$i" >> "$LOG"
    break
  fi
done
echo "[step-loop] end $(date -u +%FT%TZ)" >> "$LOG"
