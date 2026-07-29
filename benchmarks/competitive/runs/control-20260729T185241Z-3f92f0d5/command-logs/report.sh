#!/bin/bash
# Stage: report
# Run ID: control-20260729T185241Z-3f92f0d5
# Timestamp: 2026-07-29T18:52:43.011Z

npx tsx scripts/benchmarks/competitive/report-control-effectiveness.ts \
  --summary \
  /home/runner/workspace/benchmarks/competitive/runs/control-20260729T185241Z-3f92f0d5/control-effectiveness/control-effectiveness-summary.json \
  --output \
  /home/runner/workspace/benchmarks/competitive/runs/control-20260729T185241Z-3f92f0d5/reports/CONTROL-EFFECTIVENESS-REPORT.md \
  --run-id \
  control-20260729T185241Z-3f92f0d5
