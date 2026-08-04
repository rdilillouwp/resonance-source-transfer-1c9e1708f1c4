#!/bin/bash
# Stage: preflight
# Run ID: control-20260804T065801Z-64ee0748
# Timestamp: 2026-08-04T06:58:01.113Z

npx tsx scripts/benchmarks/competitive/preflight-control-benchmark.ts \
  --base-url \
  https://urbanwolfprotocol.com \
  --invite-codes \
  BENCH-B1,BENCH-B2,BENCH-B3 \
  --run-dir \
  /home/runner/workspace/benchmarks/competitive/runs/control-20260804T065801Z-64ee0748
