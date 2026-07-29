#!/bin/bash
# Stage: collection
# Run ID: control-20260729T193355Z-607962a0
# Timestamp: 2026-07-29T19:35:42.152Z

npx tsx scripts/benchmarks/competitive/collect-control-pairs.ts \
  --fixtures \
  dev \
  --model \
  gpt-4o \
  --provider \
  openai \
  --output \
  /home/runner/workspace/benchmarks/competitive/runs/control-20260729T193355Z-607962a0/controlled-outputs \
  --invite-codes \
  BENCH-BASELINE,BENCH-B1,BENCH-B2,BENCH-B3,BENCH-B4 \
  --repetitions \
  3 \
  --base-url \
  https://urbanwolfprotocol.com \
  --run-id \
  control-20260729T193355Z-607962a0
