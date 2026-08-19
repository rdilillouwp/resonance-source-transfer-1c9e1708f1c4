---
name: Post-merge nested timeout layers
description: How child command timeouts interact with the platform post-merge timeout.
---

## Rule

Treat a post-merge timeout as two independent limits: the configured hook budget and
any timeout applied to an individual command. A healthy one-time historical
maintenance pass must have a per-step limit sized for the largest expected backlog,
not for a routine no-op run.

**Why:** A historical backfill can continue making valid progress after a short
per-command timeout expires. The resulting exit code can look like a platform setup
timeout even when the configured hook budget is much larger.

**How to apply:** When a merge hook times out, first identify which timeout emitted
the exit code. Keep migrations and correctness checks fail-closed, but increase the
specific maintenance step's bound only when its normal work is confirmed and
idempotent. Re-run the complete hook after the change.