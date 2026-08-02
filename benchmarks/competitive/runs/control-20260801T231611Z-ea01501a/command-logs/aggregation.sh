#!/bin/bash
# Stage: aggregation
# Run ID: control-20260801T231611Z-ea01501a
# Timestamp: 2026-08-01T23:49:13.738Z

npx tsx scripts/benchmarks/competitive/score-control-effectiveness.ts \
  --pairs \
  /home/runner/workspace/benchmarks/competitive/runs/control-20260801T231611Z-ea01501a/controlled-outputs \
  --output \
  /home/runner/workspace/benchmarks/competitive/runs/control-20260801T231611Z-ea01501a \
  --run-id \
  control-20260801T231611Z-ea01501a
