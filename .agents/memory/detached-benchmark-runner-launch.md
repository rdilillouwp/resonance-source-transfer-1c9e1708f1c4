---
name: Detached benchmark runner launch
description: Long benchmark processes must not be launched as shell-background jobs in this environment.
---

Long-running unified benchmark processes launched in the shell with `nohup` or `setsid` can be terminated before the runner reaches its opening inspection. Launch them through an impure CodeExecution helper using a detached Node child process and `unref()`, then monitor persisted evidence files.

**Why:** The shell execution service cleans up its background descendants; a Node process detached from the CodeExecution runtime persisted correctly.

**How to apply:** For an explicitly authorized long benchmark, write its log, PID, and output directory outside tracked source before detaching it. Confirm `manifest.json` or the opening-inspection receipt exists before treating collection as active. Do not retry if a persisted run has reached order submission.