---
name: Benchmark official run blockers
description: Known blockers and fixes for running the official control benchmark against production (urbanwolfprotocol.com)
---

# Official Control Benchmark — Production Blockers & Fixes

## CRITICAL: Dev and production databases are COMPLETELY SEPARATE

The Replit workspace connects to the **development** database via `DATABASE_URL`.
The production deployment at `urbanwolfprotocol.com` connects to a **separate production** database.

Invite codes, sessions, and users visible in the dev DB do NOT exist in production and vice versa.
**Never use invite codes found via the dev DB for production benchmarks.**
Always verify codes exist in production using `executeSql({ ..., environment: "production" })`.

## Blocker 1: Production rate limit (publicRunRateLimit)

**Rule:** `publicRunRateLimit` allows 20 POST /api/public/run per 15-min window per IP. The Replit egress IP is shared and not whitelisted by default.

**Fix applied (deployed):** `server/routes.ts` — `skipIf` function extended to check `verifyValidationBypass(req)`. The HMAC token is auto-minted in the collector via `collect-control-pairs.ts` using `VALIDATION_BYPASS_SECRET`. Deployed to production via Task #2671.

**Safe concurrency:** 3 codes = concurrency 3 (well under rate limit even for fast sessions).

## Blocker 2: Stuck `in_progress` sessions blocking new runs

**Rule:** `storage.findActiveSessionByUserSession` checks `status IN ('in_progress', 'running', 'finalizing')`. If a session for an invite code's user is in any of these states, POST /api/public/run returns 409.

**Fix:** Force-fail via `POST /api/admin/sessions/:id/force-fail` with body `{"reason":"..."}`. WITHOUT a body, it silently no-ops.

**Best practice:** Use fresh invite codes for each benchmark run to avoid prior-session collisions.
Always check production DB (not dev DB) for stuck sessions before launching.

## Blocker 3: Invite code provisioning

### ✅ ACTIVE production codes — OC-series (canonical, seeded via seedDatabase)

`BENCH-OC1`, `BENCH-OC2`, `BENCH-OC3` — one per concurrency slot.

These are seeded idempotently at startup by `seedOfficialBenchmarkCode()` in `server/lib/seed-benchmark-codes.ts`,
called from `seedDatabase()` in `server/routes.ts`. They are auto-created on first deploy and auto-refreshed
when within 30 days of expiry or fewer than 100 uses remain.

Properties: `adaptiveCalibrationEnabled=false`, `maxUses=1000`, `expiresAt=now+2yr`, `BENCH-` prefix → stale-cleanup excluded.

**No manual provisioning needed** after the OC-series seeding block ships to production.

### ❌ RETIRED codes (never reuse)

- **C-series** (`1CD3F1A6CBB1`, `7348AD07D28A`, `0898D6EFAEEB`, ids 1128–1130) — RETIRED.
  Had `adaptive_calibration_enabled=true`, max_uses=100, expired 2026-08-03. Do not use.
- `BENCH-BASELINE` (id=1122) — track 1/2 collection code, keep reserved (not for official control runs)
- `AB14C7E4897E`, `23B1F7F9FEEF`, `A405E4808B47`, `BA13C08FB5CA` (ids 1124–1127) — earlier run contamination

### ⚠️ Dev-DB-only codes (NEVER use for production)

- `BENCH-B1`, `BENCH-B2`, `BENCH-B3`, `BENCH-B4` — exist only in the dev database, return HTTP 404 from production.

## Blocker 4: Stale manifest prevents re-collection

**Rule:** `--start-from collection` + `--run-dir` will skip re-collection if `collection` is already `passed` in the manifest.

**Fix:** Omit `--run-dir` — a new run dir is auto-created each restart.
Auto-resume also skips `collection: failed` runs (see orchestrator `findMostRecentIncompleteRun`).

## Blocker 5: final_answer_quality stage path mismatch (FIXED via Task #2672)

Score-track1.ts path mismatch was fixed. Part 1B quality scoring now runs end-to-end.

## Blocker 6: predictive_validity stage (consistency test) — EXCLUDED BY FLAG

Use `--skip-stages predictive_validity` to omit the consistency/PV1–PV5 stage.

## Current benchmark workflow command (.replit benchmark-official-part1)

```
npx tsx scripts/benchmarks/competitive/run-official-control-benchmark.ts \
  --model gpt-4o --provider openai \
  --invite-codes BENCH-OC1,BENCH-OC2,BENCH-OC3 \
  --base-url https://urbanwolfprotocol.com \
  --fixtures dev --repetitions 1 \
  --skip-stages predictive_validity
```

Note: `--run-dir` must NOT be present. Any stale `--run-dir` pointing to a prior run will trigger
`checkSourceFilesOnResume()` and hard-exit if harness files have changed since that run's manifest was written.

## Rate limit math (for future reference)

- Limit: 20 POST /api/public/run per 15 min per IP
- Safe concurrency threshold: `concurrency × 15 / session_duration_min < 20`
- With concurrency=3 and 4-min sessions: 3 × 15/4 = 11.25 → safe
- With concurrency=4 and 5-min sessions: 4 × 15/5 = 12 → safe
- With concurrency=5 and 5-min sessions: 5 × 15/5 = 15 → borderline safe
- With concurrency=5 and 3-min sessions: 5 × 15/3 = 25 → hits limit
