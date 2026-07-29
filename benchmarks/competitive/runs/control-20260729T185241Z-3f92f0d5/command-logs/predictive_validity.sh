#!/bin/bash
# Stage: predictive_validity
# Run ID: control-20260729T185241Z-3f92f0d5
# Timestamp: 2026-07-29T18:52:43.010Z

npx tsx scripts/benchmarks/competitive/score-pv.ts \
  --inputs \
  /home/runner/workspace/benchmarks/competitive/runs/control-20260729T185241Z-3f92f0d5/controlled-outputs \
  --output \
  /home/runner/workspace/benchmarks/competitive/runs/control-20260729T185241Z-3f92f0d5/reports/predictive-validity-results.json \
  --run-id \
  control-20260729T185241Z-3f92f0d5
