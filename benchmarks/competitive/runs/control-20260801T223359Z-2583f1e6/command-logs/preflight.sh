#!/bin/bash
# Stage: preflight
# Run ID: control-20260801T223359Z-2583f1e6
# Timestamp: 2026-08-01T22:33:59.547Z

npx tsx scripts/benchmarks/competitive/preflight-control-benchmark.ts \
  --base-url \
  https://urbanwolfprotocol.com \
  --invite-codes \
  BENCH-B1,BENCH-B2,BENCH-B3 \
  --run-dir \
  /home/runner/workspace/benchmarks/competitive/runs/control-20260801T223359Z-2583f1e6
