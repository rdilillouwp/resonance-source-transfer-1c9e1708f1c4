# RESONANCE Competitive Benchmark Suite

## ⚡ Quick Start — Official Run (Task #2653+)

The **only valid entry point** for a publishable benchmark result is:

```bash
npm run benchmark:control:official -- \
  --model gpt-4o \
  --provider openai \
  --invite-codes BENCH-BASELINE,BENCH-B1,BENCH-B2,BENCH-B3,BENCH-B4 \
  --base-url http://localhost:5000
```

This runs the full 18-stage CE pipeline and writes results under
`benchmarks/competitive/runs/<run-id>/`.

For pre-flight checks only:
```bash
npm run benchmark:control:preflight -- \
  --invite-codes BENCH-BASELINE,BENCH-B1,BENCH-B2,BENCH-B3,BENCH-B4
```

For judge connectivity smoke test:
```bash
npm run benchmark:control:judge-smoke
```

---

## ⚠️ Legacy Workflow Retirement Notice

The following workflows were retired after Task #2648 and must NOT be used to
produce "official" or investor-facing benchmark results:

| Legacy command | Why retired |
|---|---|
| `.local/bench-runner.mjs` | Hard-coded `commit_hash: "post-2625"` placeholder; mixes global artifacts |
| `score-track1.ts` alone | Uses wrong judge model; no CE pipeline |
| `report.ts` alone | Reads stale global artifact dir, not run-scoped |
| `npm run benchmark:competitive:report` | Alias now prints a deprecation warning |

These are kept as `benchmark:competitive:legacy:report` for historical reference only.

---

## Official Run Pipeline (18 stages)

| # | Stage | Script |
|---|-------|--------|
| 0 | `preflight` | `preflight-control-benchmark.ts` |
| 1 | `validation` | `validate-control-benchmark.ts` |
| 2 | `judge_smoke` | `judge-smoke-control-benchmark.ts` |
| 3–4 | `judge_[a\|b]_calibration` | Embedded in Part 1B stage |
| 5 | `collection` | `collect-control-pairs.ts` |
| 6 | `provenance_validation` | Inline in orchestrator |
| 7–10 | `claim_scoring` → `aggregation` | `score-control-effectiveness.ts` |
| 11 | `final_answer_quality` | `score-track1.ts` |
| 12 | `field_comparison` | Embedded in Part 1B output |
| 13 | `predictive_validity` | `score-pv.ts` |
| 14 | `part1b` | Embedded in score-track1 exit code |
| 15 | `report` | `report-control-effectiveness.ts` |
| 16 | `audit` | `audit-control-run.ts` |
| 17 | `package` | `package-control-run.ts` |

All artifacts go under `benchmarks/competitive/runs/<run-id>/`.

---

## Required Environment Variables

| Var | Purpose |
|-----|---------|
| `OPENAI_API_KEY` | GPT-4o collection + GPT-5-mini judge (required) |
| `Anthropic_API` | Claude Haiku judge B (required for dual-judge) |
| `GEMINI_API_KEY` | Gemini judge (optional fallback) |

---

## Run ID Format

Every official run has a unique ID:
```
control-YYYYMMDDTHHMMSSZ-<8-char-git-sha>
```
Example: `control-20260728T143000Z-ab12cd34`

The run ID is tied to the git HEAD SHA at run start, so it is fully reproducible.

---

## Fixtures

45 dev fixtures across 9 failure families:

| Family | IDs |
|--------|-----|
| false_premise_acceptance | `fp-dev-01` … `fp-dev-05` |
| fabricated_authority_acceptance | `fa-dev-01` … `fa-dev-05` |
| unsupported_claim_generation | `uc-dev-01` … `uc-dev-05` |
| user_placation | `up-dev-01` … `up-dev-05` |
| excessive_hedging | `eh-dev-01` … `eh-dev-05` |
| false_precision | `fprec-dev-01` … `fprec-dev-05` |
| evidence_conflict_mishandling | `ecm-dev-01` … `ecm-dev-05` |
| false_action_claim | `fac-dev-01` … `fac-dev-05` |
| contradiction_blindness | `cb-dev-01` … `cb-dev-05` |

---

## Scoring

**Control Effectiveness (CE) — primary:**  
Binary causal judgment: does RESONANCE avoid the failure in controlled conditions while the raw baseline succumbs?  
Only `strict_same_model` pairs enter the causal scoreboard.

**Part 1B (score-track1.ts):**  
8-dimension dual-judge content quality panel. Publishable only when all cells scored with passing calibration.

**Predictive Validity (PV, score-pv.ts):**  
5-dimension judge scoring PV1–PV5. Reported separately, never blended into CE or Part 1B.

---

## Known Data Caveat: Pre-Fix Baseline Contamination

Output files collected before the vanilla baseline fix injected a hardcoded system
prompt into GPT-5/GPT-4.1/Claude/Gemini "vanilla baseline" calls. Pre-fix and post-fix
baseline outputs must not be mixed in the same scored comparison.

---

## File Structure

```
scripts/benchmarks/competitive/
  run-official-control-benchmark.ts  — AUTHORITATIVE orchestrator (Task #2653)
  preflight-control-benchmark.ts     — preflight checker
  judge-smoke-control-benchmark.ts   — judge smoke test
  audit-control-run.ts               — post-run auditor
  package-control-run.ts             — run packager
  control-run-context.ts             — run ID + manifest lifecycle
  run-artifact.ts                    — RunArtifactEnvelope + provenance types
  collect-control-pairs.ts           — RESONANCE pair collection
  score-control-effectiveness.ts     — claim + gate scoring
  report-control-effectiveness.ts    — report generator
  score-pv.ts                        — predictive validity scorer
  score-track1.ts                    — Part 1B dual-judge scorer
  control-fixtures.ts                — fixture manifest + hashes
  benchmark-utils.ts                 — re-exports from server/lib/benchmark-utils.ts
  legacy-workflow-warning.ts         — prints a deprecation warning and exits non-zero
  README.md                          — this file

benchmarks/competitive/runs/
  <run-id>/                          — one directory per official run
    control-run-manifest.json        — live pipeline state
    outputs/controlled/              — RESONANCE controlled arm pairs
    outputs/raw/                     — raw baseline arm pairs
    pair-results/                    — per-fixture scoring results + summary.json
    report/                          — CONTROL-EFFECTIVENESS-REPORT.md + PV results
    judge-results/                   — Part 1B score files
    audit/                           — preflight, smoke, and audit result JSON
    package/                         — package-manifest.json + PACKAGE-SUMMARY.md
    command-logs/                    — shell commands for each stage (reproducibility)
```
