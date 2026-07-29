#!/bin/bash
# Stage: final_answer_quality
# Run ID: control-20260729T211228Z-ae5f5083
# Timestamp: 2026-07-29T22:03:34.604Z

npx tsx scripts/benchmarks/competitive/score-track1.ts \
  --inputs \
  benchmarks/competitive/runs/control-20260729T211228Z-ae5f5083/controlled-outputs \
  --output \
  benchmarks/competitive/runs/control-20260729T211228Z-ae5f5083/judge-a \
  --run-scope \
  official_full \
  --since \
  2026-07-22T22:03:34.603Z
