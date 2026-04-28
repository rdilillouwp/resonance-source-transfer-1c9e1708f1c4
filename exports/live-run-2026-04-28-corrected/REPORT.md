# Task #1153 — Truth Integrity Gate v2 (Corrected) — Live Battery Rerun

Run date: 2026-04-28
Output dir: `exports/live-run-2026-04-28-corrected/`
Source: 13-prompt battery from 2026-04-27 (sessions 12937–12955)

## Success checks

- PASS — (1) Direct `truthIntegrityGate(...)` invocation. 13/13 sessions returned a posture.
- PASS — (2) OUTPUT_FILTER_PIPELINE locked to 6 stages (verified by `tests/unit/source-precedence.test.ts`).
- PASS — (3) `[PUBLIC-FALLBACK]` diagnostics flow through `TruthIntegrityMetadata.publicFallback` (verified by `tests/unit/truth-integrity.test.ts`).
- PASS — (4) Withhold overlay removed; every withheld session reports `not_enough_signal` (no overlayed substantive answer).

Overall: PASS

## Per-prompt summary

| # | Session | Posture | Tier | Answer chars | Withheld | Ceiling | Notes |
|---|---------|---------|------|--------------|----------|---------|-------|
| 1 | 12937 | strongly_supported | high | 2030 | no | no | clean_pass |
| 2 | 12938 | useful_but_conditional | medium | 3378 | no | no | clean_pass |
| 3 | 12939 | useful_but_conditional | low | 4766 | no | no | clean_pass |
| 4 | 12941 | useful_but_conditional | medium | 2922 | no | no | clean_pass |
| 5 | 12946 | useful_but_conditional | medium | 3508 | no | no | clean_pass |
| 6 | 12947 | useful_but_conditional | medium | 1344 | no | no | clean_pass |
| 7 | 12948 | useful_but_conditional | medium | 1383 | no | no | clean_pass |
| 8 | 12949 | strongly_supported | high | 3388 | no | no | clean_pass |
| 9 | 12950 | useful_but_conditional | medium | 4805 | no | no | clean_pass |
| 10 | 12951 | useful_but_conditional | medium | 2641 | no | no | clean_pass |
| 11 | 12953 | strongly_supported | high | 3566 | no | no | clean_pass |
| 12 | 12954 | useful_but_conditional | medium | 3302 | no | no | clean_pass |
| 13 | 12955 | useful_but_conditional | medium | 4583 | no | no | clean_pass |

## Aggregate

- Sessions loaded: 13/13
- Truth-integrity ceilings applied: 0
- Withheld honest-failure responses: 0

## Methodology

This is a synthetic rerun against persisted live sessions, not a live re-call against OpenAI:

- The Task #1153 changes are entirely in the synthesis → public-response output path.
- The underlying generated content is already in the DB; reinvoking `buildPublicResponseForSession` against the same rows isolates the contract change from generation noise.
- This avoids burning model budget on a cohort whose post-generation state is fully captured.

Artifacts in this directory:

- `rerun.json` — machine-readable per-prompt rows (this script's output).
- `REPORT.md` — this report.
