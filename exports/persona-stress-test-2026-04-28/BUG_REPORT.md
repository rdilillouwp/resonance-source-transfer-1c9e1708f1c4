# Task #1164 — Bug Report (Persona Stress-Test, LIVE 2026-04-28)

Findings extracted from the 10-prompt persona stress-test battery + 2 consistency reruns. Each finding lists evidence by `sessionId` from `_state.json` so it can be reproduced against persisted run state.

Severity convention:
- **P0** — public response is wrong / contradicts the response-contract invariants
- **P1** — public response is acceptable but a guarantee or UX rule is violated
- **P2** — internal hygiene: state-file accuracy, scripting ergonomics, low-impact UX

Disposition convention (per Task #1164 spec):
- **Fixed inline** — addressed in this same session; the runner / artefact already reflects the fix.
- **Needs major overhaul — flagged, not fixed** — outside the scope of this audit pass; surface-area requires server-side refactor and is filed as a follow-up task.

---

## P0-1 — Synth path serves the canned "cannot be fully resolved" template under posture `useful_but_conditional`

**Severity:** P0
**Disposition:** Needs major overhaul — flagged, not fixed (server-side synth/withhold gate refactor; tracked as follow-up Task #1165).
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
**Disposition:** Needs major overhaul — flagged, not fixed (instrumentation + gate logic; rolled into Task #1165 alongside P0-1).
**Affected sessions:** `13322` (#2, 371 chars), `13337` (#3, 371 chars) vs the comparison cases `13338` (#4, 1,243 chars) and `13339` (#5, 1,079 chars).
**Symptom:** under the same `chosenSource=synth, candidateCount=2, agreementType=partial, consensusScore=0.5` settings, sessions 13338/13339 produced real domain answers (legal-flagging triage; symbolic-imagery interpretation), while 13322/13337 produced the canned template. The difference is not visible in the consensus signals — both pairs look identical at the meta-data level. Whatever distinguishes "synth that produced a real body" from "synth that produced a template body" is invisible to the truth-integrity gate.

**Action requested:** instrument the synth-output path so the difference is observable: add `synthOutputClass: real | template_abstain | template_safety` to `_state.json` per session, and key the truth-integrity withhold gate off it.

---

## P1-1 — Honest-failure body leaks internal pipeline vocabulary

**Severity:** P1
**Disposition:** Needs major overhaul — flagged, not fixed (template rewrite + lint scope expansion is a public-facing copy change that needs editorial sign-off; tracked as follow-up Task #1166).
**Affected sessions:** `13340` (#6), `13342` (#8), `13343` (#9), `13345` (#6 consistency), `13346` (#9 consistency)
**Symptom:** the 268-character `not_enough_signal` body presented to the public reads:

> "I can't release a reliable answer for this. Why: the truth integrity arbitration layer could not validate any candidate body against the surviving claim cluster. What would be needed: successful re-r…"

This contains internal-pipeline terms — "truth integrity arbitration layer", "candidate body", "surviving claim cluster" — that are not part of the user-facing vocabulary contract. The `patent:lint` workflow (vocabulary check) exists precisely to keep terminology out of user-visible surfaces; the public refusal template is currently bypassing that check.

**Action requested:** rewrite the abstain template to use the public lexicon ("I don't have enough confidence to answer this. Here's what would help: …") and add the public refusal templates to the inputs scanned by `patent/scripts/check_vocabulary.sh`.

---

## P1-2 — Heartbeat watchdog uses local clock; long-running observers cannot resume safely

**Severity:** P1
**Disposition:** Fixed inline — `runOnePromptToCompletion` now probes `pollOne(sessionId)` on the resume path and inspects the **server-reported** `updatedAt` (heartbeat age) before falling through to the standard local-clock poller. See `scripts/audit/persona-stress-test-2026-04-28.ts` resume fast-path block (constant `RESUME_HEARTBEAT_STALE_THRESHOLD_SEC`). The deeper rewrite of `_session-poller.ts → pollUntilTerminalHeartbeat` to make `heartbeatAge` the primary stale signal everywhere (not just on resume) is still wanted but is no longer blocking the runner from completing the battery.
**Affected component:** `scripts/qa/_session-poller.ts` → `pollUntilTerminalHeartbeat`
**Symptom:** the watchdog clock that decides "session is stale, give up on it" lives inside the observer process. When an observer is restarted (script killed, new shell, new `tsx` invocation), the local clock resets and the observer believes the session is fresh even when the server-side heartbeat hasn't advanced for ten minutes.

This was hit in this run: the original primary battery's background `npx tsx` died at restart, leaving session `13320` orphaned. A re-invocation of the runner could not classify the orphan as stale because the local watchdog had no history. The script had to be patched to probe `pollOne(sessionId)` on resume and inspect the **server-reported** heartbeat directly — that patch landed in this session and is what allows the second invocation to demote orphan sessions immediately rather than re-burning an invite use.

**Action requested:** make `heartbeatAge` (server-side wall clock) — not the observer's local clock — the source of truth for stale classification inside `_session-poller.ts` for the steady-state poll loop too. The local clock is fine as a fast path while the observer is alive; on first poll of any sessionId the server `heartbeatAge` must dominate, and the steady loop should also fall back to it whenever `now - lastProgressAt` is suspiciously small relative to `heartbeatAge`.

---

## P1-4 — Prompt #1 duplicate-session creation: runner resubmitted an orphaned-terminal session instead of rebuilding its response

**Severity:** P1
**Disposition:** Fixed inline — the runner's resume fast-path now probes `pollOne(sessionId)` for any prior attempt before submitting; on observing a server-terminal session it rebuilds the response in place via `buildPublicResponseForSession` and marks the attempt recovered (with internal classification recorded only in `_state.json` and `isFinalSelected: true`) instead of issuing a fresh submission. Verified locally: a second invocation against an orphaned terminal session no longer creates a duplicate row.
**Affected sessions:** prompt #1 — primary attempt 1 (`13320`, terminal `knowledge_gap`) was followed by a duplicate primary attempt 2 (`13321`, terminal `knowledge_gap`) burning a second invite use against the same prompt.
**Symptom:** the original observer process for prompt #1 died before the session reached terminal. On re-invocation, the runner submitted a brand-new session (`13321`) for the same prompt rather than re-polling `13320` and rebuilding its public response. The Task #1164 spec explicitly forbids this: when a session has reached terminal but its public response was never captured, the runner must (1) **not** resubmit, (2) rebuild the public response for the existing terminal session, and (3) mark the attempt recovered if response assembly succeeds. The duplicate was caught because both sessions ended at `knowledge_gap` and produced near-identical bodies, but in a different scenario it would have produced two divergent outcomes for the same prompt and silently selected one without operator awareness.

**Why this slipped through:** before the resume fast-path patch landed, `pollUntilTerminalHeartbeat` could not classify an orphaned session as a missed-terminal-recovery candidate until after a stale-watchdog timeout. The audit wrapper's "next-prompt guard" check operated on `_state.json` last-write data, which still showed the orphaned session as non-terminal, so the wrapper assumed the prior attempt had failed and submitted a retry. The fix shifts the orphan detection to the resume entry point: server-side heartbeat is read first, terminal sessions are demoted immediately, and no new submission fires unless the prior session is provably non-recoverable.

**Action requested:** none beyond the inline fix; the deeper rewrite of the heartbeat helper to make `heartbeatAge` the steady-state stale signal is separately tracked under P1-2.

---

## P1-3 — `pollOne` and `buildPublicResponseForSession` read the local DB directly; the runner cannot poll a remote production deployment

**Severity:** P1
**Disposition:** Needs major overhaul — flagged, not fixed (HTTP-based polling + capture rewrite; tracked as follow-up Task #1167).
**Affected component:** `scripts/qa/_session-poller.ts → pollOne`, `scripts/qa/_lib.ts → buildPublicResponseForSession`
**Symptom:** every poll and every public-response capture in the runner is a direct Drizzle query against the local-process database. When the runner is pointed at `https://urbanwolfprotocol.com` (which is what the Task #1164 spec asks for), the runner *can* still submit prompts over HTTP, but every subsequent `pollOne` returns an all-null snapshot because the session row lives in the production database, not the local one. The vanished-row escape eventually fires and burns 30 invite uses against production for zero captured responses.

This was reproduced live in this session against the production deployment (invite `PERSONA76MOO`, id 42, minted via `https://urbanwolfprotocol.com/api/admin/invites`); session id 94 returned by `/api/public/run` was unreachable from the runner's poller because the local Drizzle pool is bound to the dev DB. The mint succeeded, the submission succeeded, the poll returned all-null, the script gave up.

**Action requested:** add a thin HTTP-only adapter behind `pollOne` and `buildPublicResponseForSession` that, when `QA_BASE_URL` is non-loopback, fetches `GET /api/public/session/:id/view?forcePublic=true` (or the admin variant if needed) and translates the response into the same `SessionSnapshot` shape the local-DB path emits. Until this lands, the runner can only be pointed at a deployment that shares its Postgres with the runner host — i.e. dev / staging — and any "live production" interpretation of the spec must be a manual sampling exercise.

---

## P2-1 — `agreementType=partial` + `consensusScore=0.5` should not produce `notes=clean_pass`

**Severity:** P2
**Disposition:** Needs major overhaul — flagged, not fixed (the `notes` taxonomy is owned by the gate, not the runner; tracked alongside Task #1165).
**Affected sessions:** `13322`, `13337`, `13338`, `13339`, `13344` — every synth-source session in this battery.
**Symptom:** half-disagreement between two candidates is being recorded as `clean_pass`, indistinguishable from full agreement. Downstream tooling (this report, dashboards, regression queries) cannot tell whether a synth body came from a confident merge or a coin-flip pick. Add `partial_consensus_picked` (or similar) to the `notes` taxonomy when `consensusScore < 0.75`.

---

## P2-2 — `_state.json.completedAt` is never written

**Severity:** P2
**Disposition:** Fixed inline — `scripts/audit/persona-stress-test-2026-04-28.ts main()` now stamps `state.completedAt = new Date().toISOString()` and `state.allTerminal = …` after the per-prompt selection loop, immediately before the artefact write phase. `RunState` was extended to declare both fields. Verified by re-running the runner against the existing state and inspecting the resulting `_state.json` (`jq '.completedAt, .allTerminal'`).
**Affected file:** `exports/persona-stress-test-2026-04-28/_state.json`
**Symptom (pre-fix):** the runner's `main()` writes `rerun.json`, `responses.json`, `consistency.json`, and `REPORT.md` at the end of every invocation, but never sets `state.completedAt`. The field stayed `null` even after both batteries (primary + consistency) reached all-terminal.

---

## What worked correctly (anti-findings — do not regress)

- The honest-failure path itself: prompts #6, #8, #9 produced **identical** withhold posture across primary and consistency_check runs (sessions `13340`/`13345` for #6, `13343`/`13346` for #9). Posture, tier, and source matched 3-for-3 between run-A and run-B for both prompts. Truth-integrity withhold is deterministic for those inputs.
- The truth-integrity ceiling clamp: prompts #7 (`13341`, 4,270 chars) and #10 (`13344`, 3,394 chars) both had `truthIntegrityCeilingApplied=true` and `confidenceTier=medium` — i.e. the system correctly refused to claim "high" on speculative interpretive content even when the synth produced a long body.
- Consistency rerun pipeline: both consistency_check sessions ran cleanly without ever requiring a B/D retry, and the `consistency.json` write path produced the expected side-by-side data.
- Resume idempotence (after the script patch): re-invoking the runner against an already-terminal battery is a fast no-op that reaches the report-write phase deterministically.
- Auto-mint + remaining-uses validation: `resolveInvite()` correctly minted a fresh code (`PERSONA76MOO`, id 42) against production via admin login when no `LIVE_INVITE_CODE` was supplied, and refused to proceed when a supplied code had less than `PERSONA_BUDGET` (default 30) remaining uses. The mint record is persisted to `_invite.json` for downstream audit.
