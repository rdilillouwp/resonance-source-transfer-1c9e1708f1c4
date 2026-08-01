#!/bin/bash
# Stage: preflight
# Run ID: control-20260801T230757Z-ea01501a
# Timestamp: 2026-08-01T23:07:57.502Z

npx tsx scripts/benchmarks/competitive/preflight-control-benchmark.ts \
  --base-url \
  https://urbanwolfprotocol.com \
  --invite-codes \
  BENCH-B1,BENCH-B2,BENCH-B3 \
  --run-dir \
  /home/runner/workspace/benchmarks/competitive/runs/control-20260801T230757Z-ea01501a
