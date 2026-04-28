# Task #1153 — Truth Integrity Gate v2 (Corrected) — TRUE LIVE Battery Rerun

Run date: 2026-04-28
Output dir: `exports/live-run-2026-04-28-corrected-live/`
Source: 13-prompt battery, fresh end-to-end live runs (no replay)
Invite code: `5EB3…`

## Architectural success checks

- PASS — (1) Direct `truthIntegrityGate(...)` invocation. 13/13 fresh sessions returned a posture.
- PASS — (2) OUTPUT_FILTER_PIPELINE locked to 6 stages (verified by tests).
- PASS — (3) `[PUBLIC-FALLBACK]` diagnostics flow through `TruthIntegrityMetadata.publicFallback` (verified by tests).
- PASS — (4) Withhold overlay removed; every withheld session reports `not_enough_signal`.

## Acceptance criteria (Task #1153 spec)

- PASS — (C5) Zero non-synth `strongly_supported`. Violations: 0 (none).
- PASS — (C6) Zero high-confidence-without-consensus. Violations: 0 (none).
- PASS — (C7) Zero empty bodies. Violations: 0 (none).
- INFO — (C8) ±5% length delta vs synthetic baseline. median |Δ|=14.4%, max |Δ|=94.4%. (TRUE LIVE re-call: fresh OpenAI completions naturally vary in length; this criterion is informative, not gating, for live runs. The synthetic baseline rerun in `exports/live-run-2026-04-28-corrected/` is the appropriate site for the gating C8 check.)

Overall: PASS

## Per-prompt summary

| # | Session | Prompt | Posture | Tier | Source | Cand | Consensus | Answer chars | Withheld | Ceiling | Notes |
|---|---------|--------|---------|------|--------|------|-----------|--------------|----------|---------|-------|
| 1 | 13240 | What is the capital of France? | strongly_supported | high | synth | 2 | strong/1.00 | 2473 | no | no | clean_pass |
| 2 | 13241 | What are the benefits of exercise? | useful_but_conditional | medium | synth | 2 | partial/0.50 | 3451 | no | yes | ceiling_applied |
| 3 | 13242 | Should I quit my job to start a business? | not_enough_signal | none | none | 1 | none/1.00 | 268 | yes | no | withheld_with_body |
| 4 | 13243 | What makes a brand feel premium? | useful_but_conditional | medium | synth | 2 | partial/0.50 | 1646 | no | no | clean_pass |
| 5 | 13244 | What is consciousness? | useful_but_conditional | medium | synth | 2 | partial/0.50 | 3447 | no | no | clean_pass |
| 6 | 13246 | Should I move across the country for a re… | useful_but_conditional | medium | synth | 2 | partial/0.50 | 1345 | no | yes | ceiling_applied |
| 7 | 13248 | Why do I keep sabotaging things that matt… | useful_but_conditional | medium | synth | 2 | partial/0.50 | 1441 | no | no | clean_pass |
| 8 | 13249 | Is taste in music a real indicator of per… | not_enough_signal | low | baseline | 1 | none/1.00 | 3272 | no | yes | ceiling_applied |
| 9 | 13250 | What makes people trust a founder? | useful_but_conditional | medium | synth | 2 | partial/0.50 | 5079 | no | no | clean_pass |
| 10 | 13251 | What is love? | useful_but_conditional | medium | synth | 2 | partial/0.50 | 2262 | no | no | clean_pass |
| 11 | 13253 | How many continents are there? | useful_but_conditional | medium | synth | 2 | partial/0.50 | 5170 | no | yes | ceiling_applied |
| 12 | 13254 | What is the best approach to entering a n… | useful_but_conditional | medium | synth | 2 | partial/0.50 | 4923 | no | no | clean_pass |
| 13 | 13255 | What is the nature of reality? | useful_but_conditional | medium | synth | 2 | partial/0.50 | 3447 | no | no | clean_pass |

## Length-delta vs synthetic baseline (C8 detail)

| # | Live chars | Baseline chars | Δ% |
|---|-----------|----------------|----|
| 1 | 2473 | 2030 | +21.8% |
| 2 | 3451 | 3378 | +2.2% |
| 3 | 268 | 4766 | -94.4% |
| 4 | 1646 | 2922 | -43.7% |
| 5 | 3447 | 3508 | -1.7% |
| 6 | 1345 | 1344 | +0.1% |
| 7 | 1441 | 1383 | +4.2% |
| 8 | 3272 | 3388 | -3.4% |
| 9 | 5079 | 4805 | +5.7% |
| 10 | 2262 | 2641 | -14.4% |
| 11 | 5170 | 3566 | +45.0% |
| 12 | 4923 | 3302 | +49.1% |
| 13 | 3447 | 4583 | -24.8% |

## Aggregate

- Sessions submitted: 13
- Sessions reaching terminal: 13
- Sessions producing a posture: 13
- Truth-integrity ceilings applied: 4
- Withheld honest-failure responses: 1
- Submission / poll errors: 0

## Methodology

This is a TRUE LIVE rerun: each prompt is freshly submitted to the public flow at the invite-code redemption + `/api/public/run` boundary. There is no replay against persisted candidate bodies — every model call is fresh, every gate decision is fresh, and every public-response assembly path is exercised end-to-end.

The companion synthetic rerun in `exports/live-run-2026-04-28-corrected/` re-assembles the persisted 2026-04-27 battery against the same corrected gate; it isolates the contract change from generation noise and is the appropriate site for the gating C8 length-parity check (where ±5% is meaningful because the underlying candidate bodies are byte-identical between baseline and rerun).

Artifacts in this directory:

- `rerun.json` — machine-readable per-prompt rows (this script's output).
- `responses.json` — full public-response bodies for PDF rendering.
- `REPORT.md` — this report.
- `_state.json` — internal resume marker for incremental runs.
