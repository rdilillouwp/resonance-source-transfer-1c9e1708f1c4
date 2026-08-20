---
name: Replit publish bundle size
description: Replit Autoscale 413 failures require comparing workspace growth against the last successful publish, not only measuring Git source.
---

Replit Autoscale publishing has an 8 GB project limit, and the uploaded Repl layer can be much larger than the Git-tracked tree because generated evidence, caches, dependencies, and local exports remain in the workspace. A small `git ls-files` total does not prove the publish payload is small. However, a pre-existing large workspace file may have been excluded or otherwise tolerated by a prior successful publish, so disk size alone does not prove that it is in the failing upload.

**Why:** A publish can pass schema and production build, then fail with HTTP 413 while pushing the Repl layer even when tracked source is only tens of megabytes. Comparing the last success with the first 413 can distinguish accumulated new evidence from older stable workspace state.

**How to apply:** Before diagnosing application code, inspect build history and compare the creation dates of large workspace directories with the last successful publish. Target newly accumulated non-runtime data first. Do not delete or relocate user evidence without approval, and verify that the publish path actually honors any ignore mechanism before relying on it.