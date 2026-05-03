# PERF_DIAGNOSIS_1267 — synthesis / orchestration latency disambiguation

**Status:** Phase 1 instrumentation shipped. Data capture is operator-run
(see "How to capture data" below). Verdict + Phase-2 recommendation will
be filled in once the operator pastes the captured log lines into the
"Captured runs" section.

## Build identifier

| Field | Value |
| --- | --- |
| Local HEAD at instrumentation merge | (filled at merge time) |
| Branch | main |
| Instrumentation flag | `PERF_INSTRUMENTATION_1267=1` (default: OFF) |
| Log line prefix | `[PERF-1267] ` |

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

> **Do NOT run against production.** Per task spec line 39 the diagnosis
> re-run is dev-only. Production is read-only here.

```bash
# 1. Ensure the dev workflow is running with the flag set.
PERF_INSTRUMENTATION_1267=1 DELIVERY_TIERS_V1=1 npm run dev

# 2. In a second shell, submit the failing prompt(s) through the public
#    flow (e.g. via the seeded invite + the same harness used by #1264).
#    At minimum: re-run the prompt that produced sid=188 (Prompt #4).
#    Also re-run one of: 187 (Prompt #3) or 194 (Prompt #10).

# 3. Once each session terminalizes, extract the structured lines:
rg "^\[PERF-1267\] " /tmp/logs/Start_application_*.log \
  | tee .local/perf-1267-capture.log

# 4. Group by sessionId and paste the per-session bundles into the
#    "Captured runs" section below.
```

## Captured runs

> Paste structured-log bundles per session into the subsections below.
> Each bundle should be the unfiltered set of `[PERF-1267]` lines for one
> sessionId, in chronological order.

### Run A — re-run of Prompt #4 (was sid 188)

- Captured at: _(timestamp)_
- Captured sessionId: _(sid)_
- Build hash: _(commit)_

```jsonl
(paste [PERF-1267] lines for this session here)
```

**Per-attempt summary:**

| attemptIndex | route | duration (ms) | outcome | rejectReason |
| --- | --- | --- | --- | --- |
| _(fill)_ | | | | |

**Aggregate:**

| field | value |
| --- | --- |
| totalSessionDurationMs | |
| phaseCount | |
| synthesisCallCount | |
| totalSynthesisDurationMs | |
| terminalState | |
| publicationState | |

**Narrative:** _(one paragraph: what the timeline shows)_

### Run B — re-run of Prompt #3 or #10

- Captured at: _(timestamp)_
- Captured sessionId: _(sid)_

```jsonl
(paste [PERF-1267] lines for this session here)
```

(Same per-attempt + aggregate tables and narrative.)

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

_(filled after capture)_

## Phase-2 recommendation

_(filled after verdict; out of scope for this task)_

Likely shapes per the task plan:

- **If retry storm:** add a retry budget cap and on exhaustion fail-CLOSED
  to a properly-stated withheld with
  `withheldCauses: ["synthesis_returned_empty_or_invalid"]`. Composes
  with #1265's `assertValidPublicationOutcome` (which already requires
  causes + reason-code on withheld).
- **If single slow call:** investigate model selection, streaming config,
  or upstream queueing. May need a per-call timeout and a retry to a
  different model.
- **If orchestration deadlock:** add a per-phase timeout and a fail-CLOSED
  path.

## Out of scope (do not change in this task)

- Synthesizer retry budget, model selection, gate thresholds, prompt
  templates, orchestration timeouts.
- The harness 12-minute cap.
- Anything in #1265, #1268, #1269.
