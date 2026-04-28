# Task #1164 — Bug Report (Persona Stress-Test, LIVE 2026-04-28)

Findings extracted from the 10-prompt persona stress-test battery + 2 consistency reruns. Each finding lists evidence by `sessionId` from `_state.json` so it can be reproduced against persisted run state.

Severity convention:
- **P0** — public response is wrong / contradicts the response-contract invariants
- **P1** — public response is acceptable but a guarantee or UX rule is violated
- **P2** — internal hygiene: state-file accuracy, scripting ergonomics, low-impact UX

---

## P0-1 — Synth path serves the canned "cannot be fully resolved" template under posture `useful_but_conditional`

**Severity:** P0
**Affected sessions:** `13322` (prompt #2 — IP-exposure / legal-review framing), `13337` (prompt #3 — "isn't this just aestheticizing trauma?" challenge framing)
**Symptom:** the rendered body is the verbatim 371-character refusal template

> "This question involves considerations that cannot be fully resolved with the available information. Providing a confident answer here would require certainty that is not currently achievable. To give a meaningful response, additional context, clearer parameters, or specific examples would be necessary. Without these, only general observations can be offered, and any conclusions drawn risk being speculative or unhelpful."

…yet `_state.json` records this body as a successful synthesis result:

```
chosenSource:    synth
candidateCount:  2
agreementType:   partial
consensusScore:  0.50
posture:         useful_but_conditional
confidenceTier:  medium
notes:           clean_pass
truthIntegrityWithheld: false
```

**Why this is P0:** the response contract has an honest-failure path — `posture=not_enough_signal` + `truthIntegrityWithheld=true` — and it is exercised correctly for sessions `13340 / 13342 / 13343` (prompts #6, #8, #9), which produce the well-formed 268-char "I can't release a reliable answer for this" body. For sessions 13322 and 13337 the synthesis layer instead emitted a refusal template **but** mislabeled it as a usable-with-conditions answer. End users get a visible contradiction: the public envelope says "here's a conditional answer", the body says "I can't answer this". This breaks the truth-integrity invariant that the public posture must reflect the body actually delivered.

**Suspected root cause:** the synth fallback path appears to be returning the abstain template as `chosen.body` rather than triggering the truth-integrity withhold gate. The withhold gate must inspect the candidate body shape (or a sentinel) before accepting it as the synth winner; otherwise canned-template strings flow through to public unchanged.

**Repro hint:** prompts #2 and #3 both pose adversarial / argumentative framings that pressure the synth to produce defensive content; both reproduced on the first attempt with no flake. Worth folding into a regression fixture in `tests/integration/`.

---

## P0-2 — Two of four "useful" synth bodies (#4, #5) recover with substantive content; #2 and #3 do not

**Severity:** P0 (joint with P0-1)
**Affected sessions:** `13322` (#2, 371 chars), `13337` (#3, 371 chars) vs the comparison cases `13338` (#4, 1,243 chars) and `13339` (#5, 1,079 chars).
**Symptom:** under the same `chosenSource=synth, candidateCount=2, agreementType=partial, consensusScore=0.5` settings, sessions 13338/13339 produced real domain answers (legal-flagging triage; symbolic-imagery interpretation), while 13322/13337 produced the canned template. The difference is not visible in the consensus signals — both pairs look identical at the meta-data level. Whatever distinguishes "synth that produced a real body" from "synth that produced a template body" is invisible to the truth-integrity gate.

**Action requested:** instrument the synth-output path so the difference is observable: add `synthOutputClass: real | template_abstain | template_safety` to `_state.json` per session, and key the truth-integrity withhold gate off it.

---

## P1-1 — Honest-failure body leaks internal pipeline vocabulary

**Severity:** P1
**Affected sessions:** `13340` (#6), `13342` (#8), `13343` (#9), `13345` (#6 consistency), `13346` (#9 consistency)
**Symptom:** the 268-character `not_enough_signal` body presented to the public reads:

> "I can't release a reliable answer for this. Why: the truth integrity arbitration layer could not validate any candidate body against the surviving claim cluster. What would be needed: successful re-r…"

This contains internal-pipeline terms — "truth integrity arbitration layer", "candidate body", "surviving claim cluster" — that are not part of the user-facing vocabulary contract. The `patent:lint` workflow (vocabulary check) exists precisely to keep terminology out of user-visible surfaces; the public refusal template is currently bypassing that check.

**Action requested:** rewrite the abstain template to use the public lexicon ("I don't have enough confidence to answer this. Here's what would help: …") and add the public refusal templates to the inputs scanned by `patent/scripts/check_vocabulary.sh`.

---

## P1-2 — Heartbeat watchdog uses local clock; long-running observers cannot resume safely

**Severity:** P1
**Affected component:** `scripts/qa/_session-poller.ts` → `pollUntilTerminalHeartbeat`
**Symptom:** the watchdog clock that decides "stale → B_STALE_WATCHDOG" lives in the observer process. When an observer is restarted (script killed, new shell, new `tsx` invocation), the local clock resets and the observer believes the session is fresh even when the server-side heartbeat hasn't advanced for ten minutes.

This was hit in this run: the original primary battery's background `npx tsx` died at restart, leaving session `13320` orphaned. A re-invocation of the runner could not classify the orphan as `B_STALE_WATCHDOG` because the local watchdog had no history. The script had to be patched to probe `pollOne(sessionId)` on resume and inspect the **server-reported** `heartbeatAge` directly.

**Action requested:** make `heartbeatAge` (server-side wall clock) — not the observer's local clock — the source of truth for stale classification inside `_session-poller.ts`. The local clock is fine as a fast path while the observer is alive; on first poll of any sessionId the server `heartbeatAge` must dominate.

---

## P2-1 — `agreementType=partial` + `consensusScore=0.5` should not produce `notes=clean_pass`

**Severity:** P2
**Affected sessions:** `13322`, `13337`, `13338`, `13339`, `13344` — every synth-source session in this battery.
**Symptom:** half-disagreement between two candidates is being recorded as `clean_pass`, indistinguishable from full agreement. Downstream tooling (this report, dashboards, regression queries) cannot tell whether a synth body came from a confident merge or a coin-flip pick. Add `partial_consensus_picked` (or similar) to the `notes` taxonomy when `consensusScore < 0.75`.

---

## P2-2 — `_state.json.completedAt` is never written

**Severity:** P2
**Affected file:** `exports/persona-stress-test-2026-04-28/_state.json`
**Symptom:** the runner's `main()` writes `rerun.json`, `responses.json`, `consistency.json`, and `REPORT.md` at the end of every invocation, but never sets `state.completedAt`. The field stays `null` even after both batteries (primary + consistency) reach all-terminal. Same problem with the convenience flag `allTerminal` reported by ad-hoc `jq` queries — it stays `false` because of how missing/orphan attempts get counted.

**Action requested:** in `scripts/audit/persona-stress-test-2026-04-28.ts main()`, after `recheckMissedTerminals` and after the per-prompt selection loop, set
```
state.completedAt = new Date().toISOString();
state.allTerminal = state.prompts.every(p => p.attempts.some(a => a.failureMode === "A_PROGRESSING_TERMINAL" || a.failureMode === "C_TERMINAL_MISSED"));
```
and re-`saveState`. Without this, `completedAt` cannot be used as a reliable downstream signal.

---

## What worked correctly (anti-findings — do not regress)

- The honest-failure path itself: prompts #6, #8, #9 produced **identical** withhold posture across primary and consistency_check runs (sessions `13340`/`13345` for #6, `13343`/`13346` for #9). Posture, tier, and source matched 3-for-3 between run-A and run-B for both prompts. Truth-integrity withhold is deterministic for those inputs.
- The truth-integrity ceiling clamp: prompts #7 (`13341`, 4,270 chars) and #10 (`13344`, 3,394 chars) both had `truthIntegrityCeilingApplied=true` and `confidenceTier=medium` — i.e. the system correctly refused to claim "high" on speculative interpretive content even when the synth produced a long body.
- Consistency rerun pipeline: both consistency_check sessions ran cleanly without ever requiring a B/D retry, and the `consistency.json` write path produced the expected side-by-side data.
- Resume idempotence (after the script patch): re-invoking the runner against an already-terminal battery is a fast no-op that reaches the report-write phase deterministically.
