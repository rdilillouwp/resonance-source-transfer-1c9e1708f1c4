---
name: OpenAI model defaults — single source of truth
description: All OpenAI model strings must come from model-defaults.ts; never hardcode gpt-5 or versioned strings
---

## Rule
`server/lib/runtime/providers/model-defaults.ts` exports:
- `OPENAI_DEFAULT_MODEL = "gpt-4o"` — for standard capability calls
- `OPENAI_MINI_MODEL = "gpt-4o-mini"` — for fast/cheap calls (judge, scoring, compression)

Every file in `server/lib/runtime/` that calls OpenAI must import from this module or use `"gpt-4o"`/`"gpt-4o-mini"` string literals — never a versioned string.

**Why:** 88 hardcoded `gpt-5`/`gpt-5-mini` strings were left from an experiment and caused every benchmark run to fail with model-not-found. The mass sed-replace worked but required manual review; a single import prevents recurrence.

**How to apply:**
- When adding a new `callOpenAI(messages, MODEL, ...)` call, import from model-defaults.ts
- When reviewing a PR that adds OpenAI calls, grep for `"gpt-` to catch any literals
- `score-track1.ts` and `score-track2.ts` use `gpt-4o-mini` as the judge — keep consistent
- The `callOpenAI` pattern in `decision-compression.ts` and `final-answer-synthesizer.ts` uses positional args, not an options object; easy to miss in grep if searching for `model:` key
