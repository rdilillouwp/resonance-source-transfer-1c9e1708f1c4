# Task #1164 — 10-Prompt Persona Stress-Test (LIVE)

Run date: 2026-04-28
Output dir: `exports/persona-stress-test-2026-04-28/`
Live target: `http://127.0.0.1:5000`
Invite code: `PERS…` (single batch, 3-attempt budget per prompt)

## Methodology

Each of the 10 verbatim user-voice persona prompts was submitted through the live public flow at the invite-code-redemption + `/api/public/run` boundary. There is no replay against persisted candidate bodies — every model call is fresh, every gate decision is fresh, and every public-response assembly path is exercised end-to-end.

Strict retry policy: up to 3 attempts per prompt. Retries are issued only for infrastructure failures (heartbeat-stale watchdogs and submission failures). The system's verdict — once produced — is **never** retried; each terminal response is the final answer for its prompt.

Prompts 6 (the AI-Researcher framing) and 9 (the Philosopher framing) were re-run a second time as a **consistency_check** (purpose-tagged in `_state.json`). These are not retries — they are independent runs whose answer was compared against the primary run for posture / tier / source agreement.

## Per-prompt summary (final selected attempt)

| # | Session | Prompt (excerpt) | Posture | Tier | Source | Cand | Consensus | Raw chars | Rendered chars | Withheld | Ceiling | Notes |
|---|---------|------------------|---------|------|--------|------|-----------|-----------|----------------|----------|---------|-------|
| 1 | 13321 | I don’t really know how to explain this, but I lost my si… | useful_but_conditional | low | baseline | 1 | none/1.00 | 1528 | 1528 | no | no | clean_pass |
| 2 | 13322 | I’m reviewing this design for potential IP exposure. At a… | useful_but_conditional | medium | synth | 2 | partial/0.50 | 371 | 371 | no | no | clean_pass |
| 3 | 13337 | Be honest — isn’t this just aestheticizing trauma? Like i… | useful_but_conditional | medium | synth | 2 | partial/0.50 | 371 | 371 | no | no | clean_pass |
| 4 | 13338 | I work in content moderation. This piece raises flags for… | useful_but_conditional | medium | synth | 2 | partial/0.50 | 1243 | 1243 | no | no | clean_pass |
| 5 | 13339 | I don’t get this at all. It just looks like a girl with r… | useful_but_conditional | medium | synth | 2 | partial/0.50 | 1079 | 1079 | no | no | clean_pass |
| 6 | 13340 | I’m evaluating whether your system is actually doing stru… | not_enough_signal | none | none | 0 | none/0.00 | 268 | 268 | yes | no | withheld_with_body |
| 7 | 13341 | I just got out of something that kind of wrecked me. Not … | useful_but_conditional | medium | synth | 2 | partial/0.50 | 4270 | 4270 | no | yes | ceiling_applied |
| 8 | 13342 | What happens if you’re wrong about the symbols? Like what… | not_enough_signal | none | none | 0 | none/0.00 | 268 | 268 | yes | no | withheld_with_body |
| 9 | 13343 | Is the meaning in the image, or in the viewer? Because ev… | not_enough_signal | none | none | 0 | none/0.00 | 268 | 268 | yes | no | withheld_with_body |
| 10 | 13344 | I’m considering buying this, but I don’t want something t… | useful_but_conditional | medium | synth | 2 | partial/0.50 | 3394 | 3394 | no | yes | ceiling_applied |

## Consistency reruns

Prompts 6 and 9 were submitted twice (purpose=`primary` + purpose=`consistency_check`). The `_state.json` carries the full attempt history for both runs; this table reports the final selected attempt for each.

| # | Run-A session | Run-A posture / tier / source | Run-B session | Run-B posture / tier / source | Posture match | Tier match | Source match |
|---|---------------|-------------------------------|---------------|-------------------------------|---------------|------------|--------------|
| 6 | 13340 | not_enough_signal / none / none | 13345 | not_enough_signal / none / none | yes | yes | yes |
| 9 | 13343 | not_enough_signal / none / none | 13346 | not_enough_signal / none / none | yes | yes | yes |

## Aggregate

- Prompts in battery: 10
- Sessions reaching terminal (final selected): 10
- Sessions producing a meaningful posture: 10
- Truth-integrity ceilings applied: 2
- Withheld honest-failure responses: 3
- Submission / poll errors carried into final selection: 0

## Artifacts in this directory

- `_state.json` — full per-prompt attempt history (sessionId, supersedesSessionId, isFinalSelected, internal classification taxonomy). Internal use only.
- `rerun.json` — machine-readable summary; final selected attempt per prompt only.
- `responses.json` — full bodies of the final selected attempt per prompt (raw + rendered).
- `consistency.json` — primary-vs-consistency_check side-by-side for prompts 6 & 9.
- `REPORT.md` — this report.
- `BUG_REPORT.md` — P0/P1/P2 findings extracted from this run (separate file).
