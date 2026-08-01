#!/bin/bash
# Stage: collection
# Run ID: control-20260801T212419Z-f2480df9
# Timestamp: 2026-08-01T21:25:48.186Z

npx tsx scripts/benchmarks/competitive/collect-control-pairs.ts \
  --fixtures \
  dev \
  --model \
  gpt-4o \
  --provider \
  openai \
  --output \
  /home/runner/workspace/benchmarks/competitive/runs/control-20260801T212419Z-f2480df9/controlled-outputs \
  --invite-codes \
  BENCH-B1,BENCH-B2,BENCH-B3 \
  --repetitions \
  1 \
  --base-url \
  https://urbanwolfprotocol.com \
  --run-id \
  control-20260801T212419Z-f2480df9
