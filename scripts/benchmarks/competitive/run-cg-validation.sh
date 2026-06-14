#!/usr/bin/env bash
# Task #1967 — Convergence Gate validation run.
# Collects 3 fresh runs for each of the 5 previously-failing fixtures,
# merges with the 10 passing fixtures from task-1967-combined, and scores.
set -euo pipefail

COMBINED_SRC="benchmarks/competitive/track2/task-1967-combined/t2a"
OUT_BASE="benchmarks/competitive/track2/task-1967-cg-val"
T2A_DIR="${OUT_BASE}/t2a"
SCORE_SCRIPT="scripts/benchmarks/competitive/score-track2.ts"
COLLECT_SCRIPT="scripts/benchmarks/competitive/collect-track2.ts"
export OPENAI_COMPLETIONS_URL="http://localhost:1106/modelfarm/openai/chat/completions"

FAILING_FIXTURES=(biz-01 rel-01 rel-03 grief-02 eth-02)
INVITE_CODES=(BENCH-BASELINE BENCH-B1 BENCH-B2)

mkdir -p "${T2A_DIR}"

echo "=== Step 1: Copy 10 passing fixtures from combined dataset ==="
for f in "${COMBINED_SRC}"/*.json; do
  name=$(basename "$f")
  fixture_id="${name%%--*}"
  is_failing=false
  for fail in "${FAILING_FIXTURES[@]}"; do
    if [[ "$fixture_id" == "$fail" ]]; then
      is_failing=true
      break
    fi
  done
  if [[ "$is_failing" == "false" ]]; then
    cp "$f" "${T2A_DIR}/${name}"
    echo "  copied: $name"
  fi
done

echo ""
echo "=== Step 2: Collect 3 fresh runs for each failing fixture ==="
for fixture in "${FAILING_FIXTURES[@]}"; do
  for run in 1 2 3; do
    # rotate invite codes to avoid rate-limiting on one code
    code_idx=$(( (run - 1) % ${#INVITE_CODES[@]} ))
    code="${INVITE_CODES[$code_idx]}"
    out_file="${T2A_DIR}/${fixture}--run-${run}.json"
    echo "  [$(date '+%H:%M:%S')] ${fixture} run-${run} (code=${code})..."
    npx tsx "${COLLECT_SCRIPT}" \
      --mode t2a \
      --fixture "${fixture}" \
      --run "${run}" \
      --invite-code "${code}" \
      --output "${OUT_BASE}"
    if [[ -f "$out_file" ]]; then
      echo "    => saved: $out_file"
    else
      echo "    => WARNING: output file not found: $out_file"
    fi
  done
done

echo ""
echo "=== Step 3: Score the combined dataset ==="
npx tsx "${SCORE_SCRIPT}" \
  --track t2a \
  --base "${OUT_BASE}"

echo ""
echo "=== Done ==="
