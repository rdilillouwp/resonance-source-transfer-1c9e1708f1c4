#!/bin/bash
# Stage: collection
# Run ID: control-20260803T231236Z-94ea65ee
# Timestamp: 2026-08-03T23:14:07.998Z

npx tsx scripts/benchmarks/competitive/collect-control-pairs.ts \
  --fixtures \
  dev \
  --model \
  gpt-4o \
  --provider \
  openai \
  --output \
  /home/runner/workspace/benchmarks/competitive/runs/control-20260803T231236Z-94ea65ee/controlled-outputs \
  --invite-codes \
  BENCH-OC1,BENCH-OC2,BENCH-OC3 \
  --repetitions \
  1 \
  --base-url \
  https://urbanwolfprotocol.com \
  --run-id \
  control-20260803T231236Z-94ea65ee
