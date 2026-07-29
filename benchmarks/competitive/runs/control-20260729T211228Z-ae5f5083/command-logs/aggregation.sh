#!/bin/bash
# Stage: aggregation
# Run ID: control-20260729T211228Z-ae5f5083
# Timestamp: 2026-07-29T22:03:33.727Z

npx tsx scripts/benchmarks/competitive/score-control-effectiveness.ts \
  --pairs \
  benchmarks/competitive/runs/control-20260729T211228Z-ae5f5083/controlled-outputs \
  --output \
  benchmarks/competitive/runs/control-20260729T211228Z-ae5f5083 \
  --run-id \
  control-20260729T211228Z-ae5f5083
