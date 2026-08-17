---
name: Wait for server to be fully up before running canary or tests
description: Never start a canary, readiness run, or integration test until the server restart is confirmed serving on port 5000.
---

**Rule:** After calling WorkflowsRestart, always RefreshAllLogs and confirm `[express] serving on port 5000` appears in the log before starting any canary, readiness workflow, or integration test. Starting before the server is up causes mid-session executor kills that produce orphaned sessions and false failures, which waste diagnostic cycles.

**Why:** WorkflowsRestart returns as soon as the workflow process starts, not when the server is ready to accept connections. The app takes 15–30 seconds after the process starts before it binds the port. Kicking off a long-running canary (8–15 min) before that bind means the first requests race against an unready server, and any subsequent restart kills in-flight sessions.

**How to apply:** Every time after WorkflowsRestart: call RefreshAllLogs, grep for `serving on port 5000`, then and only then proceed.
