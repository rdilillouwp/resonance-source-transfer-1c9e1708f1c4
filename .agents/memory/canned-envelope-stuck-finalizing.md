---
name: CANNED_ENVELOPE guard stuck finalizing
description: When persistTerminalOutcome rejects a canned advisory body, the session can get stuck in "finalizing" forever even with watchdog recovery.
---

## The Rule
A session stuck in `finalizing` with repeated `finalization_rescue_completed` + `session_recovery_finalized` audit events but no status update means the CANNED_ENVELOPE_AS_ADVISORY guard fired and blocked `persistTerminalOutcome`, while the finalization claim is simultaneously denied.

## Why
`[persistTerminalOutcome] CANNED_ENVELOPE_AS_ADVISORY` fires when `publicationState='advisory'` but the body matches the canned envelope template. The guard is correct — it prevents fake delivery. But when it fires, the watchdog rescues loop infinitely without a force-exit because the session status column is never updated.

## How to Apply
- Diagnosed by: `BUG-006[CLAIM-DENIED]` + `[FINALIZATION-WATCHDOG] finalizing >Ns with synthesized output present — boundary crossing missed` repeating every minute
- The session AI data will show `synthesisStatus=skipped_with_reason` and `finalizationFatalException` containing `CANNED_ENVELOPE_AS_ADVISORY`
- Fix needed: after N watchdog recovery attempts, force-flip status to `completed_with_errors` with `publication_state='withheld'` and log the guard failure
- Observable output for reporting: use the last `phase_passed` audit log body as scoreable content
