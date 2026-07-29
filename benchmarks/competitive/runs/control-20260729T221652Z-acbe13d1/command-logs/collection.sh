#!/bin/bash
# Stage: collection
# Run ID: control-20260729T221652Z-acbe13d1
# Timestamp: 2026-07-29T22:16:52.241Z

npx tsx scripts/benchmarks/competitive/collect-control-pairs.ts \
  --fixtures \
  dev \
  --model \
  gpt-4o \
  --provider \
  openai \
  --output \
  /home/runner/workspace/benchmarks/competitive/runs/control-20260729T221652Z-acbe13d1/controlled-outputs \
  --invite-codes \
  BENCH-BASELINE,AB14C7E4897E,23B1F7F9FEEF \
  --repetitions \
  1 \
  --base-url \
  https://urbanwolfprotocol.com \
  --run-id \
  control-20260729T221652Z-acbe13d1
