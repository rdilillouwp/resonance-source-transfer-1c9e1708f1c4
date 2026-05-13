> **Technical draft materials for attorney review only. Not valid as filed. Not legal advice. Not a substitute for a registered patent attorney or patent agent. All claims and disclosures require attorney review, reformulation, and final approval before filing.**

# Document 35: Canonical Session State Machine, Background System & Concurrency Controls
## RESONANCE Runtime Engine — Patent Disclosure

---

## 1. Canonical Session State Machine (`shared/session-state-machine.ts`)

### 1.1 Overview

A single source of truth for all session status taxonomies in the system, implemented as an explicit state machine with defined legal transitions and canonical combination enforcement.

### 1.2 Three-Layer Status Taxonomy

**Layer 1 — Session Status (`sessions.status`):**

Non-terminal statuses (may transition further):
- `in_progress`, `running`, `finalizing`, `awaiting_clarification`

Terminal statuses (MUST NOT change without admin override):
- `completed`, `completed_with_errors`, `degraded`, `hardlocked`, `hardlocked_reviewable`, `knowledge_gap`, `failed`, `interrupted`

**Layer 2 — Final Status (`sessions.finalStatus`):**
- `certified`, `advisory`, `withheld`, `failed`

**Layer 3 — Output Status (`sessions.outputStatus`):**
- `delivered`, `pending`, `withheld`, `none`

### 1.3 Legal Combination Enforcement

The state machine defines the only legal (status, finalStatus, outputStatus) triples that may be persisted. Any storage write attempting an illegal combination is rejected at the persistence layer — not at application logic. Example illegal combinations:
- `status=completed` with `finalStatus=failed` (completed sessions must have a non-failed final status)
- `status=hardlocked` with `outputStatus=delivered` (hardlocked sessions cannot have delivered output)

### 1.4 Terminal Guard

The `evaluateTerminalGuard()` function checks whether a status transition is blocked:

- Protected terminal statuses: `failed`, `completed`, `hardlocked`, `hardlocked_reviewable`, `knowledge_gap`
- Non-terminal targets that cannot overwrite terminal statuses: `in_progress`, `running`, `finalizing`, `completed_with_errors`
- Admin override bypasses the guard (tracked in audit log)

Returns: `{ updated: true }` on allowed transition, `{ updated: false, reason: "..." }` on blocked transition.

### 1.5 Ghost Session Detection

Two ghost-session reclassification predicates:

**Completed-ghost predicate**: A `completed` session is reclassified only when it has no `session_input` audit row AND zero phase executions. Normal completed sessions are never re-scanned.

**In-progress ghost predicate**: Classifies as `no_input_recorded` (no session_input audit log) or `execution_pipeline_stalled` (has input, no phase exec/heartbeat, and session age > stall threshold, default 60s).

### 1.6 Completion Invariants

`validateCompletionInvariants()` enforces that sessions saved as `completed` or `completed_with_errors` must carry a non-empty `standardOutput` field. This is the baseline contract anchor — a session cannot be completed without it.

---

## 2. Session State Transitions (`server/lib/runtime/session-state-transitions.ts`)

### 2.1 Named Transition Functions

Every interlayer state transition is defined as an explicit named function — callers must not assemble `(status, finalStatus, outputStatus, failureReason)` tuples by hand:

- `transitionToRunning()` — session began phase execution
- `transitionToFinalizing()` — phases complete, synthesis beginning
- `transitionToCompleted(pubState)` — synthesis complete, output published
- `transitionToFailed(reason)` — unrecoverable failure
- `transitionToHardlocked(code, reason)` — hardlock triggered
- `transitionToKnowledgeGap()` — structured knowledge-gap terminal state

### 2.2 Terminal Outcome V2 Routing

Under TERMINAL_OUTCOME_V2, each transition routes through a single V2 writer that performs status + finalization + publication-state updates in one atomic transaction, eliminating the partial-state window the legacy two-write pattern could produce.

The V2 writer checks for `terminalStateLocked = true` on the session before writing — locked sessions are immutably blocked from overwrite.

### 2.3 Locked State Immutability

`terminalStateLocked = true` (set in `adaptiveIntelligence.decisionState`) prevents any V2 writer from overwriting the current terminal state, even through admin paths that bypass the terminal guard.

---

## 3. Session State Guards (`server/lib/runtime/session-state-guards.ts`)

Pure, side-effect-free guard functions usable in unit tests without a database:

- `evaluateTerminalGuard()` — state transition blocker
- `shouldReclassifyCompletedAsGhost()` — ghost detection for completed sessions
- `classifyGhostInProgress()` — ghost detection for in-progress sessions
- `validateCompletionInvariants()` — baseline contract enforcement

---

## 4. Background System (`server/lib/background/`)

### 4.1 Background Lifecycle (`lifecycle.ts`)

Manages the lifecycle of background processing workers:
- Start/stop coordination
- Graceful shutdown with in-flight operation completion
- Error recovery and restart logic

### 4.2 Session Watchdog Alarms (`session-watchdog-alarms.ts`)

Periodic background process that scans for ghost sessions:
- Detects `in_progress` sessions that have stalled beyond the stall threshold
- Detects `completed` sessions with no actual execution (ghost completions)
- Reclassifies detected ghosts with appropriate status and audit log entries
- Never terminates a still-advancing session (advancement detected by progress signature)

### 4.3 Failure Alarm (`failure-alarm.ts`)

Background monitor for systematic failure patterns:
- Tracks consecutive failure rates per session type
- Emits admin alerts when failure rate exceeds threshold
- Referenced in the mirror-drift alert system (`server/lib/alerts/mirror-drift-alert.ts`)

---

## 5. Concurrency Controls

### 5.1 Concurrency Throttle (`server/lib/runtime/concurrency-throttle.ts`)

Rate-limits concurrent phase executions within a session:
- Prevents unbounded parallel execution of phases that share resources
- Configurable concurrency limit per session
- Waiters queue and resume as slots become available
- Non-blocking: queued callers use async/await without blocking the event loop

### 5.2 Phase Loop Safety Net (`server/lib/runtime/phase-loop-safety-net.ts`)

Guards against infinite retry loops in phase execution:
- Tracks retry count per phase per session
- Hard cap on retries (configurable, default enforced)
- On cap breach: escalates to hardlock rather than continuing to retry

### 5.3 Phase Loop Error Classifier (`server/lib/runtime/phase-loop-error-classifier.ts`)

Classifies phase loop failures to determine recovery strategy:
- `provider_timeout`: retry with backoff
- `provider_error`: retry with alternate provider if available
- `validation_failure`: retry with corrected prompt
- `hard_failure`: do not retry; escalate immediately

### 5.4 Phase Token Budget (`server/lib/runtime/phase-token-budget.ts`)

Per-phase token allocation management:
- Each phase has a declared max-token budget
- Budget tracked across retry attempts (total tokens across all attempts counted)
- Budget exhaustion triggers graceful degradation rather than hard failure

### 5.5 Phase Timing Budget (`server/lib/runtime/phase-timing-budget.ts`)

Per-phase wall-clock time budget:
- Each phase has a declared max-duration budget
- Budget exhaustion triggers the `phase-loop-error-classifier` with `provider_timeout`
- Timing data fed into performance instrumentation

---

## 6. Performance Instrumentation (`server/lib/runtime/perf-instrumentation-1267.ts`)

Structured per-phase performance recording:
- Tracks actual vs. budgeted token and time usage per phase
- Aggregated into session-level cost and speed metrics
- Admin-visible in the Cost & Speed Dashboard
- Used for protocol optimization and provider billing reconciliation

---

## 7. Novelty Summary for Attorney

| System | Key Novel Feature |
|--------|------------------|
| Canonical state machine | Three-layer status taxonomy with legal combination enforcement at persistence layer |
| Terminal guard | Named transition functions with state-transition graph enforcement |
| terminalStateLocked | Immutable terminal state preventing even admin overwrite |
| Ghost session detection | Two predicates: completion-ghost and in-progress-ghost with advancement tracking |
| Session watchdog | Background advancement detection preventing alive-session reclassification |
| Phase loop safety net | Retry cap with escalation to hardlock rather than infinite retry |
| Phase token/timing budget | Per-phase resource budgets with graceful degradation on exhaustion |

---

## 8. Attorney Notes

- The **canonical session state machine** with legal-combination enforcement at the persistence layer (not application logic) is novel in AI systems — it applies database constraint thinking to AI session state management.
- The **`terminalStateLocked` flag** providing immutable terminal state even against admin override is a strong novelty element — worth a specific dependent claim.
- The **ghost session detection predicates** (particularly the advancement-detection approach for in-progress sessions) may have prior art in distributed systems heartbeat monitoring — attorney should assess.
- The **phase token/timing budget** system applied to individual AI model calls (not just overall session) is worth a dependent claim within the execution governor claims.
