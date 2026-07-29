#!/bin/bash
# Stage: report
# Run ID: control-20260729T211228Z-ae5f5083
# Timestamp: 2026-07-29T22:03:55.826Z

npx tsx scripts/benchmarks/competitive/report-control-effectiveness.ts \
  --summary \
  benchmarks/competitive/runs/control-20260729T211228Z-ae5f5083/control-effectiveness/control-effectiveness-summary.json \
  --output \
  benchmarks/competitive/runs/control-20260729T211228Z-ae5f5083/reports/CONTROL-EFFECTIVENESS-REPORT.md \
  --run-id \
  control-20260729T211228Z-ae5f5083
