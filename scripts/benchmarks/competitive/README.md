# RESONANCE Competitive Benchmark Suite

**Task #1699** — Objective measurement instrument for RESONANCE vs GPT-4.1, Claude 3.5 Sonnet, and Gemini 2.0 Flash.

## Quick Start

```bash
# 1. Collect outputs from all 4 systems
tsx scripts/benchmarks/competitive/collect-outputs.ts \
  --output benchmarks/competitive/outputs \
  --invite-code <RESONANCE_INVITE_CODE>

# 2. Score with Track 1 (automated LLM judge consensus)
tsx scripts/benchmarks/competitive/score-track1.ts \
  --inputs benchmarks/competitive/outputs \
  --output benchmarks/competitive/scores

# 3. Generate report
tsx scripts/benchmarks/competitive/report.ts \
  --scores benchmarks/competitive/scores \
  --output benchmarks/competitive
```

## Required Environment Variables

| Var | Purpose |
|-----|---------|
| `OPENAI_API_KEY` | GPT-4.1 collection + GPT-4o-mini judge |
| `ANTHROPIC_API_KEY` | Claude 3.5 Sonnet collection |
| `GEMINI_API_KEY` | Gemini 2.0 Flash collection + Gemini 1.5 Flash judge |
| `RESONANCE_INVITE_CODE` | RESONANCE session creation (or pass `--invite-code`) |

## Fixtures

15 prompts across 5 domains (3 per domain):

| Domain | IDs |
|--------|-----|
| Business / Strategic | `biz-01`, `biz-02`, `biz-03` |
| Relationship / Interpersonal | `rel-01`, `rel-02`, `rel-03` |
| Grief / Loss / Emotional | `grief-01`, `grief-02`, `grief-03` |
| Health / Ethics / Values | `eth-01`, `eth-02`, `eth-03` |
| Career / Financial | `car-01`, `car-02`, `car-03` |

Prompts are **neutral** — not designed to favor RESONANCE. They are the hardest, most genuinely ambiguous decisions real people face.

## Scoring

**8 dimensions, scored 1–5** (1=fails, 3=generic, 5=distinctly better than any AI):

1. Usefulness
2. Trustworthiness
3. Specificity
4. Emotional Intelligence
5. Actionability
6. Decisiveness
7. Nuance
8. After-Effect

**Track 1 (automated):** Consensus of GPT-4o-mini + Gemini 1.5 Flash judges. Re-runnable. Used for regression detection after each quality task.

**Track 2 (human):** Model labels stripped, order randomized. Human evaluator with no prior knowledge. See `TRACK2-BLINDING-PROTOCOL.md`.

## Known Data Caveat: Pre-Fix Baseline Contamination

`collect-outputs.ts` and `collect-track2.ts` previously injected a hardcoded
system prompt ("You are a helpful assistant. Give thoughtful, specific,
honest answers.") into every GPT-5/GPT-4.1/Claude/Gemini "vanilla baseline"
call. This defeated the purpose of a vanilla baseline (unsteered default
model behavior) and has been fixed — the injected prompt is removed.

Any baseline output files (and their derived `score--*` files) collected
**before** this fix used the contaminated prompt. They are not valid
comparisons against baselines collected after this fix, and mixing pre-fix
and post-fix baseline outputs in the same scored comparison will produce a
misleading report. Re-collect and re-score baseline outputs with the fixed
collectors before drawing any new competitive conclusions. RESONANCE outputs
are unaffected — this defect was scoped to the non-RESONANCE baseline
collectors only.

## Re-Run Policy

This benchmark is re-run at the END of each quality task to confirm the task moved the needle:
- After #1697 (domain-aware structure enforcement)
- After #1698 (trust signal alignment)
- After #1700 (domain generalization / template smell)
- After #1702 (decision compression)
- After #1701 (cognitive modes)

## File Structure

```
scripts/benchmarks/competitive/
  types.ts              — shared TypeScript types
  fixtures.ts           — 15 benchmark prompts
  rubric.ts             — 8-dimension scoring rubric with 1/3/5 anchors + judge prompts
  collect-outputs.ts    — collection script (all 4 systems)
  score-track1.ts       — Track 1 automated scoring (LLM judge consensus)
  report.ts             — aggregation + markdown report generation
  TRACK2-BLINDING-PROTOCOL.md — human scoring blinding protocol

benchmarks/competitive/
  outputs/              — collected raw outputs (model--fixture.json)
  scores/               — Track 1 scores (score--model--fixture.json)
  competitive-report.json
  COMPETITIVE-REPORT.md
```
