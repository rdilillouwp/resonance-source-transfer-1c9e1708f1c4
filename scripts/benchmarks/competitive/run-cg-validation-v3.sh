#!/usr/bin/env bash
# Task #1967 — Convergence Gate validation run v3.
# Fixes applied: quality-gate nonGeneric/contextSpecific scoped to decision routes,
# temperature=0 for quality-gate LLM calls, "cannot be resolved" removed from
# REFUSAL_STRINGS.
#
# Collects fresh runs for 7 fixtures affected by the quality-gate fix:
#   grief-02, rel-01  (non-spec, previously withheld by false quality-gate failures)
#   biz-03, rel-03, grief-03, eth-02, eth-03  (spec fixtures)
#
# Copies 8 already-consistent non-spec fixtures from canonical dataset:
#   biz-01, biz-02, car-01, car-02, car-03, eth-01, grief-01, rel-02
set -euo pipefail

COMBINED_SRC="benchmarks/competitive/track2/task-1967-combined/t2a"
OUT_BASE="benchmarks/competitive/track2/task-1967-cg-val3"
T2A_DIR="${OUT_BASE}/t2a"
SCORE_SCRIPT="scripts/benchmarks/competitive/score-track2.ts"
COLLECT_SCRIPT="scripts/benchmarks/competitive/collect-track2.ts"
export OPENAI_COMPLETIONS_URL="http://localhost:1106/modelfarm/openai/chat/completions"

FRESH_FIXTURES=(grief-02 rel-01 biz-03 rel-03 grief-03 eth-02 eth-03)
COPY_FIXTURES=(biz-01 biz-02 car-01 car-02 car-03 eth-01 grief-01 rel-02)
INVITE_CODES=(BENCH-BASELINE BENCH-B1 BENCH-B2)

mkdir -p "${T2A_DIR}"

echo "=== Step 1: Copy 8 stable non-spec fixtures from canonical dataset ==="
for fixture in "${COPY_FIXTURES[@]}"; do
  for run in 1 2 3; do
    src="${COMBINED_SRC}/${fixture}--run-${run}.json"
    dst="${T2A_DIR}/${fixture}--run-${run}.json"
    if [[ -f "$src" ]]; then
      cp "$src" "$dst"
      echo "  copied: ${fixture}--run-${run}.json"
    else
      echo "  WARNING: source not found: $src"
    fi
  done
done

echo ""
echo "=== Step 2: Collect 3 fresh runs for each of the 7 target fixtures ==="
for fixture in "${FRESH_FIXTURES[@]}"; do
  for run in 1 2 3; do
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
echo "=== Step 3: Score combined dataset (direction + publication consistency) ==="
npx tsx "${SCORE_SCRIPT}" \
  --track t2a \
  --base "${OUT_BASE}"

echo ""
echo "=== Done ==="
