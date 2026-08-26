---
name: Dependency security under Node 20
description: Safe dependency remediation when the project continues to run on Node 20.
---

Keep both npm and pnpm lockfiles synchronized after dependency security work. The project currently runs on Node 20, while the first patched PDF.js 6.x release requires Node 22.13 or later; use the unaffected 5.4.296 line rather than upgrading the runtime solely for that advisory.

**Why:** A permissive PDF.js range can resolve back into the affected 5.6–6.1 releases, while the otherwise patched 6.2 line cannot run in the supported Node 20 environment.

**How to apply:** Pin PDF.js to the safe Node-20-compatible version, refresh both lockfiles from the manifest, and run both npm and pnpm audits before treating a dependency remediation as complete.