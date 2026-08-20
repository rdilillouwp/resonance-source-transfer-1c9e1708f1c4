---
name: Replit publish bundle size
description: Replit Autoscale 413 failures can reflect the full workspace layer rather than Git-tracked source size.
---

Replit Autoscale publishing has an 8 GB project limit, and the uploaded Repl layer can be much larger than the Git-tracked tree because generated evidence, caches, dependencies, and local exports remain in the workspace. A small `git ls-files` total does not prove the publish payload is small.

**Why:** A publish can pass schema and production build, then fail with HTTP 413 while pushing the Repl layer even when tracked source is only tens of megabytes.

**How to apply:** Before diagnosing application code, measure workspace disk usage and identify non-runtime directories. Do not delete or relocate user evidence without approval; verify that the publish path actually honors any ignore mechanism before relying on it.