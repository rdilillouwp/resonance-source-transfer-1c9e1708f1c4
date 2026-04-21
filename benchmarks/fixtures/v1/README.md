# Benchmark fixture suite — v1

Canonical fixtures consumed by `scripts/benchmarks/run-suite.ts` and
referenced by every downstream task per `benchmarks/CONTRACT.md`.

## Shape

- 3 prompts (`light`, `medium`, `heavy`) × 2 modes (`Analyze`, `Express`)
  = 6 runs per harness invocation.
- Prompts are stored as plain `.txt` files. Metadata lives in `index.json`.
- Each fixture has an **expected answer shape** (schema validity + required
  canonical synthesis fields present), **never** an expected exact text.
  Prose wording is allowed to differ between runs.

## Fields in `index.json`

| Field | Meaning |
| --- | --- |
| `id` | Stable fixture identifier — used in report file names. |
| `prompt_file` | Relative path to the prompt body. |
| `route` | The route the harness should request (`focused`, `full_protocol`, …). |
| `complexity_tier` | `light` / `medium` / `heavy`. Drives aggregate report rollups. |
| `mode` | `Analyze` or `Express`. |

## Adding or modifying a fixture

1. Add or edit the prompt file under `benchmarks/fixtures/v1/`.
2. Add or edit its entry in `index.json`.
3. **Bump `fixtures_version`** (e.g. `v1` → `v2`) by creating a new
   `benchmarks/fixtures/v2/` directory. **Never** edit a frozen
   version in place — downstream baseline reports are pinned to a
   specific `fixtures_version` and silent edits invalidate them.
4. Re-capture the baseline via `tsx scripts/benchmarks/run-suite.ts
   --fixtures v2 --output benchmarks/baseline-v2`.

## Why expected shape, not expected text

LLM output is non-deterministic at the wording level. The diff tool
(`scripts/benchmarks/diff-reports.ts`) checks structural equality
(required fields, decision/verdict, publication outcome, confidence band
category, presence of core risk / reasoning / next-action). Wording drift
is tolerated; substance reduction is not.
