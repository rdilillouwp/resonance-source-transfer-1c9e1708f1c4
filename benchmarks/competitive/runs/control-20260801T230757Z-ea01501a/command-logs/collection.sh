#!/bin/bash
# Stage: collection
# Run ID: control-20260801T230757Z-ea01501a
# Timestamp: 2026-08-01T23:09:26.437Z

npx tsx scripts/benchmarks/competitive/collect-control-pairs.ts \
  --fixtures \
  dev \
  --model \
  gpt-4o \
  --provider \
  openai \
  --output \
  /home/runner/workspace/benchmarks/competitive/runs/control-20260801T230757Z-ea01501a/controlled-outputs \
  --invite-codes \
  BENCH-B1,BENCH-B2,BENCH-B3 \
  --repetitions \
  1 \
  --base-url \
  https://urbanwolfprotocol.com \
  --run-id \
  control-20260801T230757Z-ea01501a
