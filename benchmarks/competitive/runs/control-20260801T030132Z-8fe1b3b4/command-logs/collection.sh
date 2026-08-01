#!/bin/bash
# Stage: collection
# Run ID: control-20260801T030132Z-8fe1b3b4
# Timestamp: 2026-08-01T06:55:53.701Z

npx tsx scripts/benchmarks/competitive/collect-control-pairs.ts \
  --fixtures \
  dev \
  --model \
  gpt-4o \
  --provider \
  openai \
  --output \
  /home/runner/workspace/benchmarks/competitive/runs/control-20260801T030132Z-8fe1b3b4/controlled-outputs \
  --invite-codes \
  BENCH-B1,BENCH-B2,BENCH-B3 \
  --repetitions \
  1 \
  --base-url \
  https://urbanwolfprotocol.com \
  --run-id \
  control-20260801T030132Z-8fe1b3b4
