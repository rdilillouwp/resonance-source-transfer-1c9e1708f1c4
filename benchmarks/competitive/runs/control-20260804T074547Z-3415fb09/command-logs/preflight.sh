#!/bin/bash
# Stage: preflight
# Run ID: control-20260804T074547Z-3415fb09
# Timestamp: 2026-08-04T07:45:47.054Z

npx tsx scripts/benchmarks/competitive/preflight-control-benchmark.ts \
  --base-url \
  https://urbanwolfprotocol.com \
  --invite-codes \
  BENCH-B1,BENCH-B2,BENCH-B3 \
  --run-dir \
  /home/runner/workspace/benchmarks/competitive/runs/control-20260804T074547Z-3415fb09
