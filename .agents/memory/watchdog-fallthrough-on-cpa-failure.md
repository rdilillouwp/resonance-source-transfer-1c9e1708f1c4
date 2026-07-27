---
name: Finalization watchdog fallthrough when canonical-publication throws
description: The force_failed watchdog branch called runCanonicalPublicationForSession and crashed silently if it threw terminalization_evidence_incomplete, leaving sessions permanently stuck.
---

## Rule
In `server/index.ts`, the `force_failed` watchdog branch that calls `runCanonicalPublicationForSession` must wrap that call in its own inner try-catch. When `runCanonicalPublicationForSession` throws (e.g. `terminalization_evidence_incomplete` for sessions with zero eligible artifacts), the code must fall through to the `_v2Failure` path rather than logging and silently doing nothing.

**Why:** Sessions with no synthesized output and no eligible artifacts cannot be closed via the canonical publication path (it requires at least one artifact). Without the inner try-catch, the outer catch at the bottom of the watchdog block was the only safety net, and it only logged the error — the session stayed stuck in `finalizing` forever, looping every 60 seconds in the watchdog.

**How to apply:** Always use an inner try-catch around `runCanonicalPublicationForSession` in the watchdog block with a warn log explaining the fallthrough. The fallthrough then proceeds to `_v2Failure` which writes a `failed` terminal state unconditionally.
