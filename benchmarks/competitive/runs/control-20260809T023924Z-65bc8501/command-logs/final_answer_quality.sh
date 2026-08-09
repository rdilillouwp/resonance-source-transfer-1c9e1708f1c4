#!/bin/bash
# Stage: final_answer_quality
# Run ID: control-20260809T023924Z-65bc8501
# Timestamp: 2026-08-09T05:02:03.507Z

npx tsx scripts/benchmarks/competitive/score-track1.ts \
  --inputs \
  /home/runner/workspace/benchmarks/competitive/runs/control-20260809T023924Z-65bc8501/controlled-outputs \
  --output \
  /home/runner/workspace/benchmarks/competitive/runs/control-20260809T023924Z-65bc8501/judge-a \
  --run-scope \
  official_full \
  --since \
  2026-08-02T05:02:03.507Z
