#!/usr/bin/env bash
set -u
# pipefail so the per-prompt RC reflects the runner's exit code, not `tail`'s.
set -o pipefail

# Run the seven-prompt-runner ONE prompt per child process.  Each child gets
# a fresh chromium-headless-shell, so a browser crash on one prompt cannot
# poison the next.  The wrapper logs each prompt result line-by-line and
# always continues — failed prompts still produce a prompt-N.json with
# errors[] populated by the runner's outer catch.

export DELIVERY_TIERS_V1=1
export BENCH_INVITE_CODE=BETA35
export QA_BASE_URL="${QA_BASE_URL:-http://127.0.0.1:5000}"
# Runner reads QA_INVITE_CODE (not QA_INVITE). Accept either env name from
# the caller for ergonomic reasons but always export the canonical name the
# runner consumes.
export QA_INVITE_CODE="${QA_INVITE_CODE:-${QA_INVITE:-QA7-YVQPMI}}"
export QA_INVITE="$QA_INVITE_CODE"

LOG_FILE=".local/qa/seven-prompt/runner.log"
mkdir -p .local/qa/seven-prompt

echo "[wrapper] starting at $(date -u)" | tee -a "$LOG_FILE"
for N in 1 2 3 4 5 6 7; do
  echo "[wrapper] === prompt $N start $(date -u +%H:%M:%S) ===" | tee -a "$LOG_FILE"
  QA_PROMPT_FILTER="$N" timeout --signal=KILL 240s \
    npx tsx scripts/qa/seven-prompt-runner.ts 2>&1 \
    | tee -a "$LOG_FILE" | tail -3
  rc=$?
  echo "[wrapper] === prompt $N end rc=$rc $(date -u +%H:%M:%S) ===" | tee -a "$LOG_FILE"
done
echo "[wrapper] all prompts attempted at $(date -u)" | tee -a "$LOG_FILE"
