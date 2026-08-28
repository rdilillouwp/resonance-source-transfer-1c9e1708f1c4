---
name: Detached benchmark runner launch
description: Long benchmark processes must not be launched as shell-background jobs in this environment.
---

Long-running unified benchmark processes launched in the shell with `nohup` or `setsid` can be terminated before the runner reaches its opening inspection. Launch them through an impure CodeExecution helper using a detached Node child process and `unref()`, then monitor persisted evidence files. A workspace restart can still terminate that detached child and erase `/tmp`, so benchmark evidence must be written to an ignored path under the persistent workspace rather than `/tmp`.

**Why:** The shell execution service cleans up its background descendants; a Node process detached from the CodeExecution runtime persisted across ordinary tool calls, but a workspace restart terminated it and removed its `/tmp` manifest and partial results.

**How to apply:** For an explicitly authorized long benchmark, write its log, PID, and output directory to an ignored persistent-workspace path before detaching it. Confirm `manifest.json` or the opening-inspection receipt exists before treating collection as active. Do not retry if a run has reached order submission unless the user explicitly authorizes a replacement.