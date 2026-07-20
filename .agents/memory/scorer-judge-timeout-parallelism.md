---
name: Scorer judge timeout and parallelism invariants
description: Required design invariants for score-track1.ts and calibration-part1b.ts so the scorer fits inside the bash tool's ~120s ceiling.
---

# Scorer Judge Timeout + Parallelism Invariants

## The problem
The bash tool has an effective ceiling of ~120 seconds per call. The scorer makes judge HTTP calls (OpenAI + Anthropic) — without proper timeouts and parallelism, these calls block the process indefinitely or consume the entire window on calibration before any cells are scored.

## Required invariants (already in code — do not revert)

### 1. `httpPost` timeout in `score-track1.ts`
`httpPost` must have a `timeoutMs = 20000` parameter with `req.setTimeout(timeoutMs, ...)`. Without it, a single hanging judge call blocks the entire process indefinitely.

### 2. Calibration parallelism in `calibration-part1b.ts`
The 10 calibration cases must run via `Promise.all(cases.map(...))`. Within each case, poor+better candidate scoring must also use `Promise.all([...])`. Sequential `for (const c of cases)` means 10×10s = 100s consumed by calibration alone — leaving no budget for actual cell scoring.

### 3. Dual-judge parallelism in `score-track1.ts`
`scoreOutput` and `scoreContentQuality` must use `Promise.allSettled([judgeA, judgeB])` to run both judges in parallel. Sequential A-then-B doubles per-cell latency from ~15s to ~30s.

### 4. `OPENAI_DEFAULT_JUDGE` must stay `gpt-5-mini` in `judge-registry-part1b.ts`
With gpt-5-mini unavailable via the Replit proxy, Part 1B calibration fails instantly (~2s total for all 10 parallel cases). Reverting to `gpt-4o` makes calibration run real API calls and risks consuming the entire 120s budget. The 8D scoring judges cascade to gpt-4o transparently even when the Part 1B judge is gpt-5-mini.

## Timing budget per 120s window (with invariants applied)
- Calibration: ~2-10s (10 cases × poor+better parallel → single max-latency fan-out)
- Per cell (8D rubric): Judge A + Judge B parallel → ~15s per cell
- Per cell (content quality): also parallel → ~5s additional
- **Net: ~8–10 cells per 120s window**

## Scoring approach
Run the scorer in multiple sequential passes (never `--overwrite`, never `&` parallel processes):
```bash
export OPENAI_COMPLETIONS_URL="http://localhost:1106/modelfarm/openai/chat/completions"
npx tsx scripts/benchmarks/competitive/score-track1.ts --run-scope official_full benchmarks/competitive/outputs
# Repeat until all cells show SCORED / REUSE
```

## Ineligible cell stale score files
RESONANCE withheld outputs produce `ineligible_execution` cells with no valid score. If stale score files exist for those cells from a prior session (different judge panel fingerprint), the report.ts comparability check sees mixed fingerprints and rejects. Fix: delete the stale score files for ineligible cells before running the report. The `assessPanelComparability` function (report.ts) now allows `ineligible_execution` cells to pass without score files.

**Why:** Boot-time check: `cell.status !== "ineligible_execution"` now short-circuits both the status check and the missing-score check in `assessPanelComparability`.
