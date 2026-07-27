---
name: Benchmark sessionDone terminal status coverage
description: The bench-runner collect script originally had a hardcoded subset of terminal statuses that missed 5 valid terminal session states, causing the runner to loop indefinitely on those sessions.
---

## Rule
`sessionDone` in `collect-control-pairs.ts` must match ALL entries in the server's authoritative terminal-session-status set. Any divergence causes the bench-runner to poll indefinitely on sessions that have legitimately ended.

**Why:** The original hardcoded list `["completed","failed","knowledge_gap"]` missed `completed_with_errors`, `degraded`, `hardlocked`, `hardlocked_reviewable`, and `interrupted`. Sessions that ended in any of these states were never detected as done, causing the bench-runner to hang until timeout.

**How to apply:** If the server's terminal session status set ever gains new entries (check `shared/session-state-machine.ts` TERMINAL_SESSION_STATUSES), the inline `terminalSessionStatuses` Set in `collect-control-pairs.ts` must be updated to match. The bench-runner also checks `publicationState` against `["certified","advisory","withheld","failed"]` — those publication states don't need updating unless the publication layer adds a new terminal publication state.
