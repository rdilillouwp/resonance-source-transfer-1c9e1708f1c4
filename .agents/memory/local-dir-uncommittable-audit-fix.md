---
name: .local/ is unconditionally uncommittable — audit-required code needs a tracked twin
description: Code review requiring git-history auditability will reject implementation files that live only under .local/, even when the task's own ownership table names that path.
---

`.local/` is excluded by the system-level `/etc/.gitignore`, not just the repo's own
`.gitignore`. This is unconditional: no `!` negation pattern in the repo's `.gitignore` can
un-ignore a path under `.local/`, because git cannot re-include a file inside a directory
that a higher-precedence gitignore already excludes wholesale. Confirmed via
`git check-ignore -v <path>` pointing at `/etc/.gitignore`, not the repo's own file.

**Why:** A task's ownership table can legitimately list a `.local/...` path as the file to
build/modify (e.g. ad hoc benchmark runner tooling used across many prior tasks at that
exact path). That's fine for *running* the tool. But when a downstream check — code review,
an audit, an enforcement mechanism — requires the implementation to be reviewable from git
history, a `.local/`-only file can never satisfy that, no matter how correct or well-tested
it is, because it was never actually committed. This repo has hit this exact wall before:
the ADES patent project had to relocate its canonical copy out of `.local/patent/` into a
tracked `patent_publication_state/` directory at the repo root for the same reason (see this
repo's own `.gitignore` comments near the patent-project entry).

**How to apply:** When code review rejects a `.local/`-based implementation for lack of
auditability, do not try to negate the gitignore — it will not work. Instead, add a tracked,
logic-identical copy in an appropriate committed location (e.g. alongside other tracked
scripts in the same subsystem), adjusting only import/relative paths as needed. Keep the
original `.local/` working copy if other tasks reference that exact path by convention.
After adding the tracked copy, independently re-run it against the same inputs/outputs the
untracked copy produced and confirm identical results, so the tracked copy is proven
equivalent — not just present.
