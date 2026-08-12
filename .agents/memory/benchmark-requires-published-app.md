---
name: Benchmark requires published app
description: Official benchmark MUST run against the deployed production URL — never localhost. Non-negotiable prerequisite.
---

# ⛔ Official Benchmark Requires a Published App — NEVER Localhost

## The Rule
The official control benchmark (`benchmark-official-part1`) MUST run against the **published production URL**, not `http://localhost:5000`.

**Why:** Dev results don't reflect production behavior (different env, different flag states, different API routing). Results collected against localhost are invalid and cannot be used.

**How to apply:** Before starting ANY official benchmark run:
1. Confirm the app is published (check deployment skill / production URL)
2. Update `--base-url` in the benchmark command to the production URL
3. Only then start the workflow

If the app is NOT published → stop, tell the user, suggest they publish first. Do NOT start the benchmark.

**Why this matters:** Failing to check this wasted 2.5 hours on 2026-08-12 running canary + collection against localhost. The sessions collected were discarded.
