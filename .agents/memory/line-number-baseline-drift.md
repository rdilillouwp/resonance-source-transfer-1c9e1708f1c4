---
name: Comment/line insertions silently invalidate checked-in line-number baselines
description: Adding an attribution comment above a code line shifts every subsequent line number, breaking any test fixture or audit JSON that hardcodes line numbers for that file
---

When a task requires checked-in "site list" audit JSON files (e.g. an AST
scanner baseline of exact `file:line` locations that must match reviewed
exceptions), inserting an explanatory comment (even a single line, e.g. a
`// Task #NNNN` attribution tag) above any of those lines shifts every
subsequent line number in the file.

**Why:** Hand-written JSON baselines that hardcode line numbers alongside
generated scanner output do not update themselves. A single comment inserted
early in a large file (e.g. line 10265 of a 11000+ line file) silently
invalidates every downstream line-number reference for that file, and the
breakage shows up as a cascade of small test failures that look unrelated
(fields drift by the same fixed offset, e.g. +5).

**How to apply:** After any edit that inserts/removes lines in a file with a
checked-in line-based site list:
1. Prefer regenerating the scanner baseline via its own script (`--write`
   flag or equivalent) rather than hand-editing JSON line numbers.
2. For any manually-maintained entries that reference specific lines in that
   same file (e.g. reviewed-exception annotations for sites the scanner
   doesn't natively enumerate), grep for the actual current line number of
   the identifying code snippet and re-sync every one — don't assume a single
   fixed offset applies uniformly if multiple edits were made at different
   points in the file.
3. Re-run the full audit/precedence test suite after any such edit, not just
   `tsc`, since line-drift bugs are invisible to the type checker.
4. **Cumulative cross-session drift is additive.** When a single file has been
   edited across multiple tasks (e.g. +6 lines in one session then +18 lines
   in the next), the total shift to apply to all downstream baseline entries
   is the sum of all prior shifts, not just the current session's delta. Track
   the cumulative net change from the last successful baseline state, not the
   per-task delta.
