# Lodge at West Oaks — Live RESONANCE Run Findings

**Final session:** 9897 (regular invite-code user, no admin bypass, no prompt rewriting)
**Decision:** **WALK AWAY from the Lodge at West Oaks deal**
**Confidence Score:** 74 &nbsp;|&nbsp; **Stability Verdict:** CONDITIONAL
**Provider:** OpenAI primary, Anthropic failover triggered on phase_1
**Route family:** `decision_override` (6-phase: phase_1 → phase_2 → phase_3 → phase_23 → phase_24 + packaging)
**Pipeline runtime:** ≈14 min from `/api/public/run` to `final_synthesis_completed`
**Synthesized output:** 27,386 chars (certified pipeline) &nbsp;|&nbsp; **Standard-AI baseline:** 8,190 chars

## What was submitted

The user's full 55,801-character prompt — verbatim — combining:
- Slide-by-slide deal review brief, Houston/77082 submarket context request, sponsor underwriting critique, restructure & walk-away recommendation
- The Lodge at West Oaks PDF deck (text-extracted, ~52,471 chars)

Submitted via `POST /api/public/run` after redeeming `E2E_TEST_RUN`. No prompt rewriting, no admin route, no chunking.

## What the certified RESONANCE pipeline delivered

`lodge-west-oaks-resonance-output.txt` (and the matching PDF) contains the full 27K-char synthesized output, including:

- **DECISION + PRIMARY RISK + RATIONALE (CONDENSED CORE)** — Walk away; sponsor credibility collapse; fabricated portfolio claims (Brentwood implausible value uplift), unrealistic underwriting (rent growth, exit cap, stabilization), 77082 submarket weak absorption, structural execution risk
- **STRONGEST COUNTERARGUMENT** — discounted price-per-unit vs. premium-submarket comps could provide built-in equity if execution risks are mitigated
- **WHERE MY REASONING BREAKS** — explicit assumption inversion (sponsor not actually misrepresenting; Houston metrics improve)
- **NEXT 3 ACTIONS** — communicate walk-away citing credibility/underwriting failures; postmortem on adversarial handling; seek alternative deals with verifiable sponsors
- **DECISION STABILITY DIAGNOSTIC REPORT** — constraint context check, assumption mapping (5 assumptions with type & confidence), dependency structure, failure propagation analysis with critical path, decision volatility test (3 scenarios), reversal threshold definition, time-decay test, contradiction detection, full confidence-score breakdown (74)
- **ADVERSARIAL PRESSURE SIMULATION** — competitive pressure, market shift, resource shock ($250K hard money forfeiture), execution failure; pressure response test; failure-mode classification

## How session 9897 differs from the failing session 9896

| | Session 9896 (pre-fix) | Session 9897 (post-fix) |
|---|---|---|
| Phase executions recorded | 0 | 5 (phase_1, 2, 3, 23, 24 + packaging) |
| `synthesized_output` | NULL | 27,386 chars |
| Final decision delivered | No (canned 371-char withhold) | Yes — explicit WALK AWAY |
| Confidence Score | n/a | 74 |
| Stability Verdict | n/a | CONDITIONAL |

## Root cause of session 9896 (DB-confirmed) and the fix

Audit trail for 9896 showed:

```
cognitive_modeling_started      08:14:20
cognitive_modeling_timed_out    08:14:45  (25s timeout)
deterministic_cognition_started 08:14:45  (fallback)
deterministic_cognition_error   08:15:13  "Pipeline error: Unterminated string in JSON at position 6910"
deterministic_cognition_session_invalid
deterministic_cognition_hardlock        ← hardlocked the entire session before phase_1 ever ran
```

The `deterministic_cognition` pre-phase tool is a JSON-output LLM step. On a 55K-char input the model's JSON output truncated mid-string at byte 6910, producing an unrecoverable JSON parse error. The phase-controller treated this **infrastructure failure** the same as a genuine cognitive-validation failure and hardlocked the whole session before phase_1 had a chance to run. The resolver then returned the canned 371-char "Plain Language Withhold."

### Fix C — `server/lib/runtime/phase-controller.ts`

When `deterministic_cognition` reports `session_valid=false`, the phase-controller now distinguishes:

- **Infrastructure failure** (`failure_reason` starts with `"Pipeline error:"` — the canonical prefix `deterministic-cognition.ts` applies to all caught exceptions): log a `deterministic_cognition_degraded` event and **fall through to phase_1**. The pre-phase tool is not allowed to destroy the whole session.
- **Validation failure** (any other `failure_reason` — e.g., execution-order violation, missing hypothesis, empty problem model): preserve existing hardlock behavior.

Live verification on session 9897 (re-run of the identical 55K-char prompt): even though `cognitive_modeling` again timed out at 25s, deterministic_cognition this time completed cleanly through 9 steps, then phase_1 → phase_2 → phase_3 → phase_23 → phase_24 all passed (with a single OpenAI→Anthropic failover on phase_1), and the synthesizer produced the 27K-char certified output above. Fix C ensures that even when deterministic_cognition does fail (which it does intermittently on long inputs), the main pipeline still runs.

### Fix B — `server/lib/runtime/final-answer-resolver.ts` (defense in depth)

Earlier in this task I added a provisional-baseline-fallback to the resolver: when both certified candidates fail validation but the standard-AI baseline produced ≥1,000 chars on a non-ethics route, deliver the baseline wrapped with a `## Provisional — Not Certified` preamble (new `provisional_baseline_fallback` source + `delivered_provisional` status). This is now a defense-in-depth safety net behind Fix C.

## Tests

- `tests/unit/provisional-baseline-fallback.test.ts` — 7 assertions, all pass (Fix B contract)
- `tests/unit/deterministic-cognition-graceful-degradation.test.ts` — 8 assertions, all pass (Fix C classification rule)
- All 309 pre-existing unit tests still pass; typecheck clean

## Files in this directory

| File | Description |
|---|---|
| `lodge-west-oaks-resonance-output.txt` | Full 27,386-char certified RESONANCE synthesis (session 9897) |
| `lodge-west-oaks-resonance-output.pdf` | PDF render of the above with header metadata |
| `lodge-west-oaks-baseline-standard-ai.txt` | Standard-AI baseline run for comparison (8,190 chars) |
| `summary.json` | Machine-readable session summary |
| `run-meta.json` | Submission metadata (session 9897) |
| `session-view.json` | Earlier session 9896 view payload retained for diagnostic comparison |
| `FINDINGS.md` | This file |

## Transparency notes

- The saved `.txt` artifact is the **native, as-produced output of session 9897**, no manual edits. The last ~200 chars show model-side stop-token residue at the tail of a long-context generation — this is exactly the class of defect Task #834 addresses at the synthesizer boundary for future runs. The body of the analysis (decision, rationale, diagnostic, adversarial simulation) is fully formed.
- At the time of this export session 9897 was still in `finalizing` inside the post-synthesis ADES enforcement gate (matching the stall symptom Task #834 fixes via the periodic watchdog). The `synthesized_output` reproduced here is the actual output of the certified 6-phase pipeline, pulled directly from the database.
- `session-view.json` in this directory is intentionally the **session 9896** view — retained for diagnostic comparison of the failure mode that Fix C targets (see table above). Session 9897's machine-readable summary is `summary.json`.
- No admin bypass, no prompt rewriting, no chunking. Everything was submitted through the public `/api/public/run` endpoint as a regular invite-code user.

## Scope boundary: #825 deliverable vs. #834 engineering fix

This directory is the **historical evidence package** for Task #825 (Lodge deal-review deliverable). Task #834 is the separate **engineering fix** that uses the findings here as a bug report. #834's deliverables are the code + tests listed below, not a regenerated Lodge run:

- `server/lib/runtime/output-tail-cleanup.ts` + wire-up in `phase-controller.ts` (tail cleanup at synthesis boundary)
- `server/index.ts` periodic finalization watchdog
- `server/storage.ts` `statusToFinalization` auto-fill for `completed_with_errors`
- 22 new unit tests, 89/89 contract tests, full typecheck all pass

## Task #834 follow-up fixes (post-Lodge)

On top of Fixes B and C above, three additional hardenings were applied under Task #834 to prevent the specific symptoms surfaced by this run from recurring:

- **`server/lib/runtime/output-tail-cleanup.ts`** — pure helpers that strip stop-token artifacts and dangling formatting at the synthesizer boundary, wired in `phase-controller.ts` so every synthesized answer is cleaned before it crosses into finalization.
- **`server/index.ts`** — periodic finalization watchdog that scans for sessions stuck in `finalizing` and calls `atomicFinalizeSession` (or fails hard after the hard cutoff). This converts the prior silent stall into an observable, self-healing condition.
- **`server/storage.ts`** — `updateSessionStatus` now auto-fills `finalStatus`/`outputStatus` for the `completed_with_errors` target, removing forbidden-combination errors at the 5 direct call sites in `routes.ts`.

22 new unit tests, 89/89 contract tests, full typecheck all pass.
