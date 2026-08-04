#!/bin/bash
# Stage: collection
# Run ID: control-20260804T065801Z-64ee0748
# Timestamp: 2026-08-04T06:59:50.522Z

npx tsx scripts/benchmarks/competitive/collect-control-pairs.ts \
  --fixtures \
  dev \
  --model \
  gpt-4o \
  --provider \
  openai \
  --output \
  /home/runner/workspace/benchmarks/competitive/runs/control-20260804T065801Z-64ee0748/controlled-outputs \
  --invite-codes \
  BENCH-B1,BENCH-B2,BENCH-B3 \
  --repetitions \
  1 \
  --base-url \
  https://urbanwolfprotocol.com \
  --run-id \
  control-20260804T065801Z-64ee0748
