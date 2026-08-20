---
name: Storage-only validation scope
description: Storage cleanup tasks should not launch the full live readiness gate without explicit release-validation approval.
---

For storage-only cleanup, do not launch the full current-head readiness workflow by default. It runs the complete unit suite and an authenticated live canary, can take many minutes, and requires a valid invite code even though no runtime behavior changed.

**Why:** A narrow evidence relocation was unnecessarily turned into a long release-validation run; the canary also failed on an expired invite unrelated to the storage change.

**How to apply:** Verify the relocation, hashes, index, ignore rules, and worktree directly. Only run the full readiness/canary gate when the user explicitly asks to validate a release or Publish.