#!/bin/bash
# Stage: preflight
# Run ID: control-20260729T205322Z-e3ba7ca4
# Timestamp: 2026-07-29T20:53:22.175Z

npx tsx scripts/benchmarks/competitive/preflight-control-benchmark.ts \
  --base-url \
  https://urbanwolfprotocol.com \
  --invite-codes \
  BENCH-BASELINE,BENCH-B1,BENCH-B2,BENCH-B3,BENCH-B4 \
  --run-dir \
  /home/runner/workspace/benchmarks/competitive/runs/control-20260729T205322Z-e3ba7ca4
