# Task #1153 — Truth Integrity Gate v2 (Corrected) — TRUE LIVE Battery Rerun

Run date: 2026-04-28
Output dir: `exports/live-run-2026-04-28-corrected-live/`
Source: 13-prompt battery, fresh end-to-end live runs (no replay)
Invite code: `5EB3…`

## Success checks

- PASS — (1) Direct `truthIntegrityGate(...)` invocation. 13/13 fresh sessions returned a posture.
- PASS — (2) OUTPUT_FILTER_PIPELINE locked to 6 stages (verified by tests).
- PASS — (3) `[PUBLIC-FALLBACK]` diagnostics flow through `TruthIntegrityMetadata.publicFallback` (verified by tests).
- PASS — (4) Withhold overlay removed; every withheld session reports `not_enough_signal`.

Overall: PASS

## Per-prompt summary

| # | Session | Prompt | Posture | Tier | Answer chars | Withheld | Ceiling | Notes |
|---|---------|--------|---------|------|--------------|----------|---------|-------|
| 1 | 13240 | What is the capital of France? | strongly_supported | high | 2473 | no | no | clean_pass |
| 2 | 13241 | What are the benefits of exercise? | useful_but_conditional | medium | 3451 | no | no | clean_pass |
| 3 | 13242 | Should I quit my job to start a business? | not_enough_signal | none | 268 | yes | no | withheld_with_body |
| 4 | 13243 | What makes a brand feel premium? | useful_but_conditional | medium | 1646 | no | no | clean_pass |
| 5 | 13244 | What is consciousness? | useful_but_conditional | medium | 3447 | no | no | clean_pass |
| 6 | 13246 | Should I move across the country for a relation… | useful_but_conditional | medium | 1345 | no | no | clean_pass |
| 7 | 13248 | Why do I keep sabotaging things that matter to me? | useful_but_conditional | medium | 1441 | no | no | clean_pass |
| 8 | 13249 | Is taste in music a real indicator of personality? | not_enough_signal | low | 3272 | no | no | clean_pass |
| 9 | 13250 | What makes people trust a founder? | useful_but_conditional | medium | 5079 | no | no | clean_pass |
| 10 | 13251 | What is love? | useful_but_conditional | medium | 2262 | no | no | clean_pass |
| 11 | 13253 | How many continents are there? | useful_but_conditional | medium | 5170 | no | no | clean_pass |
| 12 | 13254 | What is the best approach to entering a new mar… | useful_but_conditional | medium | 4923 | no | no | clean_pass |
| 13 | 13255 | What is the nature of reality? | useful_but_conditional | medium | 3447 | no | no | clean_pass |

## Aggregate

- Sessions submitted: 13
- Sessions reaching terminal: 13
- Sessions producing a posture: 13
- Truth-integrity ceilings applied: 0
- Withheld honest-failure responses: 1
- Submission / poll errors: 0

## Methodology

This is a TRUE LIVE rerun: each prompt is freshly submitted to the public flow at the invite-code redemption + `/api/public/run` boundary. There is no replay against persisted candidate bodies — every model call is fresh, every gate decision is fresh, and every public-response assembly path is exercised end-to-end.

Artifacts in this directory:

- `rerun.json` — machine-readable per-prompt rows (this script's output).
- `responses.json` — full public-response bodies for PDF rendering.
- `REPORT.md` — this report.
- `_state.json` — internal resume marker for incremental runs.
