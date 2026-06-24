---
name: T2A benchmark concurrency constraint
description: T2A with 15 concurrent sessions saturates the 8-slot queue and fails all sessions
---

## The Constraint

T2A benchmarks must be run at **≤5 concurrent sessions**, or sequentially, to avoid provider queue saturation.

**Why:** The AI queue has 8 concurrency slots with a 180s timeout per slot. With 15 concurrent sessions, queue depth reached 11–12 with slot-wait times of 42–60 seconds per call. OpenAI timeouts cascaded: each timeout triggered an Anthropic failover attempt, which also failed ("fetch failed"), burning two slots per failure. Sessions burned through retries and terminated with no output.

Observed in this run: all 15 T2A sessions failed (14 `failed`, 1 `completed_with_errors`), all producing canned or null output. Duration: 45–60+ minutes per session before failure.

## Log Rotation Artifact (NOT restarts)

`refresh_all_logs` creates a new timestamped log file on each call. Multiple log files do NOT indicate app restarts. The `run_id` field in each file is the authoritative indicator — if it's identical across files, the app ran continuously. Do not confuse log segments with process restarts.

## T2A Re-run Requirements

- Max concurrency: 5 sessions (use 5 invite codes)
- Or run fixtures sequentially (1 at a time, 3 runs each = 3 concurrent)
- Verify queue depth < 5 before starting a batch
- Hard-stop if consecutive pub=failed sessions exceed threshold
