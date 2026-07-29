#!/bin/bash
# Stage: predictive_validity
# Run ID: control-20260729T170424Z-8544c88a
# Timestamp: 2026-07-29T17:04:26.212Z

npx tsx scripts/benchmarks/competitive/score-pv.ts \
  --inputs \
  /home/runner/workspace/benchmarks/competitive/runs/control-20260729T170424Z-8544c88a/controlled-outputs \
  --output \
  /home/runner/workspace/benchmarks/competitive/runs/control-20260729T170424Z-8544c88a/reports/predictive-validity-results.json \
  --run-id \
  control-20260729T170424Z-8544c88a
