#!/bin/bash
# Stage: aggregation
# Run ID: control-20260809T023924Z-65bc8501
# Timestamp: 2026-08-09T04:59:36.848Z

npx tsx scripts/benchmarks/competitive/score-control-effectiveness.ts \
  --pairs \
  /home/runner/workspace/benchmarks/competitive/runs/control-20260809T023924Z-65bc8501/controlled-outputs \
  --output \
  /home/runner/workspace/benchmarks/competitive/runs/control-20260809T023924Z-65bc8501 \
  --run-id \
  control-20260809T023924Z-65bc8501
