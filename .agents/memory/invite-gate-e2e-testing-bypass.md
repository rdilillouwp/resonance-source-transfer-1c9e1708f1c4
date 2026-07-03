---
name: Invite-gate e2e testing bypass
description: How to get a Playwright/runTest e2e test past the app's public invite-code gate to reach the main analysis UI.
---

The public homepage (`/`) is protected by an "Invite Only Access" modal before the main analysis UI (provider panel, session flow, etc.) becomes visible. A plain `runTest` plan that just navigates to `/` and tries to interact with the main UI will fail with status `unable`.

**Fix:** include an explicit step in the test plan to enter a known-valid invite code (e.g. `BENCH-BASELINE`, a benchmark invite code with a large remaining balance) into the invite-code field and submit, before attempting to verify anything past the gate.

**Why:** discovered while e2e-verifying a provider-panel fix — the first test attempt correctly reproduced the gate but couldn't get past it, wasting a full test run.

**How to apply:** whenever writing a test plan that touches the public homepage or any flow gated behind invite access, add a step: "Enter invite code '<code>' and click 'UNLOCK ACCESS'" immediately after the entry-point click, before verifying gated content.
