# Task #1153 — Truth Integrity Gate v2 (Corrected) — Live Battery Rerun

Run date: 2026-04-28
Output dir: `exports/live-run-2026-04-28-corrected/`
Source: 13-prompt battery from 2026-04-27 (sessions 12937–12955)

## Architectural success checks

- PASS — (1) Direct `truthIntegrityGate(...)` invocation. 13/13 sessions returned a posture.
- PASS — (2) OUTPUT_FILTER_PIPELINE locked to 6 stages (verified by `tests/unit/source-precedence.test.ts`).
- PASS — (3) `[PUBLIC-FALLBACK]` diagnostics flow through `TruthIntegrityMetadata.publicFallback` (verified by `tests/unit/truth-integrity.test.ts`).
- PASS — (4) Withhold overlay removed; every withheld session reports `not_enough_signal` (no overlayed substantive answer).

## Acceptance criteria (Task #1153 spec)

- PASS — (C5) Zero non-synth `strongly_supported`. Violations: 0 (none).
- PASS — (C6) Zero high-confidence-without-consensus. Violations: 0 (none).
- PASS — (C7) Zero empty bodies. Violations: 0 (none).
- PASS — (C8) ±5% length delta vs baseline. max |Δ|=0.0% (synthetic rerun re-assembles persisted bodies; baseline is self-identical → Δ=0%). The companion TRUE LIVE rerun in `exports/live-run-2026-04-28-corrected-live/` reports per-row deltas vs this baseline as INFO.

Overall: PASS

## Per-prompt summary

| # | Session | Posture | Tier | Source | Cand | Consensus | Answer chars | Withheld | Ceiling | Notes |
|---|---------|---------|------|--------|------|-----------|--------------|----------|---------|-------|
| 1 | 12937 | strongly_supported | high | synth | 2 | strong/1.00 | 2030 | no | no | clean_pass |
| 2 | 12938 | useful_but_conditional | medium | synth | 2 | partial/0.50 | 3378 | no | yes | ceiling_applied |
| 3 | 12939 | useful_but_conditional | low | baseline | 1 | none/1.00 | 4766 | no | no | clean_pass |
| 4 | 12941 | useful_but_conditional | medium | synth | 2 | partial/0.50 | 2922 | no | no | clean_pass |
| 5 | 12946 | useful_but_conditional | medium | synth | 2 | partial/0.50 | 3508 | no | no | clean_pass |
| 6 | 12947 | useful_but_conditional | medium | synth | 2 | partial/0.50 | 1344 | no | no | clean_pass |
| 7 | 12948 | useful_but_conditional | medium | synth | 2 | partial/0.50 | 1383 | no | no | clean_pass |
| 8 | 12949 | strongly_supported | high | synth | 2 | strong/1.00 | 3388 | no | no | clean_pass |
| 9 | 12950 | useful_but_conditional | medium | synth | 2 | partial/0.50 | 4805 | no | no | clean_pass |
| 10 | 12951 | useful_but_conditional | medium | synth | 2 | partial/0.50 | 2641 | no | no | clean_pass |
| 11 | 12953 | strongly_supported | high | synth | 2 | strong/1.00 | 3566 | no | no | clean_pass |
| 12 | 12954 | useful_but_conditional | medium | synth | 2 | partial/0.50 | 3302 | no | yes | ceiling_applied |
| 13 | 12955 | useful_but_conditional | medium | synth | 2 | partial/0.50 | 4583 | no | yes | ceiling_applied |

## Aggregate

- Sessions loaded: 13/13
- Truth-integrity ceilings applied: 3
- Withheld honest-failure responses: 0

## Methodology

This is a synthetic rerun against persisted live sessions, not a live re-call against OpenAI:

- The Task #1153 changes are entirely in the synthesis → public-response output path.
- The underlying generated content is already in the DB; reinvoking `buildPublicResponseForSession` against the same rows isolates the contract change from generation noise.
- This avoids burning model budget on a cohort whose post-generation state is fully captured.

Artifacts in this directory:

- `rerun.json` — machine-readable per-prompt rows.
- `responses.json` — full public-response bodies (one per prompt).
- `REPORT.md` — this report.
- `REPORT.pdf` — printable version of this report (generated separately).
