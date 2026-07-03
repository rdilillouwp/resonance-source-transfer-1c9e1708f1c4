---
name: Verifying a live deployment reflects the latest fixes
description: Technique for proving a published build predates or postdates specific local edits, since the build fingerprint's git hash is uncommitted-change-blind.
---

The client build fingerprint (`vite.config.ts`, `__BUILD_FINGERPRINT__`) is
`` `${git rev-parse --short HEAD}-${Date.now()}` ``. The hash half only proves
which commit was checked out at build time — it says nothing about whether
uncommitted working-tree edits existed on disk when the build ran, since two
builds from the same commit but different worktree states produce the same
hash.

**How to apply:** to prove a live deployment does or doesn't include specific
just-made edits, don't rely on the hash. Instead:
1. Fetch the production bundle and extract the fingerprint's timestamp half
   (`new Date(ms).toISOString()`).
2. Compare it against the edited files' mtimes (`stat -c '%Y' <file>`).
3. If a file's mtime is after the build timestamp, that build could not
   contain the edit — even if the deployment looks "healthy" and the checkpoint
   history shows a "Published your App" commit that came later (checkpoint
   commits capture worktree state for history/rollback; they do not by
   themselves trigger a new deployment build/rollout).

Re-fetch the live bundle after any checkpoint to confirm whether the served
fingerprint actually changed — if it's unchanged, the live site is still
serving the older build and needs an explicit republish.
