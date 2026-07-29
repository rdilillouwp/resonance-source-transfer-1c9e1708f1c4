#!/bin/bash
# Stage: aggregation
# Run ID: control-20260729T185241Z-3f92f0d5
# Timestamp: 2026-07-29T18:52:43.006Z

npx tsx scripts/benchmarks/competitive/score-control-effectiveness.ts \
  --pairs \
  /home/runner/workspace/benchmarks/competitive/runs/control-20260729T185241Z-3f92f0d5/controlled-outputs \
  --output \
  /home/runner/workspace/benchmarks/competitive/runs/control-20260729T185241Z-3f92f0d5 \
  --run-id \
  control-20260729T185241Z-3f92f0d5
