---
name: local build-info.json is not evidence of what's live in production
description: a stale gitignored build-info.json sitting in the dev workspace does not mean the deployed app is stale — deploy builds run in an isolated environment
---

`server/build-info.json` (or similar gitignored build-fingerprint files written by a build script)
only reflects the **last time `npm run build` (or equivalent) ran in the interactive dev
workspace**. It does NOT reflect what's baked into a production deploy.

**Why:** Replit's deploy build step runs the configured `[deployment] build` command (e.g.
`npm run build`) in an isolated build environment as part of publishing. That build regenerates
the fingerprint file fresh from the git HEAD *at deploy time* and bundles it into the deployed
artifact — but the resulting artifact/file is never copied back into the persistent dev workspace.
So a dev-workspace copy of the file can sit untouched for months (from some earlier local build/test
run) while the live production app has been rebuilt and republished many times since, each with a
correct, current fingerprint that simply isn't visible from the dev container's filesystem.

**How to apply:** never diagnose deploy staleness by reading a local gitignored build-info file.
Only trust `getDeploymentInfo()` (isDeployed/hasSuccessfulBuild/etc.), the admin-only runtime
diagnostics endpoint (`/api/admin/runtime-diagnostics`, requires real admin login), or
`fetchDeploymentLogs()` for genuine evidence of what's live. If asked to verify "is my publish up
to date," check the deployment API/timestamp, not a leftover local file — a false-staleness alarm
from a stale local artifact will confuse and frustrate the user for no reason.
