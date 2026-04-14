# SESSION SURVIVABILITY, TRUST, AND BASELINE INTEGRITY PACK
**Tasks #655–#660 — Full implementation directive**
**Generated:** April 14, 2026
**Context:** Session 88 post-mortem + full codebase audit

This is not six disconnected patches. Treat this as one integrity program with shared invariants, shared diagnostics, and shared acceptance tests.

---

## GLOBAL IMPLEMENTATION RULES

1. **Preserve raw truth artifacts** — Any raw model artifact must be captured before formatting, normalization, summarization, report assembly, or UI transformation.

2. **Separate raw from derived** — Never reuse a single field for both raw content and processed content.

3. **Stage-aware system behavior** — All liveness, timeout, retry, health, and billing logic must be stage-aware. At minimum support: phase execution, baseline generation, synthesis, export generation, persistence/finalization.

4. **Honest labeling** — No recovered, fallback, formatted, summarized, reconstructed, or partial artifact may be labeled as "Standard AI Response," "Final Synthesis," or "Completed Output" unless it is truly that artifact.

5. **Canonical source discipline** — All UI surfaces, exports, comparison panels, reports, and diagnostics must read raw baseline content from one canonical raw baseline field.

6. **No silent failure paths** — Remove silent catches in all affected recovery, billing, state, and persistence flows. If a recovery action fails, log it with stage, artifact state, and reason.

---

## NON-NEGOTIABLES

- Do not leave the baseline path sharing a mutable display field with any formatted derivative
- Do not allow watchdog logic to use stale timestamps from unrelated stages
- Do not let Retry Synthesis rerun or overwrite baseline artifacts
- Do not silently swallow refund/restoration failures
- Do not mark timed-out work as passed
- Do not label any non-raw artifact as "Standard AI Response"

---

## CROSS-CUTTING INVARIANT — Baseline Provenance Contract

Apply across all six tasks. For every session, exactly one of these must be true:

1. Raw baseline exists and is displayed as raw
2. Raw baseline exists and a separately labeled formatted derivative also exists
3. Raw baseline failed and the UI explicitly says "baseline failed"
4. Raw baseline is unavailable and recovered text is explicitly labeled "recovered"

**Never allow:**
- Unlabeled substitution
- Raw/processed field ambiguity
- "Standard AI Response" label on reconstructed, summarized, or formatted text
- Health pass status when baseline provenance is broken

---

## IMPLEMENTATION STRATEGY

**Step 1** — Locate all code paths touching: session watchdog/hung detection, baseline generation, synthesis execution and retry, FullRunReport assembly, session view rendering, comparison/diff rendering, txt/PDF export generation, health monitoring, billing/refund/token restoration, startup/session integrity scans.

**Step 2** — Map all current fields and functions used for: raw baseline capture, processed baseline rendering, synthesis output, fallback/recovered output, stage activity timestamps, report canonicalization. Identify where raw/processed artifacts are merged or overwritten.

**Step 3** — Implement field separation, stage-aware liveness, provenance-safe retry, source-aware monitoring, and billing logging.

**Step 4** — Add or update unit tests, integration tests, regression tests, and snapshot tests where useful.

**Step 5** — Return: exact files changed, exact bug sources found, summary of architectural changes, list of new fields/types/enums added, list of tests added/updated, confirmation of whether each task 655–660 is complete, partial, or blocked.

---

## OUTPUT FORMAT

Return a structured implementation report with these sections:
1. Root causes actually found in code
2. Files changed
3. Data model / type changes
4. Task 655 implementation summary
5. Task 656 implementation summary
6. Task 657 implementation summary
7. Task 658 implementation summary
8. Task 659 implementation summary
9. Task 660 implementation summary
10. Tests added / updated
11. Remaining risks or follow-ups

---

## Task #655 — Activity-Based Hung Session Detection + Stage-Scoped Liveness

### What & Why
Session 88 exposed a fatal watchdog design flaw: the system is still using coarse wall-clock timeout logic that can kill a run even while meaningful work is actively happening. This is especially dangerous during synthesis, baseline generation, export, and persistence, where long-running but healthy work can look "stuck" if the watchdog only watches phase timestamps or a single stale heartbeat. The fix is not just to relax thresholds. The fix is to make liveness stage-aware and activity-driven so the watchdog only intervenes when the specific stage has actually gone silent.

### Done looks like
- Hung session detection no longer relies on a single wall-clock timeout for the whole run
- Separate liveness channels exist for: phase execution, baseline generation, synthesis, export generation, persistence/finalization
- Each channel updates its own activity timestamp whenever meaningful forward progress occurs
- The watchdog evaluates the currently active stage only, not unrelated stale timestamps from prior stages
- Active synthesis can no longer be killed because phase timestamps stopped moving
- Active export can no longer be killed because synthesis timestamps stopped moving
- Active baseline generation can no longer be killed because the main phase loop is idle
- Heartbeat cadence is tightened so legitimate progress is visible before watchdog thresholds are crossed
- `_synthesis` is only marked failed when synthesis itself has gone silent beyond its own threshold or returns an actual failure
- Interrupted runs record the exact stage and reason for watchdog intervention

### Required implementation
- Replace single global hung-session logic with stage-aware liveness logic
- Maintain separate liveness channels for: phase execution, baseline generation, synthesis, export generation, persistence/finalization
- Each channel must track: stage id, last meaningful activity timestamp, current stage status, watchdog threshold
- Watchdog must evaluate the currently active stage only — a stale prior stage timestamp must not kill a currently active downstream stage
- Tighten heartbeat cadence so legitimate progress is visible before thresholds are crossed
- Mark `_synthesis` failed only when synthesis itself goes silent beyond its own threshold or returns an actual failure
- Record watchdog interventions with: session id, stage, last activity timestamp, silence duration, threshold, intervention reason

### Acceptance tests
- Long synthesis run with regular heartbeat updates is never marked hung
- Long baseline generation with regular heartbeat updates is never marked hung
- Export generation after completed synthesis is never marked hung due to stale synthesis timestamps
- Truly silent synthesis is marked failed with stage=synthesis
- Truly silent baseline generation is marked failed with stage=baseline
- Watchdog logs always identify active stage, last activity timestamp, threshold, and intervention reason

### Relevant files
- `server/lib/runtime/phase-controller.ts:1185-1210`
- `server/lib/runtime/phase-controller.ts:1510-1528`
- `server/storage.ts:1425-1446`
- `server/lib/runtime/final-answer-synthesizer.ts:2255-2280`

---

## Task #656 — Synthesis Failure UX, Retry, and Provenance-Safe Recovery

### What & Why
When phases complete but synthesis fails, the current UX collapses into a misleading or empty state. Users are left with a run that appears partially complete without a clear explanation of what succeeded, what failed, and what can be recovered. The retry path also needs to be source-safe: retrying synthesis must not regenerate, mutate, or relabel baseline artifacts. Recovery needs to preserve provenance instead of flattening every failure into generic "execution interrupted" language.

### Done looks like
- The UI clearly distinguishes: phase success + synthesis failure; baseline success + synthesis failure; baseline failure + protocol success; both baseline and synthesis failure
- When synthesis fails, the session view explains exactly what happened in plain language
- A Retry Synthesis action is available when prior completed phase state is sufficient to retry without rerunning the whole session
- Retry Synthesis does not regenerate baseline output and does not overwrite prior raw baseline artifacts
- If emergency fallback output exists, it is displayed with explicit provenance labeling: "Fallback Output," "Recovered Partial Output," or "Emergency Summary"
- The UI never labels fallback or recovered text as the final synthesized result
- Users can see which artifacts are safe, partial, failed, or recovered
- The run report records original synthesis failure reason, retry attempts, retry outcomes, and fallback provenance

### Required implementation
- Distinguish all four UI/result states explicitly
- Add Retry Synthesis when completed phase state is sufficient — must reuse existing phase state, not rerun baseline, not overwrite raw baseline artifacts
- Surface emergency fallback output with explicit provenance labels — never labeled as final synthesis
- Persist: original synthesis failure reason, retry attempt count, retry outcomes, fallback provenance

### Acceptance tests
- Completed phases + failed synthesis shows clear failure explanation and Retry Synthesis button
- Retry Synthesis succeeds and reuses existing phase state without rerunning baseline
- Retry Synthesis failure preserves original failure history and labels fallback correctly
- Emergency fallback appears only with explicit fallback labeling
- No fallback artifact is ever labeled as final synthesis or Standard AI Response

### Relevant files
- `client/src/components/home/comparison-panels.tsx:416-522`
- `server/routes.ts:412-433`
- `server/lib/runtime/phase-controller.ts:1510-1527`
- `client/src/pages/session-runner.tsx`

---

## Task #657 — Progressive State Integrity + Baseline Artifact Persistence Contract

### What & Why
Session 88 suggests that accumulated decision state can be lost or corrupted between phase execution, synthesis, report building, and display. That same integrity gap can also affect baseline artifacts, especially if raw baseline text is later overwritten, normalized, or rebound to the wrong display field. The system needs a formal persistence contract for progressive state so every critical artifact survives write, read, retry, and report assembly without silent mutation.

### Done looks like
- A formal progressive state contract exists for: phase outputs, accumulated decision state, synthesis inputs, baseline request metadata, raw baseline text, formatted baseline derivatives, final report bindings
- Every critical write is followed by a read-back validation on the persisted value
- State integrity validation runs at: phase completion, synthesis start, synthesis completion, report assembly, session load/startup repair scan
- Raw baseline persistence is validated separately from any formatted or summarized derivative
- No single field is reused for both raw baseline text and processed baseline text
- Startup integrity scans detect and flag sessions where: raw baseline is missing but formatted baseline exists, "Standard AI Response" points to a processed derivative, synthesis input state is incomplete despite phase completion
- Integrity failures generate structured diagnostics instead of silently degrading behavior

### Required implementation
- Create formal progressive state contract covering all critical artifact types
- Implement write-then-read validation at: phase completion, synthesis start, synthesis completion, report assembly, startup/session-load integrity scan
- Raw baseline persistence must be validated separately from any derivative
- Add integrity scans that detect: raw baseline missing while formatted baseline exists, Standard AI Response pointing at a processed derivative, incomplete synthesis input state despite completed phases, canonical report fields bound to wrong source artifact
- Integrity failures must emit structured diagnostics, not silent degradation

### Acceptance tests
- Phase state survives phase completion → synthesis start → synthesis completion without field loss
- Raw baseline survives model receipt → DB write → FullRunReport assembly → UI display unchanged
- Startup scan flags any session with raw/processed baseline ambiguity
- Write-then-read validation fails loudly if persisted value differs from in-memory source
- Corrupted test session is flagged with specific missing/mismatched field diagnostics

### Relevant files
- `server/lib/runtime/phase-controller.ts:5414-5422`
- `server/lib/runtime/phase-controller.ts:942-949`
- `server/index.ts:330-392`
- `server/storage.ts`
- `server/lib/runtime/deterministic-cognition.ts:836-839`

---

## Task #658 — Session Health Monitoring Accuracy + Display Source Mismatch Detection

### What & Why
The current health monitoring is too coarse and too optimistic in some places while also being too aggressive in others. It can falsely label active work as stuck and also fail to surface trust-critical mismatches like "raw baseline missing, formatted baseline displayed." Monitoring needs to become artifact-aware, stage-aware, and source-aware so the system reports the true health of the run and the truthfulness of what the user is seeing.

### Done looks like
- Health monitoring emits independent status for: phase execution, baseline generation, synthesis, export generation, final persistence, display binding integrity
- The monitor can emit warning events for: `baseline_truth_mismatch`, `display_source_mismatch`, `raw_missing_formatted_present`, `active_stage_not_stuck`, `silent_stage_timeout`
- Timed-out phases are never marked "passed"
- Timed-out synthesis is never marked "completed"
- If raw baseline is missing but a formatted derivative exists, health status becomes warning or fail, not pass
- If the UI binding source differs from the canonical raw field for a raw-labeled panel, health status becomes warning or fail
- Synthesis heartbeat audit logs include timestamps, stage ids, silence duration, and final health verdict
- Watchdog thresholds and health status reason strings are visible in diagnostics

### Required implementation
- Emit independent health state for: phase execution, baseline generation, synthesis, export generation, persistence/finalization, display binding integrity
- Add warning/error events: `baseline_truth_mismatch`, `display_source_mismatch`, `raw_missing_formatted_present`, `active_stage_not_stuck`, `silent_stage_timeout`
- Timed-out phases must never be marked passed; timed-out synthesis must never be marked completed
- If raw baseline is missing but formatted baseline exists, health cannot pass cleanly
- If a raw-labeled panel binds to a processed field, health becomes warning/fail
- Add synthesis heartbeat audit logs with timestamps, stage ids, silence duration, and final health verdict

### Acceptance tests
- Active synthesis with fresh heartbeat logs remains healthy
- Timed-out synthesis is marked failed, never passed
- Raw baseline missing + processed baseline present emits `raw_missing_formatted_present`
- Raw-labeled panel bound to processed field emits `display_source_mismatch`
- Health dashboard reflects separate statuses for baseline, synthesis, export, and display integrity

### Relevant files
- `server/lib/runtime/executors/phase-executor.ts:414-435`
- `server/routes.ts:3807-3812`
- `server/storage.ts:1579-1603`
- `server/lib/runtime/phase-controller.ts:1185-1210`

---

## Task #659 — Credit, Billing, and Failure-Path Reliability

### What & Why
Failure handling is only trustworthy if billing and restoration paths are equally trustworthy. Silent catch blocks around credit restoration, token unmarking, or state persistence can leave users paying for broken runs while also hiding the actual failure mechanism from operators. As the system gains stage-specific failure and recovery paths, billing must become equally stage-aware so credits, refunds, and audit trails reflect what actually happened.

### Done looks like
- Silent catch blocks are removed from: credit restoration, token unmarking, state persistence tied to failure recovery, refund eligibility decision paths
- Failure-path logging includes the exact failed stage: baseline, phase execution, synthesis, export, persistence/finalization
- Credit restoration logic understands partial delivery states
- Runs that fail before meaningful deliverables are created are handled differently from runs that delivered usable artifacts
- Refund/token restoration decisions are fully logged with reason codes
- Billing logs capture whether the user received: no usable artifact, baseline only, protocol output only, partial recovery/fallback only, or full completed deliverables
- Operators can audit every failed-billing outcome from logs without reconstructing it manually

### Required implementation
- Remove silent catch blocks from: credit restoration, token unmarking, failure-linked state persistence, refund eligibility decision paths
- Make billing stage-aware — log the exact failed stage with each restoration decision
- Billing and restoration decisions must include delivered artifact state enum: no_artifact, baseline_only, protocol_only, fallback_only, full_complete
- Persist reasoned audit records for: refund eligibility, token restoration outcome, recovery failures, operator-visible billing diagnostics

### Acceptance tests
- Baseline failure before any usable artifact logs proper refund eligibility path
- Synthesis failure after completed phases logs delivered artifact state accurately
- Export failure after successful synthesis logs export-stage failure without losing credit audit trail
- Token unmark / refund failures are visible in logs and never disappear in silent catch blocks
- Billing audit record always includes stage, artifact state, and restoration outcome

### Relevant files
- `server/routes.ts:11660-11668`
- `server/routes.ts:12578-12584`
- `server/routes.ts:4048-4055`
- `server/routes.ts:4080-4088`
- `server/lib/runtime/deterministic-cognition.ts:836-839`
- `server/lib/runtime/phase-controller.ts:4832`
- `server/lib/runtime/phase-controller.ts:5065`
- `server/lib/runtime/phase-controller.ts:5135`

---

## Task #660 — Standard AI Response Truth-Lock and Raw Baseline Preservation

### What & Why
The product currently presents a "Standard AI Response" / baseline panel that can diverge from the actual raw model completion. That destroys control-group integrity, comparison trust, and debugging clarity. A baseline is only useful if it is preserved exactly as received from the model and displayed honestly. Any formatted, summarized, reconstructed, retried, or fallback derivative must be stored separately and labeled truthfully.

### Done looks like
- Every baseline request stores the exact outbound request payload used for the standard model call
- Every baseline run stores: model id, parameters, request messages, raw inbound completion text, receive timestamp
- The canonical raw baseline text is stored before any parsing, formatting, or normalization
- `FullRunReport` preserves separate fields for: `baseline_request`, `baseline_raw_text`, `baseline_rendered_text`, `baseline_summary`, `baseline_source_type`
- `baseline_source_type` is an explicit enum: `raw`, `formatted`, `summary`, `fallback`, `recovered_partial`, `unavailable`
- The Standard AI Response panel always binds to `baseline_raw_text` when `baseline_source_type = raw`
- Formatted baseline derivatives are stored separately and explicitly labeled as formatted/summarized/parsed
- If fallback, timeout recovery, retry reconstruction, or emergency summarization is used, the panel label changes accordingly and never says "Standard AI Response"
- Session view, comparison view, diff panel, completed run report, txt export, and PDF export all read the raw baseline section from the same canonical `baseline_raw_text` field
- A visible warning appears if displayed text and canonical raw baseline text differ
- Audit logs capture: baseline request created, baseline raw received, baseline transformed, baseline display source selected
- Interrupted runs never silently substitute reconstructed text under the raw baseline label

### Required implementation

**A. Canonical baseline artifact model** — Enforce distinct fields for `baseline_request`, `baseline_model`, `baseline_parameters`, `baseline_raw_text`, `baseline_rendered_text`, `baseline_summary`, `baseline_source_type`. No field shared between raw and processed content.

**B. Capture raw before any mutation** — Immediately after the standard model call returns, persist exact request messages, model id, parameters, raw response text, and receive timestamp — before any parser, formatter, report builder, or UI normalization logic runs.

**C. UI truth-lock** — The "Standard AI Response" panel must bind only to `baseline_raw_text` when `baseline_source_type = raw`. If displayed baseline is anything else, label must change: "Formatted Baseline," "Baseline Summary," "Recovered Baseline Summary," or "Baseline Unavailable."

**D. Report and export canonicalization** — Session view, comparison view, diff panel, completed run report, txt export, and PDF export all read the raw baseline section from the same canonical `baseline_raw_text` field.

**E. Mismatch detection** — If displayed text differs from canonical raw baseline text for a raw-labeled surface: emit a visible warning, log a structured integrity event, fail relevant tests.

**F. Interrupted-run honesty** — If raw baseline is missing: do not silently substitute a reconstructed artifact. Display "Baseline unavailable" or explicitly labeled recovered text.

### Acceptance tests
- Known prompt run shows identical raw baseline across logs, DB, UI, txt export, and PDF export
- Formatter-enabled run preserves raw baseline while separately generating formatted derivative
- Interrupted baseline run shows "Baseline unavailable" or "Recovered baseline summary," never "Standard AI Response"
- FullRunReport serializer/deserializer preserves raw baseline unchanged
- UI binding test fails if raw-labeled panel is wired to a processed field

### Relevant files
- `server/lib/runtime/final-answer-synthesizer.ts`
- `server/lib/runtime/phase-controller.ts`
- `server/routes.ts`
- `client/src/components/home/comparison-panels.tsx`
- `shared/schema.ts`
