#!/bin/bash
# Stage: collection
# Run ID: control-20260729T211228Z-ae5f5083
# Timestamp: 2026-07-29T22:01:50.336Z

npx tsx scripts/benchmarks/competitive/collect-control-pairs.ts \
  --fixtures \
  dev \
  --model \
  gpt-4o \
  --provider \
  openai \
  --output \
  benchmarks/competitive/runs/control-20260729T211228Z-ae5f5083/controlled-outputs \
  --invite-codes \
  BENCH-BASELINE \
  --repetitions \
  1 \
  --base-url \
  https://urbanwolfprotocol.com \
  --run-id \
  control-20260729T211228Z-ae5f5083
