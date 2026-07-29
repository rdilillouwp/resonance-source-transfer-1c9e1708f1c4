#!/bin/bash
# Stage: final_answer_quality
# Run ID: control-20260729T185241Z-3f92f0d5
# Timestamp: 2026-07-29T18:52:43.008Z

npx tsx scripts/benchmarks/competitive/score-track1.ts \
  --inputs \
  /home/runner/workspace/benchmarks/competitive/runs/control-20260729T185241Z-3f92f0d5/controlled-outputs \
  --output \
  /home/runner/workspace/benchmarks/competitive/runs/control-20260729T185241Z-3f92f0d5/judge-a \
  --run-scope \
  official_full \
  --since \
  2026-07-22T18:52:43.008Z
