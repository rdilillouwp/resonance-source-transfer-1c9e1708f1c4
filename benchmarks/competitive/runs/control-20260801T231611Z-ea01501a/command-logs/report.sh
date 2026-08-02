#!/bin/bash
# Stage: report
# Run ID: control-20260801T231611Z-ea01501a
# Timestamp: 2026-08-01T23:49:28.800Z

npx tsx scripts/benchmarks/competitive/report-control-effectiveness.ts \
  --summary \
  /home/runner/workspace/benchmarks/competitive/runs/control-20260801T231611Z-ea01501a/control-effectiveness/control-effectiveness-summary.json \
  --output \
  /home/runner/workspace/benchmarks/competitive/runs/control-20260801T231611Z-ea01501a/reports/CONTROL-EFFECTIVENESS-REPORT.md \
  --run-id \
  control-20260801T231611Z-ea01501a
