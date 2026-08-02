#!/bin/bash
# Stage: collection
# Run ID: control-20260802T002224Z-a5bfe050
# Timestamp: 2026-08-02T00:23:52.127Z

npx tsx scripts/benchmarks/competitive/collect-control-pairs.ts \
  --fixtures \
  dev \
  --model \
  gpt-4o \
  --provider \
  openai \
  --output \
  /home/runner/workspace/benchmarks/competitive/runs/control-20260802T002224Z-a5bfe050/controlled-outputs \
  --invite-codes \
  1CD3F1A6CBB1,7348AD07D28A,0898D6EFAEEB \
  --repetitions \
  1 \
  --base-url \
  https://urbanwolfprotocol.com \
  --run-id \
  control-20260802T002224Z-a5bfe050
