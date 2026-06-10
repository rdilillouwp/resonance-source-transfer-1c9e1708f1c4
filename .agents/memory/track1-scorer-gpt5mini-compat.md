---
name: Track 1 scorer gpt-5-mini compatibility
description: score-track1.ts required three API changes for gpt-5-mini; gpt-4o-mini is the correct default judge
---

## Rule
Always use `gpt-4o-mini` as the default Track 1 judge model. Never use `gpt-5-mini` as a scorer for outputs longer than ~500 chars.

## Why
gpt-5-mini (as of 2026-06-09) has three incompatibilities with the scorer:
1. Requires `max_completion_tokens` not `max_tokens` (throws 400)
2. Rejects `temperature` values other than 1.0 (throws 400)
3. Returns empty `choices[0].message.content` intermittently for outputs >1000 chars (causes JSON.parse crash)

## How to apply
- JUDGE_A_MODEL default in score-track1.ts must be `gpt-4o-mini`, not `gpt-5-mini`
- httpPost payload must use `max_completion_tokens`, no `temperature` field
- 3-attempt retry on parse errors is necessary for robustness against empty responses
- When ANTHROPIC_API_KEY is absent (BYOK-only environment), judge B silently falls back to judge A scores
