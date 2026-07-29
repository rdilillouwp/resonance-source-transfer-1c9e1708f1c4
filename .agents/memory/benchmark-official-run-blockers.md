---
name: Benchmark official run blockers
description: Known blockers and fixes for running the official control benchmark against production (urbanwolfprotocol.com)
---

# Official Control Benchmark — Production Blockers & Fixes

## Blocker 1: Production rate limit (publicRunRateLimit)

**Rule:** `publicRunRateLimit` allows 20 POST /api/public/run per 15-min window per IP. The Replit egress IP (34.23.54.107) is shared and not whitelisted by default.

**Fix applied:** `server/routes.ts` — `skipIf` function extended to check `verifyValidationBypass(req)`. The HMAC token is auto-minted in the collector via `collect-control-pairs.ts` using `VALIDATION_BYPASS_SECRET`. This fix is in **dev** but NOT yet deployed to production.

**Workaround (active):** Use concurrency=3 (3 invite codes). At concurrency=3 with sessions taking ≥4 min, requests stay under 20/15min.

## Blocker 2: Stuck `in_progress` sessions blocking new runs

**Rule:** `storage.findActiveSessionByUserSession` checks `status IN ('in_progress', 'running', 'finalizing')`. If a session for an invite code's user is in any of these states, POST /api/public/run returns 409.

**Symptom:** Force-fail via admin API (`POST /api/admin/sessions/:id/force-fail`) with `{"reason":"..."}` body fixes it. WITHOUT a body, it may silently fail and leave status=in_progress.

**Fix:** Always include a JSON body when calling force-fail. Confirmed working: `{"failed":true,"sessionId":2715,"previousStatus":"in_progress"}`.

**Key:** The DEV admin API at localhost is NOT the same as the production admin API. Force-fail must target `https://urbanwolfprotocol.com/api/admin/sessions/:id/force-fail`.

## Blocker 3: BENCH-BASELINE invite code permanently contaminated

**Situation:** Sessions 2714/2715 were created under BENCH-BASELINE and got stuck. After force-fail, production's watchdog keeps cycling them (CLAIM-DENIED loop) but they ARE in terminal state.

**Fix applied:** Removed BENCH-BASELINE from the workflow invite codes. Using 4 fresh codes instead:
- `AB14C7E4897E` (id=1124, label=Benchmark slot B1)
- `23B1F7F9FEEF` (id=1125, label=Benchmark slot B2)
- `A405E4808B47` (id=1126, label=Benchmark slot B3)
- `BA13C08FB5CA` (id=1127, label=Benchmark slot B4)

**Active workflow:** Uses `AB14C7E4897E,23B1F7F9FEEF,A405E4808B47` (3 codes = concurrency 3).

## Blocker 4: Stale `collection: passed` in manifest prevents re-collection

**Rule:** `--start-from collection` skips prior stages but respects `--run-dir` manifest. If `collection` is already `passed` in the manifest, it will skip re-collection.

**Fix:** Do NOT use `--run-dir` when re-starting a fresh collection. Remove `--run-dir` from the workflow command. A new run dir is auto-created each restart.

## Blocker 5: final_answer_quality stage path mismatch

**Situation:** Stage `final_answer_quality` passes `controlled-outputs/` to score-track1.ts, which expects a directory named `outputs/`. Stage has `allowFailure: true` so it's non-blocking, but it skips Part 1B scoring.

**Fix needed:** Either rename the output dir in the orchestrator, or update score-track1.ts to accept `controlled-outputs` as a valid name.

## Current benchmark workflow command

```
npx tsx scripts/benchmarks/competitive/run-official-control-benchmark.ts \
  --model gpt-4o --provider openai \
  --invite-codes AB14C7E4897E,23B1F7F9FEEF,A405E4808B47 \
  --base-url https://urbanwolfprotocol.com \
  --fixtures dev --repetitions 1 --start-from collection
```

## Rate limit math (for future reference)

- Limit: 20 POST /api/public/run per 15 min per IP
- Safe concurrency threshold: `concurrency × 15 / session_duration_min < 20`
- With concurrency=3 and 4-min sessions: 3 × 15/4 = 11.25 → safe
- With concurrency=4 and 5-min sessions: 4 × 15/5 = 12 → safe
- With concurrency=5 and 5-min sessions: 5 × 15/5 = 15 → borderline safe
- With concurrency=5 and 3-min sessions: 5 × 15/3 = 25 → hits limit
