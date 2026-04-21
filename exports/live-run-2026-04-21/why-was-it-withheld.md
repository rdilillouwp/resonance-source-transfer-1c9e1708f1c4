# Why the run was withheld — RUN-10266

## Short answer

Phase 1 of the protocol — the very first analysis phase the engine runs after
the Governor classifies the prompt — **failed at runtime**, and the
finalization gate treats any unrecovered first-phase failure as an integrity
breach. That triggered a hardlock, which is the system's "do not publish"
state. No model output was ever delivered to you.

The DB confirms exactly this:

| field             | value (session 10266)                       |
|-------------------|---------------------------------------------|
| `status`          | hardlocked                                  |
| `output_status`   | hardlocked                                  |
| `final_status`    | hardlocked                                  |
| `failure_reason`  | Session hardlocked: integrity violation     |
| `phase_executions`| `phase_1` → status `failed` (only one row)  |
| `current_phase_index` | 0                                       |

Translation in plain language: the Governor classified the run as MEDIUM tier,
the Deterministic Cognition module started, the runtime fired the first phase,
phase 1 came back failed (no further phases executed), and the finalization
gate refused to publish anything. The visible UI then showed:

- `STEP 0 OF 1`, `BREACH`, `Protocol review did not complete`
- `OUTPUT WITHHELD`, `Integrity: 0%`
- the Deep Analysis panel still saying *"Initializing analysis · 0/2 · 54s
  elapsed"* (a separate inconsistency — see the bug report).

## Why phase 1 itself failed (probable causes — needs deeper dig)

Audit telemetry for run 10266 shows the orchestrator launched the cognition
module, but every `module_started` event was emitted with
`module_id: "Mundefined"` — the module identifier is being concatenated as the
literal string `"M" + undefined`. That strongly suggests the module ID
resolution is broken in the path that runs first under the MEDIUM-tier
Deterministic Cognition pipeline, which would cause downstream phase
machinery to be unable to bind a real module to phase 1 and report it as
failed.

That is a real bug worth its own task — the user-visible symptom (a
guaranteed hardlock on every fresh prompt that takes the same path) would
likely reproduce.

## Why the user only saw "OUTPUT WITHHELD" with no explanation

The finalization gate has the structured failure reasons internally
(`server/routes.ts` `[FINALIZATION-GATE]` log lines enumerate things like
`enforcement_coverage_ratio`, `adversarial_failure_unrepaired`,
`spine_integrity_failed`, `epistemic_grounding_failed`), but only the
high-level string `"Session hardlocked: integrity violation"` is written to
the session record, and even that is not surfaced to the public result panel.
This is item **A4 / A1** in the bug report.
