---
name: Fail-closed boot seed sequencing
description: Required startup seeds must avoid concurrent cold-start database contention.
---

Required database seed operations must run serially during startup. If a seed still fails, startup must remain fail-closed and the process must not accept application traffic.

**Why:** The production database can accept normal queries and have all required tables/rows while a burst of simultaneous seed writes and reads at cold start causes transient query failures. With a fail-closed bind gate, that turns a transient burst into an endless 500 restart loop.

**How to apply:** Keep the pre-bind seed gate, collect every seed failure for diagnostics, but await each required seed before starting the next. Do not weaken the failure response or turn seed errors into warnings.