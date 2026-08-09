#!/bin/bash
# Stage: collection
# Run ID: control-20260809T023924Z-65bc8501
# Timestamp: 2026-08-09T02:58:36.843Z

npx tsx scripts/benchmarks/competitive/collect-control-pairs.ts \
  --fixtures \
  dev \
  --model \
  gpt-4o \
  --provider \
  openai \
  --output \
  /home/runner/workspace/benchmarks/competitive/runs/control-20260809T023924Z-65bc8501/controlled-outputs \
  --invite-codes \
  BENCH-OC1,BENCH-OC2,BENCH-OC3 \
  --repetitions \
  1 \
  --base-url \
  https://urbanwolfprotocol.com \
  --run-id \
  control-20260809T023924Z-65bc8501
