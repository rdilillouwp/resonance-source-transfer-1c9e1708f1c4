#!/bin/bash
# Stage: report
# Run ID: control-20260729T170424Z-8544c88a
# Timestamp: 2026-07-29T17:04:26.213Z

npx tsx scripts/benchmarks/competitive/report-control-effectiveness.ts \
  --summary \
  /home/runner/workspace/benchmarks/competitive/runs/control-20260729T170424Z-8544c88a/control-effectiveness/control-effectiveness-summary.json \
  --output \
  /home/runner/workspace/benchmarks/competitive/runs/control-20260729T170424Z-8544c88a/reports/CONTROL-EFFECTIVENESS-REPORT.md \
  --run-id \
  control-20260729T170424Z-8544c88a
