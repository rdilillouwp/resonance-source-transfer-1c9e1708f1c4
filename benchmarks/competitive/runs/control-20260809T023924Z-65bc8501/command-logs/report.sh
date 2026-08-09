#!/bin/bash
# Stage: report
# Run ID: control-20260809T023924Z-65bc8501
# Timestamp: 2026-08-09T05:02:04.669Z

npx tsx scripts/benchmarks/competitive/report-control-effectiveness.ts \
  --summary \
  /home/runner/workspace/benchmarks/competitive/runs/control-20260809T023924Z-65bc8501/control-effectiveness/control-effectiveness-summary.json \
  --output \
  /home/runner/workspace/benchmarks/competitive/runs/control-20260809T023924Z-65bc8501/reports/CONTROL-EFFECTIVENESS-REPORT.md \
  --run-id \
  control-20260809T023924Z-65bc8501
