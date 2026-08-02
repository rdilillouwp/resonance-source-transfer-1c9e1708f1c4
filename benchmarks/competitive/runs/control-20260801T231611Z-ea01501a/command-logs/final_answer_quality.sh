#!/bin/bash
# Stage: final_answer_quality
# Run ID: control-20260801T231611Z-ea01501a
# Timestamp: 2026-08-01T23:49:27.367Z

npx tsx scripts/benchmarks/competitive/score-track1.ts \
  --inputs \
  /home/runner/workspace/benchmarks/competitive/runs/control-20260801T231611Z-ea01501a/controlled-outputs \
  --output \
  /home/runner/workspace/benchmarks/competitive/runs/control-20260801T231611Z-ea01501a/judge-a \
  --run-scope \
  official_full \
  --since \
  2026-07-25T23:49:27.366Z
