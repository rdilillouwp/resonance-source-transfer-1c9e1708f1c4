#!/bin/bash
# Stage: aggregation
# Run ID: control-20260729T170424Z-8544c88a
# Timestamp: 2026-07-29T17:04:26.203Z

npx tsx scripts/benchmarks/competitive/score-control-effectiveness.ts \
  --pairs \
  /home/runner/workspace/benchmarks/competitive/runs/control-20260729T170424Z-8544c88a/controlled-outputs \
  --output \
  /home/runner/workspace/benchmarks/competitive/runs/control-20260729T170424Z-8544c88a \
  --run-id \
  control-20260729T170424Z-8544c88a
