---
name: Benchmark official run blockers
description: Known blockers and fixes for running the official control benchmark against production (urbanwolfprotocol.com)
---

# Official Control Benchmark — Production Blockers & Fixes

## Blocker 1: Production rate limit (publicRunRateLimit)

**Rule:** `publicRunRateLimit` allows 20 POST /api/public/run per 15-min window per IP. The Replit egress IP is shared and not whitelisted by default.

**Fix applied (deployed):** `server/routes.ts` — `skipIf` function extended to check `verifyValidationBypass(req)`. The HMAC token is auto-minted in the collector via `collect-control-pairs.ts` using `VALIDATION_BYPASS_SECRET`. Deployed to production via Task #2671.

**Safe concurrency:** 3 codes = concurrency 3 (well under rate limit even for fast sessions).

## Blocker 2: Stuck `in_progress` sessions blocking new runs

**Rule:** `storage.findActiveSessionByUserSession` checks `status IN ('in_progress', 'running', 'finalizing')`. If a session for an invite code's user is in any of these states, POST /api/public/run returns 409.

**Fix:** Force-fail via `POST /api/admin/sessions/:id/force-fail` with body `{"reason":"..."}`. WITHOUT a body, it silently no-ops.

**Best practice:** Use fresh invite codes for each benchmark run to avoid prior-session collisions.

## Blocker 3: Invite code contamination

**Retired codes (never reuse):**
- `BENCH-BASELINE` — stuck sessions 2714/2715
- `AB14C7E4897E` (B1), `23B1F7F9FEEF` (B2), `A405E4808B47` (B3), `BA13C08FB5CA` (B4) — sessions from earlier runs

**Active codes (C-series, created 2026-07-29):**
- `1CD3F1A6CBB1` (id=1128, label=Benchmark slot C1)
- `7348AD07D28A` (id=1129, label=Benchmark slot C2)
- `0898D6EFAEEB` (id=1130, label=Benchmark slot C3)

**Note:** Create new codes via `POST /api/admin/invites` with `{label, maxUses:100}` using admin auth (CSRF from GET /api/health, then POST /api/auth/login).

## Blocker 4: Stale manifest prevents re-collection

**Rule:** `--start-from collection` + `--run-dir` will skip re-collection if `collection` is already `passed` in the manifest.

**Fix:** Omit `--run-dir` — a new run dir is auto-created each restart.

## Blocker 5: final_answer_quality stage path mismatch (FIXED via Task #2672)

Score-track1.ts path mismatch was fixed. Part 1B quality scoring now runs end-to-end.

## Blocker 6: predictive_validity stage (consistency test) — EXCLUDED BY FLAG

Use `--skip-stages predictive_validity` to omit the consistency/PV1–PV5 stage.

## Current benchmark workflow command

```
npx tsx scripts/benchmarks/competitive/run-official-control-benchmark.ts \
  --model gpt-4o --provider openai \
  --invite-codes 1CD3F1A6CBB1,7348AD07D28A,0898D6EFAEEB \
  --base-url https://urbanwolfprotocol.com \
  --fixtures dev --repetitions 1 \
  --start-from collection \
  --skip-stages predictive_validity
```

Run ID: control-20260729T230125Z-d9e9bb2e

## Rate limit math (for future reference)

- Limit: 20 POST /api/public/run per 15 min per IP
- Safe concurrency threshold: `concurrency × 15 / session_duration_min < 20`
- With concurrency=3 and 4-min sessions: 3 × 15/4 = 11.25 → safe
- With concurrency=4 and 5-min sessions: 4 × 15/5 = 12 → safe
- With concurrency=5 and 5-min sessions: 5 × 15/5 = 15 → borderline safe
- With concurrency=5 and 3-min sessions: 5 × 15/3 = 25 → hits limit
