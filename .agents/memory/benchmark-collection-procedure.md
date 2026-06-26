---
name: Benchmark collection procedure
description: Pointer to the canonical benchmark skill — full verified procedure lives in resonance-020-benchmarking/SKILL.md
---

## Canonical Source

**The full verified benchmark procedure is in `.agents/skills/resonance-020-benchmarking/SKILL.md`.**

Read that skill before any benchmark operation. It contains:
- Full HTTP sequence (CSRF bootstrap → redeem → run → auto-run → status → public-response)
- `VALIDATION_BYPASS_TOKEN` requirement and export pattern
- Verified authoritative model strings (`gpt-5`, `gpt-5-mini`, `claude-sonnet-4-5`, `claude-haiku-4-5`)
- Correct pre-run checklist (no ALL_MODELS step — report.ts auto-discovers models)
- Hard-stop rules
- `score-track2.ts` hard exit on missing `OPENAI_COMPLETIONS_URL`
- Manual poll loop pattern (bash ~2 min ceiling, sessions 8-20+ min)
- T2-A wipe procedure

## Key Facts (quick reference)

- Both runners: `BASE_URL = "http://localhost:5000"` (hardcoded)
- `bench-runner.mjs`: does NOT auto-create `OUTPUT_DIR` — must `mkdir -p` manually
- `t2a-runner.mjs`: DOES auto-create `OUTPUT_BASE` in `create` phase
- Judge A: `gpt-5-mini` (via `BENCHMARK_JUDGE_MODEL` → `OPENAI_MINI_MODEL`)
- Judge B: `claude-haiku-4-5` (hardcoded in `score-track1.ts`)
- `score-track2.ts` exits 1 immediately if `OPENAI_COMPLETIONS_URL` not set
- `report.ts` has no `ALL_MODELS` constant — models auto-discovered from score files
- Track 1 invite code: `BENCH-BASELINE`; T2-A codes: `BENCH-B1` through `BENCH-B4`
