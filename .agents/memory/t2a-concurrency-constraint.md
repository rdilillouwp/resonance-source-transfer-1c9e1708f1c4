---
name: T2A benchmark concurrency constraint
description: T2A with 15 concurrent sessions saturates the 8-slot queue and causes high canned-envelope rates
---

## The Constraint

T2A benchmarks must be run at **≤5 concurrent sessions**, or sequentially, to avoid provider queue saturation.

**Why:** The AI queue has 8 concurrency slots with a 180s timeout per slot. With 15 concurrent sessions, queue depth reached 11–12 with slot-wait times of 42–60 seconds per call. OpenAI timeouts cascaded: each timeout triggered an Anthropic failover attempt, which also failed ("fetch failed"), burning two slots per failure. Sessions burned through retries and terminated with no output.

Post-2158 run: 7/15 canned (46.7%) — stochastic failures on rel-01, rel-02, grief-03. biz-03 was 3/3 canned (22-min durations) — see below.

## biz-03 Systematic Canning

The biz-03 T2A fixture ("I've been offered a contract to build a product for a competitor in exchange for $200K...") is **systematically canned 3/3** across all post-2158 runs (22-min durations before producing canned envelope). This is different from random rate-limit stochastic failures:

- grief-01 (PAR grief route): 0/3 canned — clean
- grief-03: 1/3 canned (stochastic)
- biz-03: 3/3 canned (systematic)

**Likely cause:** biz-03 is a business_strategic domain prompt involving competitive ethics ("helping a competitor"). The publication gate or finalization gate may be blocking it consistently. Investigate if biz-03 canning persists at low concurrency.

## Log Rotation Artifact (NOT restarts)

`refresh_all_logs` creates a new timestamped log file on each call. Multiple log files do NOT indicate app restarts. The `run_id` field in each file is the authoritative indicator — if it's identical across files, the app ran continuously. Do not confuse log segments with process restarts.

## T2A Re-run Requirements

- Max concurrency: 5 sessions (use 5 invite codes)
- Or run fixtures sequentially (1 at a time, 3 runs each = 3 concurrent)
- Verify queue depth < 5 before starting a batch
- Hard-stop if consecutive pub=failed sessions exceed threshold
- T2A scorer classifies consistency by pub_state only — good outputs collected via timed-out polls have pub_state=null (same appearance as canned); diagnose actual canned by output file size (canned = ~1495 chars)
