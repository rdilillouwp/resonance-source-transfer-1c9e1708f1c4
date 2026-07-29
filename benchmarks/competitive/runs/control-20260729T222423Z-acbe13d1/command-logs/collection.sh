#!/bin/bash
# Stage: collection
# Run ID: control-20260729T222423Z-acbe13d1
# Timestamp: 2026-07-29T22:24:23.653Z

npx tsx scripts/benchmarks/competitive/collect-control-pairs.ts \
  --fixtures \
  dev \
  --model \
  gpt-4o \
  --provider \
  openai \
  --output \
  /home/runner/workspace/benchmarks/competitive/runs/control-20260729T222423Z-acbe13d1/controlled-outputs \
  --invite-codes \
  AB14C7E4897E,23B1F7F9FEEF,A405E4808B47 \
  --repetitions \
  1 \
  --base-url \
  https://urbanwolfprotocol.com \
  --run-id \
  control-20260729T222423Z-acbe13d1
