#!/bin/bash
# Stage: report
# Run ID: control-20260809T053359Z-5c314f06
# Timestamp: 2026-08-09T21:29:11.197Z

npx tsx scripts/benchmarks/competitive/report-control-effectiveness.ts \
  --summary \
  /home/runner/workspace/benchmarks/competitive/runs/control-20260809T053359Z-5c314f06/control-effectiveness/control-effectiveness-summary.json \
  --output \
  /home/runner/workspace/benchmarks/competitive/runs/control-20260809T053359Z-5c314f06/reports/CONTROL-EFFECTIVENESS-REPORT.md \
  --run-id \
  control-20260809T053359Z-5c314f06
