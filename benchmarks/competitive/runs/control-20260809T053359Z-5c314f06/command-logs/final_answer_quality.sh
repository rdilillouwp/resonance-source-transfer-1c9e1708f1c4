#!/bin/bash
# Stage: final_answer_quality
# Run ID: control-20260809T053359Z-5c314f06
# Timestamp: 2026-08-09T21:29:10.025Z

npx tsx scripts/benchmarks/competitive/score-track1.ts \
  --inputs \
  /home/runner/workspace/benchmarks/competitive/runs/control-20260809T053359Z-5c314f06/controlled-outputs \
  --output \
  /home/runner/workspace/benchmarks/competitive/runs/control-20260809T053359Z-5c314f06/judge-a \
  --run-scope \
  official_full \
  --since \
  2026-08-02T21:29:10.024Z
