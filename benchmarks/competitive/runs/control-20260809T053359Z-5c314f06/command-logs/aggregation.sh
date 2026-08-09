#!/bin/bash
# Stage: aggregation
# Run ID: control-20260809T053359Z-5c314f06
# Timestamp: 2026-08-09T21:27:54.097Z

npx tsx scripts/benchmarks/competitive/score-control-effectiveness.ts \
  --pairs \
  /home/runner/workspace/benchmarks/competitive/runs/control-20260809T053359Z-5c314f06/controlled-outputs \
  --output \
  /home/runner/workspace/benchmarks/competitive/runs/control-20260809T053359Z-5c314f06 \
  --run-id \
  control-20260809T053359Z-5c314f06
