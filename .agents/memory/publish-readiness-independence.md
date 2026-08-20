---
name: Publish is independent of readiness evidence
description: The project owner intentionally separated Replit publishing from custom canary and benchmark workflows.
---

**Rule:** The deployment build must not require a readiness receipt, canary, benchmark, pilot, or release approval before publishing. It must continue to run the pre-deploy schema check and production build.

**Why:** The owner explicitly chose to make custom readiness workflows diagnostic rather than a hard publishing gate after an exhausted canary invite blocked deployment despite a clean source, passing schema validation, and a successful production build.

**How to apply:** Keep runtime readiness and benchmark commands available for independent investigation, but never wire them into the Replit deployment build command or make their artifacts required for Publish.