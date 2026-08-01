#!/bin/bash
# Stage: preflight
# Run ID: control-20260801T212419Z-f2480df9
# Timestamp: 2026-08-01T21:24:19.116Z

npx tsx scripts/benchmarks/competitive/preflight-control-benchmark.ts \
  --base-url \
  https://urbanwolfprotocol.com \
  --invite-codes \
  BENCH-B1,BENCH-B2,BENCH-B3 \
  --run-dir \
  /home/runner/workspace/benchmarks/competitive/runs/control-20260801T212419Z-f2480df9
