---
name: Benchmark wall-time reconstruction
description: How to distinguish actual benchmark activity from delayed terminal-receipt repairs in persisted telemetry.
---

Treat `terminal_committed_at` as a delivery/receipt timestamp, not automatically as benchmark runtime completion. Historical repair passes can write it hours, days, or weeks after phase execution ceased.

**Why:** Aggregating `terminal_committed_at - created_at` converts post-hoc repair into fictitious benchmark occupancy and produces misleading multi-day wall times.

**How to apply:** Report an activity-window end separately, using the latest durable phase progress and non-repair runtime audit event. Label later recovery, watchdog, finalization, and terminal-receipt events explicitly. Benchmark table runs aggregate results; the synthetic-session link is `benchmark_results.pipeline_session_id`, while public BENCH-invite sessions do not have a general benchmark-run foreign key.