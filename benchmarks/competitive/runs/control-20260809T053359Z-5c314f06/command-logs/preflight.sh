#!/bin/bash
# Stage: preflight
# Run ID: control-20260809T053359Z-5c314f06
# Timestamp: 2026-08-09T05:33:59.538Z

npx tsx scripts/benchmarks/competitive/preflight-control-benchmark.ts \
  --base-url \
  https://urbanwolfprotocol.com \
  --invite-codes \
  BENCH-OC1,BENCH-OC2,BENCH-OC3 \
  --run-dir \
  /home/runner/workspace/benchmarks/competitive/runs/control-20260809T053359Z-5c314f06
