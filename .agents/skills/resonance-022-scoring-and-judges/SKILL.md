---
name: resonance-022-scoring-and-judges
description: Load when modifying benchmark scorers, judge models, scoring logic, or benchmark report generation.
---

# RESONANCE Scoring and Judges

## Purpose
Governs all changes to benchmark scoring: judge model configuration, scoring logic, and report generation.

## When To Invoke
- Modifying `score-track1.ts` or `score-track2.ts`
- Changing the judge model
- Modifying report generation in `report.ts`
- Interpreting score outputs

## When Not To Invoke
- For runtime code changes with no scoring impact
- For fixture content changes (see resonance-021)

## Required Reading Before Action
- `.agents/memory/track1-scorer-gpt5mini-compat.md`
- `.agents/memory/t2b-scorer-gpt5mini-reliability.md`
- `.agents/memory/score-track1-openai-proxy.md`
- `.agents/memory/track1-scorer-input-flag.md`
- `resonance-engineering-os/08_TESTING_AND_BENCHMARKING_MANUAL.md`

## Relevant Files To Inspect
- `scripts/benchmarks/competitive/score-track1.ts` — Track 1 scorer
- `scripts/benchmarks/competitive/score-track2.ts` — Track 2 scorer
- `scripts/benchmarks/competitive/report.ts` — Report generator

## File Ownership Classification

| Category | Files |
|----------|-------|
| OWNED FILES | `score-track1.ts`, `score-track2.ts`, `report.ts` |
| SAFE TO MODIFY | Scorer output formatting, report layout |
| READ ONLY | Fixture content, competitor outputs |
| REQUIRES HUMAN APPROVAL | Changing the judge model (invalidates historical comparisons); changing scoring rubric; changing PASS/FAIL thresholds |

## Core Invariants
1. `OPENAI_COMPLETIONS_URL` must point to Replit modelfarm proxy: `http://localhost:1106/modelfarm/openai/chat/completions` (no `/v1/` prefix, http not https)
2. `gpt-5-mini` judge: `max_completion_tokens` must be 4096+; omit `response_format:json_object`; `finish_reason=length` with null content = thinking budget exhausted
3. Scorer flag is `--inputs` (plural) — IS respected; reads from specified directory
4. `OPENAI_MINI_MODEL` constant used — never bare `"gpt-5-mini"` or `"gpt-4o-mini"` string literal
5. `report.ts` ALL_MODELS must be current before each run — old values silently drop models from aggregation
6. Changing judge model invalidates historical score comparisons (non-comparable)
7. Track 1 rescue-path sessions: use `adaptive_intelligence->>'finalPublicAnswer'` not `synthesized_output` alone

## Downstream Consumers
- **Report generation** — scorer outputs feed into `report.ts` aggregation
- **Historical comparability assessments** — any judge or rubric change breaks the series
- **Product quality claims** — scores are the basis for quality marketing claims
- **Regression detection** — scores compared across runs to detect regressions
- **Track 1 vs T2-A vs T2-B** — separate scoring pipelines with different metrics

## Required Search Procedure
```bash
# Confirm OPENAI_COMPLETIONS_URL usage
grep -n "OPENAI_COMPLETIONS_URL\|api.openai.com" scripts/benchmarks/competitive/score-track1.ts | head -10

# Confirm judge model constant usage
grep -n "OPENAI_MINI_MODEL\|gpt-5-mini\|gpt-4o-mini" scripts/benchmarks/competitive/score-track1.ts | head -10

# Confirm ALL_MODELS in report
grep -n "ALL_MODELS" scripts/benchmarks/competitive/report.ts
```

## Implementation Rules
- Always use `OPENAI_MINI_MODEL` constant — never bare string
- Always use Replit modelfarm proxy URL
- If judge model changes, document non-comparability in report
- T2-B verdict: normalize with `.toUpperCase()` before comparison

## Verification Hierarchy
```
Level 1 — COMPILATION: npx tsc --noEmit → exit 0
Level 2 — CONNECTIVITY CHECK: Verify scorer can reach Replit modelfarm proxy
Level 3 — PARAM CHECK: Verify max_completion_tokens correct for judge model
Level 4 — SMOKE RUN: Score a single fixture before full run
Level 5 — FULL RUN: Score all fixtures
Level 6 — COMPARABILITY: Document whether historical scores are comparable
Level 7 — REPORT: Update ALL_MODELS and regenerate report
Level 8 — COMPLETION REPORT: Document judge model, proxy URL, comparability impact
```

## Required Documentation Updates
- After judge model change, document non-comparability of historical scores

## Common Wrong Fixes

❌ **Using api.openai.com instead of Replit proxy**
Connection refused in the Replit environment. The Replit modelfarm proxy is at `http://localhost:1106/modelfarm/openai/chat/completions` — no `/v1/` prefix, http not https.

❌ **Using `max_tokens` instead of `max_completion_tokens` for gpt-5-mini**
`gpt-5-mini` rejects `max_tokens` and requires `max_completion_tokens`. The call fails silently or returns an error that produces null content.

❌ **Stale ALL_MODELS in report.ts**
New models that ran during collection are silently excluded from the aggregated report. The report looks complete but is missing rows.

❌ **T2-B verdict not uppercased before comparison**
If the judge returns `"Pass"` and the comparison checks `"PASS"`, the case mismatch fails scoring. Always normalize with `.toUpperCase()`.

❌ **Changing the judge model mid-series without documenting non-comparability**
Historical scores with the old judge are not comparable to new scores with the new judge. This must be stated explicitly in the report — not silently assumed to be comparable.

## Forbidden Shortcuts
- Do not hardcode model string in scorer files
- Do not skip updating ALL_MODELS before each run

## Completion Checklist
- [ ] OPENAI_COMPLETIONS_URL correct (Replit proxy)
- [ ] OPENAI_MINI_MODEL constant used (not bare string)
- [ ] ALL_MODELS updated in report.ts
- [ ] `max_completion_tokens` used for gpt-5-mini

## Completion Report Requirements
Document any judge model changes and their comparability impact.
