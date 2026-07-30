#!/bin/bash
# Stage: collection
# Run ID: control-20260730T035351Z-f1015da8
# Timestamp: 2026-07-30T03:53:51.490Z

npx tsx scripts/benchmarks/competitive/collect-control-pairs.ts \
  --fixtures \
  dev \
  --model \
  gpt-4o \
  --provider \
  openai \
  --output \
  /home/runner/workspace/benchmarks/competitive/runs/control-20260730T035351Z-f1015da8/controlled-outputs \
  --invite-codes \
  1CD3F1A6CBB1,7348AD07D28A,0898D6EFAEEB \
  --repetitions \
  1 \
  --base-url \
  https://urbanwolfprotocol.com \
  --run-id \
  control-20260730T035351Z-f1015da8
