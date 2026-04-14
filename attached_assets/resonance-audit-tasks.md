# RESONANCE Protocol — Audit & Repair Task Pack
**Generated:** April 14, 2026
**Session context:** Session 88 post-mortem + full codebase audit
**Tasks covered:** #655, #656, #657, #658, #659

---

## Task #655 — Activity-Based Hung Session Detection: Remove Wall-Clock Kills

### What & Why
The system currently kills sessions based on wall-clock time rather than actual activity. There are three separate kill timers — none of which distinguish between "still working" and "frozen":

1. `SYNTHESIS_TIMEOUT_MS = 120s` (phase-controller.ts) — hard-kills the entire synthesis pipeline at 120 seconds, even when it's actively calling APIs and making progress.
2. Hard upper bound in storage cleanup — kills any session older than 20 minutes wall-clock, regardless of whether it has been touching its heartbeat continuously.
3. The synthesis heartbeat fires every 90 seconds — too sparse to reliably feed the activity signal within the current kill windows.

The correct architecture already exists in the codebase: `lastPhaseCompletedAt` — a timestamp updated via `touchLastPhaseCompleted` every time a phase or synthesis step completes work. The stale-session cleanup already uses it (Rule 1a: no progress in 10 minutes → stale). This is the right signal. A session that is still updating this timestamp is alive. A session that goes silent for 10+ minutes is genuinely hung.

All wall-clock kills need to be replaced with activity-based silence detection against this existing signal.

### Done looks like
- A session running synthesis for 5 minutes while actively calling APIs is never killed mid-flight because of a wall-clock limit — it runs until it's done.
- A session that genuinely hangs (no heartbeat, no phase writes, no API responses) for 10 continuous minutes is correctly identified as stuck and marked failed.
- The synthesis heartbeat fires every 30 seconds so `lastPhaseCompletedAt` is reliably updated throughout long synthesis runs.
- The hard 20-minute wall-clock upper bound in storage cleanup is removed. The only hung-session kill is the activity-based Rule 1a (silence for 10+ minutes via `lastPhaseCompletedAt`).
- Session 88-style runs — all 7 phases pass, synthesis takes 3-4 minutes — complete and deliver output.
- The `_synthesis` phase execution record is marked "failed" (not "passed") when synthesis genuinely errors, so audit logs are accurate.

### Out of scope
- Frontend UI changes for surfacing failures (covered by Task #656)
- Progressive state investigation (covered by Task #657)
- The per-call timeout inside `callSynthesis` — that stays, it protects against a genuinely hung individual API call
- The per-call timeout in `retry-manager.ts` for phase AI calls — those are fine, they wrap individual calls not whole sessions

### Implementation steps
1. **Remove the outer synthesis pipeline kill** — Delete `SYNTHESIS_TIMEOUT_MS = 120_000` and the `Promise.race` wrapping `synthesizeFinalAnswer` in phase-controller.ts. Await `synthPromise` directly. The per-call timeouts inside `callSynthesis` (120s per individual API call) remain as-is — they handle genuinely stuck network calls.
2. **Fix the synthesis heartbeat frequency** — Change the `setInterval` calling `touchLastPhaseCompleted` during synthesis from 90s to 30s. This ensures the activity signal stays current throughout long synthesis runs.
3. **Remove the hard wall-clock upper bound from session cleanup** — In storage.ts, remove the Rule 1b query that kills any `in_progress` session older than 20 minutes wall-clock. Rule 1a (no activity in 10 minutes via `lastPhaseCompletedAt`) is the only correct kill signal. Extend the Rule 1a silence window from 10 to 15 minutes to give synthesis room after the last phase heartbeat.
4. **Fix synthesis phase exec status on genuine failure** — When the synthesis catch block fires for a real error (not a timeout we just removed), mark `_synthPhaseExecId` as "failed" not "passed", and include `synthesisError: true` in the audit details.

### Relevant files
- `server/lib/runtime/phase-controller.ts:1185-1210`
- `server/lib/runtime/phase-controller.ts:1510-1528`
- `server/storage.ts:1425-1446`
- `server/lib/runtime/final-answer-synthesizer.ts:2255-2280`

---

## Task #656 — Synthesis Failure: User Communication & Retry

### What & Why
When synthesis fails after all phases complete, the user currently sees "OUTPUT: Unavailable" with no explanation and no path forward. They have no idea what went wrong, no way to retry, and no way to see even the degraded emergency fallback output that the system does produce. This is what happened in session 88 — the user ran the full protocol for 10+ minutes, saw 7/7 phases complete, and received absolutely nothing with no explanation.

Three changes are needed: (1) show the user a clear, honest explanation when output is unavailable; (2) add a retry synthesis button so a completed run can re-attempt synthesis without re-running all phases; (3) surface the emergency contract output when it exists rather than showing nothing.

### Done looks like
- When a session completes phases but synthesis fails, the deep analysis panel shows a clear message: "Analysis completed — synthesis timed out. Your phase results are preserved. Click Retry to synthesize." Not just "OUTPUT: Unavailable."
- A "Retry Synthesis" button appears in the UI for any completed session where `protocolOutput` is null but phases completed. Clicking it calls a backend endpoint that re-runs only the synthesis step against the already-stored phase outputs.
- When the emergency fallback delivers output to `publicDecisionOutput` (and `synthesizedOutput` is null), the UI displays it with a visible "Degraded Quality" marker so the user gets something rather than nothing.
- Admin sessions log shows the synthesis failure reason inline (not just a generic "failed" status).

### Out of scope
- Changing the synthesis timeout or partial output logic (covered by Task #655)
- Changing the progressive state pipeline (covered by Task #657)

### Implementation steps
1. **Retry synthesis endpoint** — Add a backend route `POST /api/session/:id/retry-synthesis` (admin or session-owner authenticated) that fetches the stored phase outputs and runs `synthesizeFinalAnswer` again. Guards against retrying a session that is still running.
2. **Synthesis failure explanation in UI** — In the deep analysis panel, replace the silent "OUTPUT: Unavailable" with a descriptive message when `runState === "failed"` and `!status.protocolOutput`. Show phase completion count to confirm that work wasn't lost. Add the Retry Synthesis button wired to the new endpoint.
3. **Emergency fallback display** — Add `publicDecisionOutput` to the session status API response. In the deep analysis panel, if `protocolOutput` is null but `publicDecisionOutput` is non-null, display it with a degraded-quality banner and a note explaining it's an emergency fallback.
4. **Admin session log synthesis reason** — Expose `standardError` (which contains `SYNTHESIS_FAILURE: All recovery steps failed — ...`) in the admin sessions table so operators can see what failed without digging through audit logs.

### Relevant files
- `client/src/components/home/comparison-panels.tsx:416-522`
- `server/routes.ts:412-433`
- `server/lib/runtime/phase-controller.ts:1510-1527`
- `client/src/pages/session-runner.tsx`

---

## Task #657 — Progressive State Integrity: Prevent & Diagnose Silent Loss

### What & Why
Session 88 logged: "Progressive state missing/corrupt — creating initial state for synthesis." This means the accumulated decision state built across all 7 phases was gone by the time synthesis started. Starting synthesis with an empty initial state instead of 7 phases of accumulated intelligence means slower, lower-quality synthesis that is more likely to consume the full timeout budget. The root cause is unknown — state is written after each phase, but something between the last phase and synthesis start caused it to be unreadable.

There is no alerting, no validation on write, and no diagnostic trail showing which phase wrote what. The failure is only discovered when synthesis begins, at which point it's too late to recover.

### Done looks like
- A new audit event `progressive_state_validation_failed` fires whenever a phase writes decision state and the immediately subsequent read-back does not match what was written, identifying exactly which phase caused a state loss.
- When progressive state is missing at synthesis start, the session audit log includes a timeline showing the last phase that successfully wrote state, enabling diagnosis.
- If state is found to be null/corrupt at synthesis start, the synthesizer logs all 7 phase outputs it is falling back to, so the resulting synthesis quality can be assessed.
- A server-startup integrity check scans for any sessions currently in `running` or `finalizing` state that have `progressiveStatePhases` count less than `routePhaseCount`, and emits a warning log for each so operators can spot recurring state loss patterns.

### Out of scope
- Changing what the synthesizer does with the fallback state (that's synthesis reliability / UX tasks)
- Any UI changes

### Implementation steps
1. **Write-then-read validation per phase** — After each phase writes progressive decision state to `updateSessionAdaptiveIntelligence`, immediately read it back and compare `progressiveStatePhases.length`. If the read-back doesn't match, emit `progressive_state_validation_failed` audit log with phase ID, expected count, and actual count.
2. **Richer synthesis-start diagnostic** — When the "Progressive state missing/corrupt" branch fires at synthesis start, log the full `progressiveStatePhases` array from what was stored in `adaptiveIntelligence`, the count of phase outputs available, and timestamp of last known good write, so the failure can be diagnosed from logs alone.
3. **Startup integrity scan** — On server startup, after the existing session recovery loop, query sessions in `running`/`finalizing` state and check if their stored `progressiveStatePhases` count is fewer than their `routePhaseCount`. Log a structured warning for each gap found.

### Relevant files
- `server/lib/runtime/phase-controller.ts:5414-5422`
- `server/lib/runtime/phase-controller.ts:942-949`
- `server/index.ts:330-392`
- `server/storage.ts`

---

## Task #658 — Session Health Monitoring Accuracy

### What & Why
The stuck session watchdog uses a 2-minute audit log silence threshold to decide if a session is hung. Synthesis routinely runs for 3-5 minutes and writes no audit logs during that time — only `touchLastPhaseCompleted` (which is not an audit log). So every synthesis run triggers the "stuck" detector at the 2-minute mark. The only guard against the watchdog restarting a live synthesis is a single in-process memory check (`isSessionActive`). If that check is ever wrong — server restart, edge case in registration — the watchdog attempts a full loop restart while synthesis is mid-flight.

Two related issues compound this: the phase executor marks its result object `status: "passed"` when a phase times out (so downstream validators and constraint selection see a "passed" phase even when the phase timed out and produced placeholder output), and the watchdog itself uses `detectStuckSessions(2)` — 2 minutes — while the function defaults to 15 when called without an argument.

### Done looks like
- Synthesis writes a lightweight audit log heartbeat every 60 seconds during its run (a new action: `synthesis_heartbeat`) so the stuck detector can see activity and does not flag a working synthesis as hung.
- The stuck session watchdog threshold is raised from 2 minutes to 8 minutes, giving synthesis meaningful room before the detector can fire.
- When a phase times out, the result object passed downstream has `status: "timed_out"` instead of `status: "passed"`. Downstream processing (decision state accumulation, constraint selection, ADES) handles `"timed_out"` as a degraded-but-present phase rather than a clean pass.
- A timed-out phase is marked in the audit log as `phase_timed_out` (not `phase_passed`) so the audit trail is accurate.

### Out of scope
- Removing the per-call timeouts inside individual phase AI calls — those are correct and stay
- Synthesis outer timeout (covered by Task #655)
- Frontend changes

### Implementation steps
1. **Synthesis audit log heartbeat** — During synthesis, emit a `synthesis_heartbeat` audit log entry every 60 seconds alongside the existing `touchLastPhaseCompleted` call. This feeds the stuck-session detector so it sees continuous activity and does not flag running synthesis.
2. **Raise watchdog stuck threshold** — Change the `detectStuckSessions(2)` call in the watchdog to `detectStuckSessions(8)` — 8 minutes of complete silence before a session is considered hung. This gives synthesis full room to run.
3. **Fix phase timeout result status** — In the phase executor timeout catch block, change `status: "passed"` on the result object to `status: "timed_out"`. Update all downstream consumers (decision state merger, constraint selection, ADES validator, score calculation) to treat `"timed_out"` as a degraded contribution rather than a clean pass.
4. **Correct phase timeout audit entry** — Write `phase_timed_out` to the audit log when a phase times out, not `phase_passed`. This makes the audit trail accurate and means admins can see timed-out phases in session reviews.

### Relevant files
- `server/lib/runtime/executors/phase-executor.ts:414-435`
- `server/routes.ts:3807-3812`
- `server/storage.ts:1579-1603`
- `server/lib/runtime/phase-controller.ts:1185-1210`

---

## Task #659 — Credit & Billing Operation Reliability

### What & Why
When a session fails, is cancelled, or is blocked before starting, the system attempts to restore the user's run credit and unmark their session token. These are billing-critical operations — if they fail silently, the user loses a credit they should get back with no audit trail, no retry, and no way to know it happened.

In multiple code paths throughout routes.ts, these three operations are called with `.catch(() => {})` — a completely empty catch that eats any failure without logging:
- `tryUnmarkSessionTokenUsed(runToken).catch(() => {})`
- `addAccountRunBalance(runUserSession.accountId, 1).catch(() => {})`
- `restoreRunCredits(runUserSession.inviteCodeId).catch(() => {})`

Some code paths (SPINE cancel, blocked-session hardlock) already do this correctly — they log errors and have audit entries. But the inconsistency means some failure paths silently eat billing errors while others handle them properly. The same `restoreRunDebit` helper function that handles the fast-fail path uses `.catch(() => {})` too.

A related issue: `persistCognitionState` in the deterministic cognition error handler also uses `.catch(() => {})`. If this fails, the accumulated decision state from that phase is silently lost — which is a confirmed root cause of the progressive state going missing at synthesis time (session 88).

### Done looks like
- All calls to `tryUnmarkSessionTokenUsed`, `addAccountRunBalance`, and `restoreRunCredits` in failure/cancel paths log an error and write an audit entry if they fail, rather than silently dropping.
- Failed credit restoration attempts are visible in the admin audit log with the session ID, the operation that failed, and the amount that wasn't restored.
- `persistCognitionState` in the cognition error handler logs a structured warning (not silent) when it fails, including which session and phase lost state. This directly feeds the progressive state diagnostic from Task #657.
- No change to the happy path — successful operations are unchanged.

### Out of scope
- Automatic retry of failed credit operations (log-and-alert is sufficient for this task)
- Frontend changes
- Changes to the billing model or credit system

### Implementation steps
1. **Audit credit restoration failures** — Replace `.catch(() => {})` with a logged error plus audit log entry on all calls to `tryUnmarkSessionTokenUsed`, `addAccountRunBalance`, and `restoreRunCredits` that are in session failure, cancellation, or fast-fail paths. Write a `credit_restoration_failed` audit log entry for each failure with session ID, operation name, and error message.
2. **Fix silent `persistCognitionState` catch** — In the deterministic cognition error handler (deterministic-cognition.ts), replace `await persistCognitionState(sessionId, state).catch(() => {})` with a logged warning that includes session ID and phase context. This makes progressive state loss visible in logs and feeds Task #657's diagnostic work.
3. **Audit `catch (_) {}` blocks in phase-controller** — Replace the three completely empty `catch (_) {}` blocks at the spine integrity and ECPE processing sites with logged warnings that include the session ID and what operation failed. Silent empty catches at these points mean critical phase state writes can fail without any trace.

### Relevant files
- `server/routes.ts:11660-11668`
- `server/routes.ts:12578-12584`
- `server/routes.ts:4048-4055`
- `server/routes.ts:4080-4088`
- `server/lib/runtime/deterministic-cognition.ts:836-839`
- `server/lib/runtime/phase-controller.ts:4832`
- `server/lib/runtime/phase-controller.ts:5065`
- `server/lib/runtime/phase-controller.ts:5135`
