# LEGACY SUPPLEMENTAL FIELD COMPARISON — NOT CONTROL EFFECTIVENESS

**Classification:** LEGACY SUPPLEMENTAL FIELD COMPARISON  
**Status:** INVALID AS CONTROL EFFECTIVENESS EVIDENCE  
**Date produced:** July 28, 2026

## What this directory contains

RESONANCE outputs collected by the legacy Track 1 field-comparison workflow
(`.local/bench-runner.mjs` + `score-track1.ts` + `report.ts`). This run was
initiated as part of a supplemental competitive re-collection task (#2648).

## What this directory does NOT contain

This is **not** a Control Effectiveness benchmark. It never invoked:

- `collect-control-pairs.ts`
- `score-control-effectiveness.ts`
- `report-control-effectiveness.ts`
- `claim-integrity-scorer.ts`
- `control-gate-scorer.ts`

It therefore cannot answer: **"Did RESONANCE improve the same underlying model?"**

## Known defects (6)

| # | Defect | Detail |
|---|--------|--------|
| 1 | **Null receipts** | All six receipt sidecars are `{"receipt":null,"reason":"no_receipt_row"}` — `strict_same_model` classification is impossible |
| 2 | **Placeholder provenance** | `commit_hash` and `model_version` were set to `"post-2625"`, not real Git SHAs or model identifiers |
| 3 | **Global artifact mixing** | New RESONANCE outputs were copied into a global `outputs/` directory and scored alongside previously-existing competitor outputs from different dates |
| 4 | **Wrong judges** | Judges (`gpt-5-mini`, `claude-haiku-4-5`) evaluated prose quality and usefulness — not CE semantic accuracy, claim integrity, or deterministic control gates |
| 5 | **Missing fixture** | `rel-02` was in the task scope but is absent from this directory — no explanation recorded in the manifest |
| 6 | **No CE artifacts** | No pair records, no claim scores, no gate scores, no CE summary — the package references a Control Effectiveness scoreboard that does not exist |

## Valid interpretation

The legacy prose-comparison scores in the accompanying score files are valid as
**field-comparison results** — they record which submitted final answer the old
judges preferred for six prompts on prose-quality dimensions (usefulness,
specificity, emotional intelligence, etc.). They are **not** evidence for or
against RESONANCE control effectiveness.

The `3.15` Layer 5 score in the associated report is a valid legacy
prose-comparison score for six submitted texts. It is not a Control
Effectiveness result.

## The correct benchmark

Implement and run Task #2653 (`run-official-control-benchmark.ts`) to produce a
valid Control Effectiveness result. Do not attempt to reinterpret these files as
CE evidence.
