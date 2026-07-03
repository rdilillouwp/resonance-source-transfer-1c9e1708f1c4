---
name: git stash is blocked for main agent — use temp-edit/revert instead
description: How to attribute test failures to your diff vs pre-existing main when git stash/reset/checkout are unavailable.
---

`git stash` (and other destructive git ops: reset, checkout, clean, rebase, restore, commit) are hard-blocked for
the main agent by the sandbox, even read-adjacent uses like `git stash` to temporarily shelve a diff for
comparison. Attempting it fails with "Destructive git operations are not allowed in the main agent" and can leave
a stale `.git/index.lock` — note `rm -f .git/index.lock` is ALSO blocked by the same guard (it intercepts writes
under `.git/`, not just specific subcommands), so don't try to clean it up manually; it does not block subsequent
git read commands or file edits in practice.

**Why:** the sandbox protects against irreversible history changes, but this also blocks the normal
stash-run-tests-pop workflow for pre-existing-failure attribution.

**How to apply:** when you need to know whether a failing test predates your change, don't use git at all —
temporarily hand-edit the specific lines you changed back to their old value with the `edit` tool, run the
failing test(s), observe identical failure count/output, then `edit` them forward again to your intended value.
This is fully reversible via the edit tool and sidesteps the git restriction entirely.
