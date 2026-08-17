#!/usr/bin/env bash
# Task #1968 — Certification Rate validation run v4.
#
# Fixes applied (I, J, K, L):
#   Fix I: four_layer_enforcement_failed removed from isCertificationForbidden (timing race)
#   Fix J: epistemic_grounding_passed=false removed from isCertificationForbidden (timing race
#          + structurally inappropriate for non-empirical routes)
#   Fix K: structuralDegraded grounding condition scoped to isEmpiricalPrompt only (finalization-gate)
#   Fix L: quality_gate_degraded removed from isCertificationForbidden (timing race;
#          computeFinalizationGate already covers pre-finalization quality gate fires)
#
# Fresh collection for 7 fixtures:
#   biz-01, biz-02, car-01, car-02, car-03 — primary task targets (should certify)
#   grief-03, rel-03                        — currently inconsistent normative fixtures
#
# Copies 8 stable consistent fixtures from task-1967-cg-val3:
#   eth-01, eth-02, eth-03, biz-03, grief-01, grief-02, rel-01, rel-02
set -euo pipefail

COPY_SRC="benchmarks/competitive/track2/task-1967-cg-val3/t2a"
OUT_BASE="benchmarks/competitive/track2/task-1968-cert-rate"
T2A_DIR="${OUT_BASE}/t2a"
SCORE_SCRIPT="scripts/benchmarks/competitive/score-track2.ts"
COLLECT_SCRIPT="scripts/benchmarks/competitive/collect-track2.ts"
export OPENAI_COMPLETIONS_URL="http://localhost:1106/modelfarm/openai/chat/completions"

# Primary targets: business/career (should certify with Fix I/J/K/L)
# Normative inconsistents: grief-03, rel-03 (should become consistent)
FRESH_FIXTURES=(biz-01 biz-02 car-01 car-02 car-03 grief-03 rel-03)
# Already consistent; copy verbatim from task-1967-cg-val3
COPY_FIXTURES=(eth-01 eth-02 eth-03 biz-03 grief-01 grief-02 rel-01 rel-02)
INVITE_CODES=(BENCH-BASELINE BENCH-B1 BENCH-B2)

mkdir -p "${T2A_DIR}"

echo "=== Step 1: Copy 8 stable consistent fixtures from task-1967-cg-val3 ==="
for fixture in "${COPY_FIXTURES[@]}"; do
  for run in 1 2 3; do
    src="${COPY_SRC}/${fixture}--run-${run}.json"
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
