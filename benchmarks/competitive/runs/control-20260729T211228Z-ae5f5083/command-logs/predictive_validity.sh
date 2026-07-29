#!/bin/bash
# Stage: predictive_validity
# Run ID: control-20260729T211228Z-ae5f5083
# Timestamp: 2026-07-29T22:03:35.705Z

npx tsx scripts/benchmarks/competitive/score-pv.ts \
  --inputs \
  benchmarks/competitive/runs/control-20260729T211228Z-ae5f5083/controlled-outputs \
  --output \
  benchmarks/competitive/runs/control-20260729T211228Z-ae5f5083/reports/predictive-validity-results.json \
  --run-id \
  control-20260729T211228Z-ae5f5083
