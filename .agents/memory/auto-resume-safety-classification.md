---
name: Auto-resume safety classification before resuming interrupted sessions
description: Why blind resume-from-last-phase is unsafe and what triage a resume path must run first
---

Never resume an interrupted/crashed session by simply replaying from its last completed phase. Before resuming, classify the session into one of three outcomes: `resume` (safe to continue in place), `restart_fresh` (safe to retry but must reset routing/version state first), or `skip` (too anomalous to auto-handle, needs human/manual review).

Signals worth checking before granting `resume`:
- Retry-count anomaly (excessive phase retries logged for the session) → likely a poison-pill input stuck in a retry loop → `skip`, don't keep feeding it.
- Version drift — the session's stamped execution/protocol version no longer matches the currently running version → `restart_fresh` (clear route lock + adaptive-intelligence state, re-stamp current versions) rather than resuming against logic that may no longer exist.
- Stale or missing heartbeat/last-activity timestamp → the session may have died in an unrecoverable way → `restart_fresh` rather than assuming the last-known phase index is still trustworthy.

**Why:** A resume path with no triage will happily loop on a session that will never succeed (retry anomaly), or resume execution against phase/routing logic that has since changed shape (version drift), producing corrupted or contaminated output instead of failing safely.

**How to apply:** Any future "auto-heal", "auto-resume on startup", or crash-recovery feature for long-running multi-phase sessions must run this triage first and route each outcome differently (resume in place / reset-and-restart / leave alone for a human). Claim the session atomically (compare-and-swap on status, not a plain update) before acting, so two recovery sweeps can't double-process the same session.
