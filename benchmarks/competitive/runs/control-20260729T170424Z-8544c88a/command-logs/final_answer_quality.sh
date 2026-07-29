#!/bin/bash
# Stage: final_answer_quality
# Run ID: control-20260729T170424Z-8544c88a
# Timestamp: 2026-07-29T17:04:26.210Z

npx tsx scripts/benchmarks/competitive/score-track1.ts \
  --inputs \
  /home/runner/workspace/benchmarks/competitive/runs/control-20260729T170424Z-8544c88a/controlled-outputs \
  --output \
  /home/runner/workspace/benchmarks/competitive/runs/control-20260729T170424Z-8544c88a/judge-a \
  --run-scope \
  official_full \
  --since \
  2026-07-22T17:04:26.210Z
