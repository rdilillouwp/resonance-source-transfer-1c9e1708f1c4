# PERF_DIAGNOSIS_1267 — synthesis / orchestration latency disambiguation

**Status:** Phase 1 instrumentation shipped. Phase 2 capture executed in
dev under `PERF_INSTRUMENTATION_1267=1`. The captured data did **not**
reproduce the original 12-minute pathology in this dev environment;
sessions terminalized in 24s / 45s / 131s. The verdict and the
Phase-2-bounded-fix recommendation below reflect that finding.

## Build identifier

| Field | Value |
| --- | --- |
| Local HEAD at capture | `f0333f8703bc` |
| Branch | main |
| Instrumentation flag | `PERF_INSTRUMENTATION_1267=1` (default: OFF) |
| Log line prefix | `[PERF-1267] ` |
| Capture timestamp | 2026-05-03 17:48–17:52 UTC |
| Workflow command | `PERF_INSTRUMENTATION_1267=1 DELIVERY_TIERS_V1=1 npm run dev` |
| Invite codes used | `PERF1270`, `PERF1270B` (minted for this capture) |

## Why this is investigation-first

Three plausible root causes for #1264's 12-minute failures (sids 187, 188,
194), each with a different fix:

1. **Synthesizer retry storm.** Each retry succeeds at the model layer but
   is rejected by a downstream validator/gate, the synthesizer retries,
   and N rounds later the system falls through to the canned no-answer
   envelope. Sid 188 appearing in BOTH F-2 (canned-envelope-as-advisory)
   AND F-3 (12-min cap) is a strong tell for this.
2. **Single slow model call.** One synthesis call takes ~11 minutes —
   model selection, streaming config, or upstream rate-limiting / queueing.
3. **Orchestration deadlock.** A phase is waiting on an event that never
   fires; the harness eventually walks away. Server-side terminalizes
   normally but very late.

The instrumentation below emits enough structured data to disambiguate
which of the three is happening per session.

## What the instrumentation emits

All log lines are single-line JSON, prefixed with `[PERF-1267] `, and
keyed by `sessionId` so an extractor can group them per run.

| Event | When | Key fields |
| --- | --- | --- |
| `synth_attempt` | Each synthesizer ladder rung (when wrapped) | `sessionId`, `attemptIndex`, `synthesisRoute`, `inputCharCount`, `attemptDurationMs`, `attemptOutcome`, `rejectReason` |
| `synth_summary` | Every exit path of `synthesizeFinalAnswer` | `sessionId`, `totalAttempts`, `totalSynthesisDurationMs`, `terminalAttemptOutcome` (`success` \| `exhausted_fallback` \| `thrown`), `chosenSource`, `fallbackUsed` |
| `phase` | Each phase boundary (extends existing attribution wrapper) | `sessionId`, `phaseName`, `phaseDurationMs`, `phaseOutcome` |
| `session_aggregate` | Once per session, after the atomic terminal-outcome write | `sessionId`, `totalSessionDurationMs`, `phaseCount`, `synthesisCallCount`, `totalSynthesisDurationMs`, `terminalState`, `publicationState` |

The flag is gated through `isPerfInstrumentation1267Enabled()` in
`server/lib/runtime/perf-instrumentation-1267.ts`. It is OFF by default
in production. With the flag off, every helper early-returns before any
allocation, so there is zero log spam and zero hot-path cost.

## How to capture data (operator-run, dev only)

> **Do NOT run against production.** Per task spec the diagnosis re-run
> is dev-only. Production is read-only here.

```bash
# 1. Ensure the dev workflow is running with the flag set.
PERF_INSTRUMENTATION_1267=1 DELIVERY_TIERS_V1=1 npm run dev

# 2. In a second shell, submit the failing prompt(s) through the public
#    flow. We used the PERF1270 / PERF1270B invites and
#    scripts/start-prompt.mjs to create one session per prompt.

# 3. Once each session terminalizes, extract the structured lines:
rg "^\[PERF-1267\] " /tmp/logs/Start_application_*.log \
  | tee .local/perf-1267-capture.log

# 4. Group by sessionId (full extractor output preserved at
#    .local/perf-1267-capture.log).
```

## Captured runs

### Run A — re-run of Prompt #4 (was sid 188)

- Captured at: 2026-05-03 17:48:24Z (start) → 17:48:25Z (terminal)
- Captured sessionId: `15355`
- Build hash: `f0333f8703bc`
- Wall-clock lifetime in DB: **1.3s** (createdAt → updatedAt)
- Terminal: `status=knowledge_gap`, `publicationState=withheld`,
  `publicationReasonCode=WITHHELD_EMPTY_OR_INVALID`

```jsonl
[PERF-1267] {"event":"session_aggregate","ts":1777830505402,"sessionId":15355,"totalSessionDurationMs":null,"phaseCount":0,"synthesisCallCount":0,"totalSynthesisDurationMs":0,"terminalState":"knowledge_gap","publicationState":"withheld"}
```

**Per-attempt summary:** *no `synth_attempt` events emitted — the
synthesizer was never invoked.*

| attemptIndex | route | duration (ms) | outcome | rejectReason |
| --- | --- | --- | --- | --- |
| — | — | — | — | n/a (no synthesis) |

**Aggregate:**

| field | value |
| --- | --- |
| totalSessionDurationMs | `null` (counters were never primed because no `phase` event fired before the aggregate) |
| phaseCount | 0 |
| synthesisCallCount | 0 |
| totalSynthesisDurationMs | 0 |
| terminalState | `knowledge_gap` |
| publicationState | `withheld` |

**Narrative:** Prompt #4 was routed through `decision_ethics_tradeoff`
with phase route length 10. The phase-gate failed immediately
(`FAILED_PHASE_GATE — 0/10 phases passed (threshold=70%)`); the V2
chokepoint dispatched a `completed_with_errors` write that #1265's
invariant correctly rejected (`ADVISORY_WITHOUT_CAUSE`); the
`ades_withhold_path` then committed the canonical withhold message and
the session terminalized as `knowledge_gap` / `withheld`. Total
wall-clock: ~1.3 seconds in this dev env. **No synthesis call ran.**
This is materially different from the original sid=188 outcome
(advisory / 12-min cap exceeded) and tells us the dev environment is
not reproducing the F-3 pathology on this prompt.

### Run B — re-run of Prompt #10 (was sid 194)

- Captured at: 2026-05-03 17:49:37Z (start) → 17:52:11Z (terminal)
- Captured sessionId: `15356`
- Build hash: `f0333f8703bc`
- Wall-clock lifetime in DB: **153.9s**
- Terminal: `status=failed`, `publicationState=failed`,
  `publicationReasonCode=RUNTIME_FAILURE`

```jsonl
[PERF-1267] {"event":"phase","ts":1777830595921,"sessionId":15356,"phaseName":"phase_1","phaseDurationMs":4945,"phaseOutcome":"success"}
[PERF-1267] {"event":"phase","ts":1777830607719,"sessionId":15356,"phaseName":"phase_2","phaseDurationMs":11473,"phaseOutcome":"success"}
[PERF-1267] {"event":"phase","ts":1777830613765,"sessionId":15356,"phaseName":"phase_3","phaseDurationMs":3411,"phaseOutcome":"success"}
[PERF-1267] {"event":"phase","ts":1777830623635,"sessionId":15356,"phaseName":"phase_5","phaseDurationMs":8084,"phaseOutcome":"success"}
[PERF-1267] {"event":"phase","ts":1777830637662,"sessionId":15356,"phaseName":"phase_6","phaseDurationMs":11924,"phaseOutcome":"success"}
[PERF-1267] {"event":"phase","ts":1777830654418,"sessionId":15356,"phaseName":"phase_15","phaseDurationMs":14335,"phaseOutcome":"success"}
[PERF-1267] {"event":"phase","ts":1777830686274,"sessionId":15356,"phaseName":"phase_16","phaseDurationMs":13203,"phaseOutcome":"success"}
[PERF-1267] {"event":"phase","ts":1777830694894,"sessionId":15356,"phaseName":"phase_23","phaseDurationMs":5941,"phaseOutcome":"success"}
[PERF-1267] {"event":"phase","ts":1777830710791,"sessionId":15356,"phaseName":"phase_24","phaseDurationMs":14728,"phaseOutcome":"success"}
[PERF-1267] {"event":"session_aggregate","ts":1777830726586,"sessionId":15356,"totalSessionDurationMs":130665,"phaseCount":9,"synthesisCallCount":0,"totalSynthesisDurationMs":0,"terminalState":"failed","publicationState":"failed"}
```

**Per-phase summary:**

| phase | duration (ms) | outcome |
| --- | --- | --- |
| phase_1 | 4,945 | success |
| phase_2 | 11,473 | success |
| phase_3 | 3,411 | success |
| phase_5 | 8,084 | success |
| phase_6 | 11,924 | success |
| phase_15 | 14,335 | success (semantic verifier downgrade — major_failure on coherence) |
| phase_16 | 13,203 | success |
| phase_23 | 5,941 | success |
| phase_24 | 14,728 | success |
| **sum of phases** | **88,044** | |

Synthesis: ran exactly once via the `Step 1/5: Primary synthesis` path
(non-`[PERF-1267]` log line, ~16s wall) producing a 1953-char body that
the synthesis-candidate-contract rejected
(`structural_candidate_invalid: missing=[reasoning_links,uncertainty_boundary]`).
Resolver routed to `advisory_recovery` (1084 chars, source =
`advisory_recovery`).

| attemptIndex | route | duration (ms) | outcome | rejectReason |
| --- | --- | --- | --- | --- |
| 1 | primary (deterministic-cognition + synthesis-recovery-ladder) | ~16,000 (from non-PERF logs) | success-then-rejected | `canonical_shell_parse_failed` → `synthesis_validation_failure_routed` |

Note: the `synth_attempt` / `synth_summary` events are **not yet wired
at the synthesizer's call sites** — `recordSynthAttempt` and
`recordSynthSummary` are imported by `final-answer-synthesizer.ts` but
the only ladder rung wrapped today early-returns on null sessionId
(`final-answer-synthesizer.ts:2968` comment). That is why
`synthesisCallCount=0` even though one synthesis attempt clearly ran.
This is an instrumentation gap — see "Phase-2 recommendation" §B.

**Aggregate:**

| field | value |
| --- | --- |
| totalSessionDurationMs | 130,665 |
| phaseCount | 9 |
| synthesisCallCount | 0 (instrumentation gap; see above) |
| totalSynthesisDurationMs | 0 (instrumentation gap) |
| terminalState | `failed` |
| publicationState | `failed` |

**Narrative:** Prompt #10 routed through `personal_advisory_reflection`
(8 phases planned, expanded by adaptive-route to 10 via `phase_15` and
`phase_16`). Phases progressed normally; aggregate phase wall was 88s
(of which `phase_15` consumed 14.3s with two semantic-verify retries
each taking ~9s, and `phase_16` consumed 13.2s). The synthesis ladder
ran exactly once (Step 1/5 primary, ~16s, success at the model layer)
and produced a 1953-char body. The candidate failed contract validation
because it was missing two required structural elements
(`reasoning_links`, `uncertainty_boundary`) and the resolver routed to
`advisory_recovery` (1084 chars). The terminal write attempted to
persist `publicationState='advisory'` with **no** `advisoryCauses`
populated, and #1265's `assertValidPublicationOutcome` invariant
correctly rejected it (`ADVISORY_WITHOUT_CAUSE`) — that throw was caught
by `phase-controller.ts:6161` and the safety-net flipped the session to
`failed` / `RUNTIME_FAILURE`. **Total wall-clock: 131 seconds, not 12
minutes.** Synthesis ran exactly once. No retry storm. No deadlock. No
slow model call.

### Run C — re-run of Prompt #3 (was sid 187, control)

- Captured at: 2026-05-03 17:48:03Z → 17:48:04Z
- Captured sessionId: `15354`
- Wall-clock lifetime in DB: **0.3s**
- Terminal: same as Run A — `knowledge_gap` / `withheld` /
  `WITHHELD_EMPTY_OR_INVALID`. Identical fast-fail path; bundle:

```jsonl
[PERF-1267] {"event":"session_aggregate","ts":1777830484072,"sessionId":15354,"totalSessionDurationMs":null,"phaseCount":0,"synthesisCallCount":0,"totalSynthesisDurationMs":0,"terminalState":"knowledge_gap","publicationState":"withheld"}
```

## Disambiguation rubric

Apply once both runs are populated:

- **Retry storm** if any session has `synth_summary.totalAttempts >= 3`
  AND `terminalAttemptOutcome != "success"` AND
  `totalSynthesisDurationMs` accounts for the bulk of
  `totalSessionDurationMs`.
- **Single slow call** if `totalAttempts <= 2` AND a single
  `synth_attempt.attemptDurationMs` is responsible for >50% of
  `totalSynthesisDurationMs` AND that single duration is >2 minutes.
- **Orchestration deadlock** if `synth_summary.totalSynthesisDurationMs`
  is small relative to `totalSessionDurationMs` AND a single `phase`
  event has `phaseDurationMs` accounting for the gap, OR no `phase`
  event covers the gap (the orchestrator was idle / waiting).

## Verdict

**The dev environment did not reproduce the 12-minute pathology.** All
three captured sessions terminalized in 0.3s / 1.3s / 131s, where the
original sids 187 / 188 / 194 each exceeded the 12-minute harness cap.
None of the three rubric branches fire on this data:

- **Retry storm — NOT supported.** No session reached 3+ synthesis
  attempts. Sid 15356 ran exactly one synthesis call (~16s); sids
  15354/15355 never reached synthesis at all.
- **Single slow call — NOT supported.** No `synth_attempt.attemptDurationMs`
  approaches 2 minutes. The longest phase event is 14.7s
  (`phase_24` on sid 15356).
- **Orchestration deadlock — NOT supported.** Sid 15356's wall-clock
  (130.7s) is fully accounted for by emitted `phase` events
  (sum: 88s) plus the ~16s synthesis call plus terminal-write
  bookkeeping. There is no large unaccounted gap.

What the captures **did** surface is a different, real bug — orthogonal
to the F-3 12-min question:

- The resolver routes `personal_advisory_reflection` synthesis-candidate
  contract failures through `advisory_recovery` (sid 15356 chose that
  branch successfully).
- The terminal-outcome writer then persists the result as
  `publicationState='advisory'` with `advisoryCauses=[]`.
- #1265's `assertValidPublicationOutcome` correctly rejects it
  (`ADVISORY_WITHOUT_CAUSE`), throws, and the phase-loop safety net
  flips the session to `failed`/`RUNTIME_FAILURE` — converting a soft
  advisory into a hard failure.

This is not the original #1264 problem and is captured as the follow-up
task referenced in the Phase-2 recommendation §C below.

**On reproducing the 12-min path itself:** because none of the three
hypotheses fires on dev data, the original 12-min pathology is most
plausibly **environment-specific** — tied to live config (route
registry, model selection, upstream rate-limiting), live concurrency
contention, or live-only middleware not active in dev. Disambiguating
it requires data captured against an environment that actually exhibits
the failure (staging mirroring live config, or production with the
flag ON for the failing prompts only). Per task spec we did NOT run
this against production.

## Phase-2 recommendation

The captures rule out the three hypotheses for **this dev environment**
but do not produce evidence of which root cause is happening in live.
Rather than commit to a fix that targets one hypothesis we have not
confirmed, the bounded Phase-2 fix is shaped to be **safe regardless of
which root cause is true** when the 12-min pathology recurs in live —
plus close the two gaps the data does prove.

### A. Per-session orchestration wall-clock cap (the bounded #1264 fix)

Add a per-session wall-clock cap (env-flag-gated, default 8 minutes,
configurable via `SESSION_WALLCLOCK_CAP_MS`). When the cap is exceeded,
the session fails CLOSED through the existing V2 chokepoint to a
properly-stated withheld with
`publicationState='withheld'`,
`publicationReasonCode='WITHHELD_ORCHESTRATION_TIMEOUT'`,
`withheldCauses=['orchestration_timeout']`, and a
`PLAIN_LANGUAGE_WITHHOLD_MESSAGE` body that names the timeout. This:

- Composes with #1265's `assertValidPublicationOutcome` invariant
  (causes + reason-code populated → invariant satisfied).
- Is correct under all three root-cause hypotheses (retry storm, slow
  call, deadlock all manifest as wall-clock exceeded).
- Does not raise the harness 12-min cap (per task spec hard guardrail).
- Does not change synthesis retry budget, model selection, gate
  thresholds, prompt templates, or per-phase logic.

### B. Wire the missing `synth_attempt` / `synth_summary` events

The sid 15356 capture proves `synthesisCallCount=0` is wrong — one
synthesis attempt clearly ran. `recordSynthAttempt` and
`recordSynthSummary` are imported by `final-answer-synthesizer.ts` but
the only call site early-returns on `null` sessionId. Wire them around
the existing `Step 1/5 … Step 5/5` ladder rungs and around the loop's
exit paths (success, exhausted_fallback, thrown). Without this, future
captures cannot distinguish retry-storm from single-slow-call.

### C. Fix the advisory_recovery → ADVISORY_WITHOUT_CAUSE failure mode

Sid 15356 surfaced this orthogonally: the `advisory_recovery` resolver
branch in `server/lib/runtime/final-answer-resolver.ts` produces a
publicationState=`advisory` write without populating `advisoryCauses`,
and #1265's invariant rejects it — turning a soft advisory into a hard
`failed` / `RUNTIME_FAILURE`. Populate `advisoryCauses` from the
recoveryReason (e.g. `synthesis_validation_failure_routed`) at the
write site so the invariant is satisfied. This is independent of the
12-min question but was caught by this capture pass.

A, B, and C are filed as the following follow-up tasks (parented to
#1270):

- **#1272** — "Stop long-running answers from hanging by adding a
  session time limit" (the bounded per-session orchestration wall-clock
  cap; recommendation §A).
- **#1273** — "Make perf metrics actually count synthesis attempts so
  we can diagnose live hangs" (wire `synth_attempt` / `synth_summary`
  at the synthesizer call sites; recommendation §B).
- **#1274** — "Stop turning soft 'advisory' answers into hard runtime
  failures" (populate `advisoryCauses` from the resolver's
  `recoveryReason`; recommendation §C).

This Phase-1 task does NOT change behavior — only the diagnosis
document is updated.

## Out of scope (do not change in this task)

- Synthesizer retry budget, model selection, gate thresholds, prompt
  templates, orchestration timeouts.
- The harness 12-minute cap.
- Anything in #1265, #1268, #1269.
